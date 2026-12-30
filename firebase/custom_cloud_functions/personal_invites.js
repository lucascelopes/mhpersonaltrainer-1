const { createHash } = require('node:crypto');
const functions = require('firebase-functions/v1');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');
const { classifyPersonalProfile, personalProfileFields } = require('./profile_role');

const REGION = 'southamerica-east1';
const FREE_STUDENT_LIMIT = 4;
const ACTIVE_STATUSES = new Set(['active', 'trialing', 'past_due']);
const enabled = (value) => value === true || value === 'true' || value === 1;
const isAcademy = (data) => enabled(data.academyAccount) ||
  ['academy', 'academia'].includes(String(data.accountType ?? '').trim().toLowerCase());
const canOwnInvite = (data) => !enabled(data.admin) && !isAcademy(data) && classifyPersonalProfile(data) !== 'aluno';
const isRosterStudent = (data) => !enabled(data.admin) && !isAcademy(data) && classifyPersonalProfile(data) !== 'personal';


function matchesRosterLink(data, personalId) {
  const reference = data.personalAccount;
  const legacyLink = typeof reference === 'string' ? reference.trim() : '';
  return (!data.personalAccountId || data.personalAccountId === personalId) &&
    (!reference?.id || reference.id === personalId) &&
    (!reference?.path || reference.path === `users/${personalId}`) &&
    (!legacyLink || [personalId, `users/${personalId}`, `/users/${personalId}`].includes(legacyLink));
}

function hasDirectRosterLink(data, owner) {
  return data.personalAccountId === owner.id || data.personalAccount?.id === owner.id ||
    data.personalAccount?.path === owner.path;
}

function invalid(message) {
  return new functions.https.HttpsError('invalid-argument', message);
}

function normalizeStoredInviteCode(value) {
  const raw = String(value ?? '').trim();
  const numeric = Number(raw);
  return /^\d{1,10}$/.test(raw) && Number.isSafeInteger(numeric) && numeric > 0 ? numeric : null;
}

function parseCode(value) {
  const numeric = normalizeStoredInviteCode(value);
  if (numeric === null) throw invalid('Código do convite inválido.');
  const normalized = String(numeric);
  return { numeric, normalized, variants: [numeric, normalized] };
}

function inviteCodeConflict() {
  return new functions.https.HttpsError(
    'failed-precondition', 'Código associado a mais de um personal.', { reason: 'invite-code-conflict' },
  );
}

function hasCurrentInviteCode(owner, code) {
  const currentCode = normalizeStoredInviteCode(owner.codigoPersonal);
  return currentCode === null || currentCode === code.numeric;
}

function cleanText(value, fallback, maxLength = 80) {
  const text = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
  return (text || fallback).slice(0, maxLength);
}

function isPremium(data) {
  if (enabled(data.admin) || String(data.role || '').trim().toLowerCase() === 'admin') return true;
  if (enabled(data.assinatura) || enabled(data.planoChatGPT)) return true;
  return [data.stripeSubscriptionStatus, data.subscriptionStatus, data.statusAssinatura, data.assinaturaStatus]
    .some((status) => ACTIVE_STATUSES.has(String(status || '').trim().toLowerCase()));
}

async function findPersonal(db, code) {
  const usersRef = db.collection('users');
  const direct = await usersRef.where('codigoPersonal', 'in', code.variants).get();
  const matches = direct.docs.filter((snap) => {
    const data = snap.data() || {};
    return canOwnInvite(data) && classifyPersonalProfile(data) === 'personal';
  });
  if (matches.length > 1) {
    throw inviteCodeConflict();
  }
  if (matches.length === 1) {
    const snap = matches[0];
    return { userRef: snap.ref, sourceRef: snap.ref, data: snap.data() || {} };
  }

  const eligible = await findLegacyInviteOwners(db, code, (ref) => ref.get());
  if (eligible.length > 1) throw inviteCodeConflict();
  return eligible[0] ?? null;
}

