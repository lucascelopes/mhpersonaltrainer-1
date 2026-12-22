const functions = require("firebase-functions/v1");
const { FieldValue, Timestamp, getFirestore } = require("firebase-admin/firestore");
const { findPersonal, parseCode, verifyInviteOwner } = require("./personal_invites");

const TYPES = new Set(["treino", "avaliacao", "consulta", "acompanhamento", "online", "presencial"]);
const INACTIVE = new Set(["cancelado", "reagendado", "nao_compareceu"]);
const HOUR_MS = 60 * 60 * 1000;
const enabled = (value) => value === true || value === "true" || value === 1;
const fail = (code, message) => new functions.https.HttpsError(code, message);

function minutes(value) {
  const match = typeof value === "string" && /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

function validId(id) {
  return typeof id === "string" && id.length <= 128 && Boolean(id.trim()) &&
    !id.includes("/") && id !== "." && id !== ".." && !/^__.*__$/.test(id);
}

function participantType(profile) {
  const type = String(profile?.accountType || "").trim().toLowerCase();
  if (!profile || enabled(profile.admin) || enabled(profile.academyAccount) ||
      ["admin", "academy", "academia"].includes(type)) return null;
  const student = type === "aluno" || profile.personalAccountId || profile.personalAccount || profile.nameDoSeuPersonal;
  return !student && (type === "personal" || enabled(profile.professorAccount)) ? "personal" : "aluno";
}

function readBooking(input) {
  const { alunoId, personalId, dayKey, startMs, endMs, startAtMs, endAtMs, timeZone,
    horaInicio, horaFim, tipo, observacoes, attemptId } = input || {};
  const start = minutes(horaInicio);
  const end = minutes(horaFim);
  const invalid = () => fail("invalid-argument", "Confira os participantes, a data e os horários.");
  if (!validId(alunoId) || !validId(personalId) || alunoId === personalId ||
      !(start < end) || !TYPES.has(tipo) ||
      (observacoes !== undefined && typeof observacoes !== "string") ||
      (attemptId !== undefined && (typeof attemptId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(attemptId))) ||
      !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) ||
      !Number.isSafeInteger(startAtMs) || !Number.isSafeInteger(endAtMs) ||
      startAtMs < startMs || startAtMs >= endAtMs || endAtMs >= endMs ||
      endMs - startMs < 23 * HOUR_MS || endMs - startMs > 25 * HOUR_MS ||
      typeof timeZone !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dayKey || "")) throw invalid();
  const civilDay = Date.parse(dayKey + "T00:00:00Z");
  if (!Number.isFinite(civilDay)) throw invalid();
  const tomorrow = new Date(civilDay + 24 * HOUR_MS).toISOString().slice(0, 10);
  const startTime = horaInicio.trim().padStart(5, "0");
  const endTime = horaFim.trim().padStart(5, "0");
  try {
    const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" });
    const localTime = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    if (localDate.format(startMs) !== dayKey || localDate.format(startMs - 1) === dayKey ||
        localDate.format(endMs - 1) !== dayKey || localDate.format(endMs) !== tomorrow ||
        localTime.format(startAtMs) !== startTime || localTime.format(endAtMs) !== endTime) throw invalid();
  } catch {
    throw invalid();
  }
  return { alunoId, personalId, dayKey, startMs, endMs, startAtMs, endAtMs, timeZone, start, end,
    horaInicio: startTime, horaFim: endTime,
    tipo, observacoes: observacoes?.trim() || "", attemptId };
}

async function hasLinkedPersonal(db, transaction, student, personalRef) {
  const reference = student.personalAccount;
  const links = [student.personalAccountId, reference?.path || reference?.id].filter(Boolean);
  if (links.length) return links.every((value) => value === personalRef.id || value === personalRef.path);
  const legacyCode = String(student.codigoPersonal || "").trim();
  if (!/^\d{1,10}$/.test(legacyCode) || Number(legacyCode) === 0) return false;
  const code = parseCode(legacyCode);
  const personal = await findPersonal(db, code);
  return personal?.userRef.id === personalRef.id && Boolean(await verifyInviteOwner(transaction, personal, code));
}

function hasConflict(snapshot, booking) {
  return snapshot.docs.some((doc) => {
    const { status, horaInicio, horaFim, data, startAt, endAt } = doc.data();
    if (INACTIVE.has(status)) return false;
    const startAtMs = startAt?.toMillis?.();
    const endAtMs = endAt?.toMillis?.();
    if (startAtMs < endAtMs) {
      return booking.startAtMs < endAtMs && startAtMs < booking.endAtMs;
    }
    const day = data?.toMillis?.();
    const currentStart = minutes(horaInicio);
    const currentEnd = minutes(horaFim);
    return day >= booking.startMs && day < booking.endMs && currentStart < currentEnd &&
      booking.start < currentEnd && currentStart < booking.end;
  });
}

