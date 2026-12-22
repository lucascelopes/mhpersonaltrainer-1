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
  const { alunoId, personalId, dayKey, startMs, endMs, timeZone, horaInicio, horaFim, tipo, observacoes } = input || {};
  const start = minutes(horaInicio);
  const end = minutes(horaFim);
  const invalid = () => fail("invalid-argument", "Confira os participantes, a data e os horários.");
  if (!validId(alunoId) || !validId(personalId) || alunoId === personalId ||
      !(start < end) || !TYPES.has(tipo) ||
      (observacoes !== undefined && typeof observacoes !== "string") ||
      !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) ||
      endMs - startMs < 23 * HOUR_MS || endMs - startMs > 25 * HOUR_MS ||
      typeof timeZone !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dayKey || "")) throw invalid();
  const civilDay = Date.parse(dayKey + "T00:00:00Z");
  if (!Number.isFinite(civilDay)) throw invalid();
  const tomorrow = new Date(civilDay + 24 * HOUR_MS).toISOString().slice(0, 10);
  try {
    const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" });
    if (localDate.format(startMs) !== dayKey || localDate.format(startMs - 1) === dayKey ||
        localDate.format(endMs - 1) !== dayKey || localDate.format(endMs) !== tomorrow) throw invalid();
  } catch {
    throw invalid();
  }
  return { alunoId, personalId, dayKey, startMs, endMs, start, end,
    horaInicio: horaInicio.trim().padStart(5, "0"), horaFim: horaFim.trim().padStart(5, "0"),
    tipo, observacoes: observacoes?.trim() || "" };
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
    const { status, horaInicio, horaFim } = doc.data();
    const currentStart = minutes(horaInicio);
    const currentEnd = minutes(horaFim);
    return !INACTIVE.has(status) && currentStart < currentEnd &&
      booking.start < currentEnd && currentStart < booking.end;
  });
}

function name(profile, fallback) {
  const value = profile.display_name || profile.displayName;
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 160) : fallback;
}

async function bookWebAppointment(input, context) {
  const uid = context.auth?.uid;
  if (!uid) throw fail("unauthenticated", "Entre na conta para agendar.");
  const booking = readBooking(input);
  const { alunoId, personalId, dayKey, startMs, endMs } = booking;
  const db = getFirestore();
  const users = db.collection("users");
  const appointments = db.collection("agendamento_mh_agendamento");
  const reservation = appointments.doc();
  const studentRef = users.doc(alunoId);
  const personalRef = users.doc(personalId);
  const locks = [alunoId, personalId].sort().map((id) =>
    db.collection("web_appointment_locks").doc(`${id}_${dayKey}`));

  await db.runTransaction(async (transaction) => {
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
    if (requestedByStudent && startMs + booking.start * 60000 <= Date.now()) {
      throw fail("invalid-argument", "Solicite um horário futuro.");
    }

    // Guard documents make competing requests repeat their overlap check, including on an empty day.
    await transaction.getAll(...locks);
    const participantQueries = [
      appointments.where("alunoId", "==", alunoId),
      appointments.where("personalId", "==", personalId),
    ];
    const statusChecks = await Promise.all(participantQueries.flatMap((query) => [
      transaction.get(query.where("data", ">=", Timestamp.fromMillis(startMs)).where("data", "<", Timestamp.fromMillis(endMs))),
      transaction.get(query.where("scheduleDay", "==", dayKey)),
    ]));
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
      horaInicio: booking.horaInicio,
      horaFim: booking.horaFim,
      tipo: booking.tipo,
      status: "agendado",
      requestedByStudent,
      observacoes: booking.observacoes,
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { id: reservation.id };
}

exports.bookWebAppointment = functions.region("southamerica-east1").https.onCall(bookWebAppointment);