async function findLegacyInviteOwners(db, code, read) {
  const legacy = await read(db.collection('professorAccount').where('codigoPersonal', 'in', code.variants));
  const sources = new Map(legacy.docs.map((source) => [source.data()?.uid || source.id, source.ref]));
  const owners = await Promise.all([...sources].map(async ([uid, sourceRef]) => {
    const userRef = db.collection('users').doc(uid);
    const snapshot = await read(userRef);
    const data = snapshot.data();
    return data && canOwnInvite(data) && hasCurrentInviteCode(data, code) ? { userRef, sourceRef, data } : null;
  }));
  return owners.filter(Boolean);
}

function rosterQueries(users, owner, code) {
  return [
    ...(code ? [users.where('codigoPersonal', 'in', code.variants)] : []),
    users.where('personalAccountId', '==', owner.id),
    users.where('personalAccount', '==', owner),
    users.where('personalAccount.id', '==', owner.id),
    users.where('personalAccount.path', '==', owner.path),
  ];
}

async function linkedStudentCount(read, db, code, personalId, excludeStudentId) {
  const users = db.collection('users');
  const snapshots = await Promise.all(rosterQueries(users, users.doc(personalId), code).map((query) => read(query)));
  const students = new Set();
  for (const { docs } of snapshots) {
    for (const snap of docs) {
      if (snap.id === personalId || snap.id === excludeStudentId) continue;
      const data = snap.data() || {};
      if (isRosterStudent(data) && matchesRosterLink(data, personalId)) students.add(snap.id);
    }
  }
  return students.size;
}

function requireInviteAvailable(personal) {
  if (!personal) throw new functions.https.HttpsError('not-found', 'Personal não encontrado.');
  if (enabled(personal.data.acessoSuspenso)) {
    throw new functions.https.HttpsError(
      'failed-precondition', 'Este personal está com o acesso suspenso e o convite está indisponível.',
      { reason: 'personal-suspended' },
    );
  }
}

function inviteChanged() {
  return new functions.https.HttpsError(
    'failed-precondition',
    'O convite mudou. Confira o personal antes de continuar.',
    { reason: 'invite-changed' },
  );
}

function inviteVersion(personal, code) {
  return createHash('sha256').update(JSON.stringify([personal.userRef.path, code.normalized])).digest('hex');
}

function verifyReviewedInvite(expectedVersion, personal, code) {
  if (expectedVersion !== undefined && (!personal || expectedVersion !== inviteVersion(personal, code))) {
    throw inviteChanged();
  }
}

function hasConfirmedInvite(student, personalRef, code) {
  return code.variants.includes(student.codigoPersonal) &&
    student.personalAccountId === personalRef.id &&
    (!student.personalAccount || student.personalAccount.path === personalRef.path);
}

async function previewPersonalInvite(data, context) {
  const code = parseCode(data?.code);
  const db = getFirestore();
  const personal = await findPersonal(db, code);
  requireInviteAvailable(personal);
  const uid = context.auth?.uid;
  const student = uid ? (await db.collection('users').doc(uid).get()).data() : null;
  return {
    displayName: cleanText(personal.data.display_name || personal.data.displayName, 'Personal'),
    specialization: cleanText(personal.data.especializacao, 'Personal trainer', 60),
    code: code.normalized,
    inviteVersion: inviteVersion(personal, code),
    ...(student && isRosterStudent(student) ? { alreadyLinked: hasConfirmedInvite(student, personal.userRef, code) } : {}),
  };
}