function name(profile, fallback) {
  const value = profile.display_name || profile.displayName;
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 160) : fallback;
}

function matchesBooking(saved, booking) {
  return saved.alunoId === booking.alunoId &&
    saved.personalId === booking.personalId &&
    saved.scheduleDay === booking.dayKey &&
    saved.timeZone === booking.timeZone &&
    saved.startAt?.toMillis?.() === booking.startAtMs &&
    saved.endAt?.toMillis?.() === booking.endAtMs &&
    saved.tipo === booking.tipo &&
    saved.observacoes === booking.observacoes;
}

async function bookWebAppointment(input, context) {
  const uid = context.auth?.uid;
  if (!uid) throw fail("unauthenticated", "Entre na conta para agendar.");
  const booking = readBooking(input);
  const { alunoId, personalId, dayKey, startMs, endMs, startAtMs, endAtMs } = booking;
  const db = getFirestore();
  const users = db.collection("users");
  const appointments = db.collection("agendamento_mh_agendamento");
  const reservation = appointments.doc();
  // Keep retries scoped to the original account. Clients cannot access these receipts directly.
  const receipt = booking.attemptId
    ? db.collection("web_appointment_requests").doc(uid).collection("attempts").doc(booking.attemptId)
    : null;
  const studentRef = users.doc(alunoId);
  const personalRef = users.doc(personalId);
  const locks = [alunoId, personalId].sort().map((id) =>
    db.collection("web_appointment_locks").doc(id));

  return db.runTransaction(async (transaction) => {
    const [studentSnap, personalSnap] = await transaction.getAll(studentRef, personalRef);
    const student = studentSnap.data();
    const personal = personalSnap.data();
    const actor = uid === alunoId ? student : uid === personalId ? personal : (await transaction.get(users.doc(uid))).data();
    const isAdmin = enabled(actor?.admin);
    const requestedByStudent = !isAdmin && uid === alunoId;
    if (!actor || enabled(actor.acessoSuspenso) || participantType(student) !== "aluno" ||
        participantType(personal) !== "personal" || (!isAdmin && uid !== alunoId && uid !== personalId)) {
      throw fail("permission-denied", "Não foi possível agendar para estes participantes.");
    }
    if (!isAdmin && !(await hasLinkedPersonal(db, transaction, student, personalRef))) {
      throw fail("permission-denied", "O vínculo com este aluno ou personal precisa estar ativo.");
    }
    if (receipt) {
      const existing = (await transaction.get(receipt)).data();
      if (existing) {
        const saved = (await transaction.get(appointments.doc(existing.appointmentId))).data();
        if (!saved) throw fail("failed-precondition", "O compromisso foi removido. Inicie um novo agendamento.");
        if (!matchesBooking(saved, booking)) {
          throw fail("failed-precondition", "A tentativa já foi usada para outro compromisso. Confira a agenda antes de continuar.");
        }
        return { id: existing.appointmentId, recovered: true };
      }
    }
    if (requestedByStudent && startAtMs <= Date.now()) {
      throw fail("invalid-argument", "Solicite um horário futuro.");
    }

    // Use the same guards even when the participants book from different calendar days or time zones.
    await transaction.getAll(...locks);
    // A saved local day can begin up to 25 hours before its appointment starts.
    const scanStart = Timestamp.fromMillis(Math.min(startMs, startAtMs - 25 * HOUR_MS));
    const scanEnd = Timestamp.fromMillis(endMs);
    const participantQueries = [
      appointments.where("alunoId", "==", alunoId),
      appointments.where("personalId", "==", personalId),
    ];
    const statusChecks = await Promise.all(participantQueries.map((query) =>
      transaction.get(query.where("data", ">=", scanStart).where("data", "<", scanEnd))));
    if (statusChecks.some((snapshot) => hasConflict(snapshot, booking))) {
      throw fail("already-exists", "Já existe um compromisso nesse intervalo. Escolha outro horário.");
    }

    for (const lock of locks) transaction.set(lock, { updatedAt: FieldValue.serverTimestamp() });
    transaction.create(reservation, {
      alunoId,
      personalId,
      alunoNome: name(student, "Aluno"),
      personalNome: name(personal, "Personal"),
      data: Timestamp.fromMillis(startMs),
      scheduleDay: dayKey,
      timeZone: booking.timeZone,
      startAt: Timestamp.fromMillis(startAtMs),
      endAt: Timestamp.fromMillis(endAtMs),
      horaInicio: booking.horaInicio,
      horaFim: booking.horaFim,
      tipo: booking.tipo,
      status: "agendado",
      requestedByStudent,
      observacoes: booking.observacoes,
      createdAt: FieldValue.serverTimestamp(),
    });
    if (receipt) transaction.create(receipt, { appointmentId: reservation.id, createdAt: FieldValue.serverTimestamp() });
    return { id: reservation.id, recovered: false };
  });
}

exports.bookWebAppointment = functions.region("southamerica-east1").https.onCall(bookWebAppointment);