async function registerStudentWithInvite(data) {
  const code = parseCode(data?.code);
  const name = cleanText(data?.name, '', 80);
  const email = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
  const password = data?.password;
  if (name.length < 2) throw invalid('Informe seu nome completo.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || email.endsWith('@admin.com')) {
    throw invalid('E-mail inválido para cadastro de aluno.');
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    throw invalid('A senha deve ter entre 6 e 128 caracteres.');
  }

  const db = getFirestore();
  const personal = await findPersonal(db, code);
  verifyReviewedInvite(data?.inviteVersion, personal, code);
  requireInviteAvailable(personal);
  if (!isPremium(personal.data)) {
    const current = await linkedStudentCount((query) => query.get(), db, code, personal.userRef.id);
    if (current >= FREE_STUDENT_LIMIT) {
      throw new functions.https.HttpsError('resource-exhausted', 'Este personal atingiu o limite de alunos do plano gratuito.');
    }
  }

  let account;
  try {
    account = await getAuth().createUser({ email, password, displayName: name });
  } catch (error) {
    if (error?.code === 'auth/email-already-exists') {
      throw new functions.https.HttpsError('already-exists', 'Este e-mail já possui uma conta. Entre para continuar.');
    }
    if (error?.code === 'auth/invalid-password' || error?.code === 'auth/invalid-email') {
      throw invalid('Confira o e-mail e a senha informados.');
    }
    throw error;
  }

  try {
    await db.runTransaction(async (transaction) => {
      const personalData = await verifyInviteOwner(transaction, personal, code);
      if (!personalData) {
        throw inviteChanged();
      }
      if (!isPremium(personalData)) {
        const current = await linkedStudentCount((query) => transaction.get(query), db, code, personal.userRef.id);
        if (current >= FREE_STUDENT_LIMIT) {
          throw new functions.https.HttpsError('resource-exhausted', 'Este personal atingiu o limite de alunos do plano gratuito.');
        }
      }
      transaction.create(db.collection('users').doc(account.uid), {
        uid: account.uid,
        email,
        display_name: name,
        created_time: FieldValue.serverTimestamp(),
        last_active_time: FieldValue.serverTimestamp(),
        accountType: 'aluno',
        professorAccount: false,
        academyAccount: false,
        admin: false,
        assinatura: false,
        planoChatGPT: false,
        acessoSuspenso: false,
        codigoPersonal: code.numeric,
        personalAccountId: personal.userRef.id,
        personalAccount: personal.userRef,
        alunoDesde: FieldValue.serverTimestamp(),
        personalVinculadoEm: FieldValue.serverTimestamp(),
        nameDoSeuPersonal: cleanText(personalData.display_name || personalData.displayName, 'Personal'),
      });
      transaction.update(personal.userRef, { inviteRosterVersion: FieldValue.increment(1) });
    });
    return { created: true };
  } catch (error) {
    const linked = await db.collection('users').doc(account.uid).get().catch(() => null);
    if (linked?.exists && linked.data()?.email === email && linked.data()?.codigoPersonal === code.numeric &&
        linked.data()?.personalAccountId === personal.userRef.id) {
      return { created: true };
    }
    try {
      await getAuth().deleteUser(account.uid);
    } catch (cleanupError) {
      console.error('Failed to remove incomplete invited account.', cleanupError);
    }
    throw error;
  }
}

async function claimPersonalInvite(data, context) {
  const uid = context.auth?.uid;
  if (!uid) throw new functions.https.HttpsError('unauthenticated', 'Entre na conta de aluno para usar o convite.');
  const code = parseCode(data?.code);
  const db = getFirestore();
  const personal = await findPersonal(db, code);
  verifyReviewedInvite(data?.inviteVersion, personal, code);
  requireInviteAvailable(personal);
  const studentRef = db.collection('users').doc(uid);

  await db.runTransaction(async (transaction) => {
    const personalData = await verifyInviteOwner(transaction, personal, code);
    const studentSnap = await transaction.get(studentRef);
    if (!personalData) {
      throw inviteChanged();
    }
    if (!studentSnap.exists) throw new functions.https.HttpsError('failed-precondition', 'Cadastro do aluno não encontrado.');
    const student = studentSnap.data() || {};
    if (!isRosterStudent(student)) {
      throw new functions.https.HttpsError('permission-denied', 'Este convite é exclusivo para alunos.');
    }
    if (enabled(student.acessoSuspenso)) {
      throw new functions.https.HttpsError('failed-precondition', 'Seu acesso está suspenso. Fale com o suporte para verificar sua conta.');
    }
    const codeMatches = code.variants.includes(student.codigoPersonal);
    const reference = student.personalAccount;
    if (hasConfirmedInvite(student, personal.userRef, code)) return;

    const previousPersonalPath = student.personalAccountId ? `users/${student.personalAccountId}`
      : reference?.path || (reference?.id ? `users/${reference.id}` : null);
    const samePersonal = matchesRosterLink(student, personal.userRef.id) &&
      (previousPersonalPath ? previousPersonalPath === personal.userRef.path : codeMatches);
    if (!samePersonal && !isPremium(personalData)) {
      const current = await linkedStudentCount((query) => transaction.get(query), db, code, personal.userRef.id, uid);
      if (current >= FREE_STUDENT_LIMIT) {
        throw new functions.https.HttpsError('resource-exhausted', 'Este personal atingiu o limite de alunos do plano gratuito.');
      }
    }
    const updates = {
      codigoPersonal: code.numeric,
      personalAccountId: personal.userRef.id,
      personalAccount: personal.userRef,
      nameDoSeuPersonal: cleanText(personalData.display_name || personalData.displayName, 'Personal'),
    };
    if (!samePersonal) {
      updates.personalVinculadoEm = FieldValue.serverTimestamp();
      if (!student.alunoDesde) updates.alunoDesde = FieldValue.serverTimestamp();
    }
    transaction.update(studentRef, updates);
    transaction.update(personal.userRef, { inviteRosterVersion: FieldValue.increment(1) });
  });
  return { linked: true };
}

async function listPersonalStudents(_data, context) {
  const uid = context.auth?.uid;
  if (!uid) throw new functions.https.HttpsError('unauthenticated', 'Entre na conta profissional.');
  const db = getFirestore();
  const ownerRef = db.collection('users').doc(uid);
  const ownerSnap = await ownerRef.get();
  const owner = ownerSnap.data() || {};
  const personalIdentity = ownerSnap.exists ? await resolvePersonalOwner(db, uid, owner) : null;
  if (!personalIdentity) {
    throw new functions.https.HttpsError('permission-denied', 'Esta conta não pode consultar alunos.');
  }
  const code = personalIdentity.code ? parseCode(personalIdentity.code) : null;
  const groups = await Promise.all(rosterQueries(db.collection('users'), ownerRef, code).map(async (query) => {
    const students = [];
    const pageSize = 200;
    const base = query.limit(pageSize);
    let page = await base.get();
    while (true) {
      for (const item of page.docs) {
        const data = item.data() || {};
        if (item.id === uid || !isRosterStudent(data) || !matchesRosterLink(data, uid)) continue;
        students.push({
          id: item.id,
          uid: item.id,
          nome: cleanText(data.display_name || data.displayName, 'Aluno'),
          email: cleanText(data.email, '', 254),
          photoUrl: typeof data.photo_url === 'string' ? data.photo_url : null,
          status: enabled(data.acessoSuspenso) ? 'inativo' : 'ativo',
          treinosConcluidos: Number(data.treinosConcluidos) || 0,
          personalId: hasDirectRosterLink(data, ownerRef) ? uid : null,
        });
      }
      if (page.size < pageSize) break;
      page = await base.startAfter(page.docs[page.size - 1]).get();
    }
    return students;
  }));
  return [...new Map(groups.flat().map((student) => [student.id, student])).values()];
}

async function setPersonalStudentStatus(data, context) {
  const uid = context.auth?.uid;
  if (!uid) throw new functions.https.HttpsError('unauthenticated', 'Entre na conta profissional.');
  const studentId = String(data?.studentId || '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(studentId) || typeof data?.active !== 'boolean') {
    throw invalid('Aluno ou status inválido.');
  }

  const db = getFirestore();
  const ownerRef = db.collection('users').doc(uid);
  const studentRef = db.collection('users').doc(studentId);
  await db.runTransaction(async (transaction) => {
    const [ownerSnap, studentSnap] = await Promise.all([
      transaction.get(ownerRef),
      transaction.get(studentRef),
    ]);
    const owner = ownerSnap.data() || {};
    const student = studentSnap.data() || {};
    const personalIdentity = ownerSnap.exists ? await resolvePersonalOwner(db, uid, owner) : null;
    if (!personalIdentity) {
      throw new functions.https.HttpsError('permission-denied', 'Esta conta não pode alterar alunos.');
    }
    if (!studentSnap.exists || studentId === uid || !isRosterStudent(student)) {
      throw new functions.https.HttpsError('not-found', 'Aluno não encontrado.');
    }
    const directLink = hasDirectRosterLink(student, ownerRef);
    const codeValue = personalIdentity.code;
    const linkedByCode = Boolean(codeValue) && parseCode(codeValue).variants.includes(student.codigoPersonal);
    if (!matchesRosterLink(student, uid) || (!directLink && !linkedByCode)) {
      throw new functions.https.HttpsError('permission-denied', 'Este aluno não está vinculado a esta conta.');
    }
    transaction.update(studentRef, { acessoSuspenso: !data.active });
    transaction.update(ownerRef, { inviteRosterVersion: FieldValue.increment(1) });
  });
  return { updated: true, active: data.active };
}

async function ensurePersonalIdentity(_data, context) {
  const uid = context.auth?.uid;
  if (!uid) throw new functions.https.HttpsError('unauthenticated', 'Entre na conta profissional.');
  const db = getFirestore();
  const ownerRef = db.collection('users').doc(uid);
  const code = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ownerRef);
    const owner = snapshot.data() || {};
    const identity = snapshot.exists
      ? await readPersonalIdentity(db, uid, owner, (ref) => transaction.get(ref))
      : null;
    if (!identity) {
      throw new functions.https.HttpsError('permission-denied', 'Perfil de personal não encontrado.', { reason: 'personal-profile-missing' });
    }
    if (enabled(owner.acessoSuspenso)) {
      throw new functions.https.HttpsError('failed-precondition', 'Sua conta de personal está suspensa.', { reason: 'personal-suspended' });
    }
    if (identity.code) {
      const existing = parseCode(identity.code);
      const [reservation, matches] = await Promise.all([
        transaction.get(db.collection('personalCodes').doc(existing.normalized)),
        transaction.get(db.collection('users').where('codigoPersonal', 'in', existing.variants)),
      ]);
      if ((reservation.exists && reservation.data()?.uid !== uid) ||
          matches.docs.some((match) => match.id !== uid && canOwnInvite(match.data()) && classifyPersonalProfile(match.data()) === 'personal')) {
        throw inviteCodeConflict();
      }
      if (normalizeStoredInviteCode(owner.codigoPersonal) !== existing.numeric) {
        const legacyOwners = await findLegacyInviteOwners(db, existing, (ref) => transaction.get(ref));
        if (legacyOwners.some(({ userRef }) => userRef.id !== uid)) throw inviteCodeConflict();
      }
      if (!enabled(owner.professorAccount) || !existing.variants.includes(owner.codigoPersonal)) {
        transaction.update(ownerRef, { professorAccount: true, codigoPersonal: existing.numeric });
      }
      return existing.numeric;
    }

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = parseCode(Math.floor(100000 + Math.random() * 900000));
      const reservation = db.collection('personalCodes').doc(candidate.normalized);
      const [reserved, users, legacy] = await Promise.all([
        transaction.get(reservation),
        transaction.get(db.collection('users').where('codigoPersonal', 'in', candidate.variants).limit(1)),
        transaction.get(db.collection('professorAccount').where('codigoPersonal', 'in', candidate.variants).limit(1)),
      ]);
      if (reserved.exists || !users.empty || !legacy.empty) continue;
      transaction.create(reservation, {
        uid, owner: ownerRef, code: candidate.normalized, createdAt: FieldValue.serverTimestamp(),
      });
      transaction.update(ownerRef, { professorAccount: true, codigoPersonal: candidate.numeric });
      return candidate.numeric;
    }
    throw new functions.https.HttpsError('unavailable', 'Não foi possível preparar um código. Tente novamente.');
  });
  return { isPersonal: true, code };
}

async function readPersonalIdentity(db, uid, owner, read) {
  if (!canOwnInvite(owner)) return null;
  const [legacy, nested] = await Promise.all([
    read(db.collection('professorAccount').where('uid', '==', uid).limit(1)),
    read(db.collection('users').doc(uid).collection('personalAccount').limit(1)),
  ]);
  const legacyData = legacy.docs[0]?.data() || {};
  const nestedData = nested.docs[0]?.data() || {};
  const isPersonal = classifyPersonalProfile(owner) === 'personal' || legacy.docs.length > 0;
  if (!isPersonal) return null;
  const code = [owner.codigoPersonal, owner.codigoPersonalRef, legacyData.codigoPersonal, nestedData.codigoPersonal]
    .find((value) => normalizeStoredInviteCode(value) !== null);
  return { code };
}

async function resolvePersonalOwner(db, uid, owner) {
  return readPersonalIdentity(db, uid, owner, (ref) => ref.get());
}

async function verifyInviteOwner(transaction, personal, code) {
  const ownerSnap = await transaction.get(personal.userRef);
  if (!ownerSnap.exists) return null;
  const owner = ownerSnap.data() || {};
  if (!canOwnInvite(owner) || enabled(owner.acessoSuspenso) || !hasCurrentInviteCode(owner, code)) return null;
  if (personal.sourceRef.path === personal.userRef.path) {
    return classifyPersonalProfile(owner) === 'personal' && code.variants.includes(owner.codigoPersonal) ? owner : null;
  }
  const source = await transaction.get(personal.sourceRef);
  const sourceData = source.data() || {};
  return source.exists && (sourceData.uid || source.id) === personal.userRef.id &&
    code.variants.includes(sourceData.codigoPersonal) ? owner : null;
}

async function listAgendaFitProfessionals(_data, context) {
  if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'Entre para consultar a vitrine.');
  const users = getFirestore().collection('users');
  const fields = new Set([
    'display_name', 'displayName', 'photo_url', 'cidade', 'city',
    'cidadeAtual', 'estado', 'uf', 'state', 'admin', 'academyAccount', 'acessoSuspenso',
    ...personalProfileFields,
  ]);
  const snapshots = await Promise.all([
    users.where('professorAccount', 'in', [true, 'true', 1]).select(...fields).limit(120).get(),
    users.where('accountType', '==', 'personal').select(...fields).limit(120).get(),
  ]);
  const profiles = new Map();
  for (const snapshot of snapshots) {
    for (const doc of snapshot.docs) {
      const data = doc.data();
      if (!canOwnInvite(data) || classifyPersonalProfile(data) !== 'personal' || enabled(data.acessoSuspenso)) continue;

      const services = (Array.isArray(data.servicos) ? data.servicos : []).map((service) => {
        const label = cleanText(typeof service === 'string' ? service : service?.servicos || service?.nome, '', 90);
        return label ? { servicos: label } : null;
      }).filter(Boolean).slice(0, 20);
      const specializations = Array.isArray(data.especializacao) ? data.especializacao.join(', ') : data.especializacao;
      const photoUrl = cleanText(data.photo_url, '', 2048);
      profiles.set(doc.id, {
        id: doc.id,
        uid: doc.id,
        displayName: cleanText(data.display_name || data.displayName, 'Personal'),
        photoUrl: /^https?:\/\//i.test(photoUrl) ? photoUrl : '',
        bio: cleanText(data.bio, '', 500),
        especializacao: cleanText(specializations, '', 150),
        cidade: cleanText(data.cidade || data.city || data.cidadeAtual, '', 100),
        estado: cleanText(data.estado || data.uf || data.state, '', 70),
        servicos: services,
      });
    }
  }
  return [...profiles.values()].sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt-BR'));
}

exports.listAgendaFitProfessionals = functions.region(REGION).https.onCall(listAgendaFitProfessionals);
exports.previewPersonalInvite = functions.region(REGION).https.onCall(previewPersonalInvite);
exports.registerStudentWithInvite = functions.region(REGION).https.onCall(registerStudentWithInvite);
exports.claimPersonalInvite = functions.region(REGION).https.onCall(claimPersonalInvite);
exports.listPersonalStudents = functions.region(REGION).https.onCall(listPersonalStudents);
exports.setPersonalStudentStatus = functions.region(REGION).https.onCall(setPersonalStudentStatus);
exports.ensurePersonalIdentity = functions.region(REGION).https.onCall(ensurePersonalIdentity);
exports.findPersonal = findPersonal;
exports.parseCode = parseCode;
exports.verifyInviteOwner = verifyInviteOwner;
exports._test = { parseCode, isPremium, findPersonal, linkedStudentCount, listPersonalStudents, setPersonalStudentStatus, ensurePersonalIdentity };
