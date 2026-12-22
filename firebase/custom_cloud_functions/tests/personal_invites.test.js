const assert = require('node:assert/strict');
const test = require('node:test');
const { randomUUID } = require('node:crypto');
const { deleteApp, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const invites = require('../personal_invites');
const { bookWebAppointment } = require('../schedule_booking');

const localEndpoint = /^(?:127\.0\.0\.1|localhost):\d+$/;
const localEmulators = [process.env.FIRESTORE_EMULATOR_HOST, process.env.FIREBASE_AUTH_EMULATOR_HOST]
  .every((host) => localEndpoint.test(host || ''));

test('keeps legacy students in the invite, roster, reactivation and enrollment flows', {
  skip: !localEmulators && 'Requires local Firestore and Authentication emulators',
}, async () => {
  const app = initializeApp({ projectId: 'demo-mhportal-qa' });
  const db = getFirestore(app);
  const users = db.collection('users');
  const suffix = randomUUID().split('-')[0];
  const code = Number.parseInt(suffix, 16) + 1;
  const ref = (role) => users.doc('qa-invite-' + role + '-' + suffix);
  const personal = ref('personal');
  const student = ref('student');
  const invited = ref('invited');
  const third = ref('third');
  const waiting = ref('waiting');
  const refs = [personal, student, invited, third, waiting];
  const context = (profile) => ({ auth: { uid: profile.id } });
  const legacyStudent = {
    accountType: ' Aluno ',
    professorAccount: true,
    objetivoNoApp: 'Treino de teste',
    peso: 70,
  };
  let registeredId;

  try {
    await Promise.all([
      personal.set({ accountType: 'personal', display_name: 'Personal de teste', codigoPersonal: code, servicos: ['Acompanhamento'] }),
      student.set({ ...legacyStudent, personalAccountId: personal.id, codigoPersonal: code, acessoSuspenso: true }),
      invited.set({ ...legacyStudent, display_name: 'Aluno convidado' }),
      third.set({ professorAccount: true, objetivoNoApp: 'Alongamento', codigoPersonal: code }),
      waiting.set({ accountType: 'aluno' }),
    ]);

    const preview = await invites.previewPersonalInvite.run({ code }, {});
    assert.equal(preview.displayName, 'Personal de teste');
    assert.deepEqual(await invites.claimPersonalInvite.run({ code }, context(invited)), { linked: true });
    assert.equal((await invited.get()).data().personalAccountId, personal.id);

    const roster = await invites.listPersonalStudents.run({}, context(personal));
    assert.deepEqual(new Set(roster.map(({ id }) => id)), new Set([student.id, invited.id, third.id]));
    assert.equal(roster.find(({ id }) => id === student.id)?.status, 'inativo');

    assert.deepEqual(
      await invites.setPersonalStudentStatus.run({ studentId: student.id, active: true }, context(personal)),
      { updated: true, active: true },
    );
    assert.equal((await student.get()).data().acessoSuspenso, false);

    const dayKey = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    const startMs = Date.parse(dayKey + 'T00:00:00Z');
    const booked = await bookWebAppointment.run({
      alunoId: third.id,
      personalId: personal.id,
      dayKey,
      timeZone: 'UTC',
      startMs,
      endMs: startMs + 86400000,
      startAtMs: startMs + 10 * 3600000,
      endAtMs: startMs + 11 * 3600000,
      horaInicio: '10:00',
      horaFim: '11:00',
      tipo: 'treino',
    }, context(third));
    const appointment = db.collection('agendamento_mh_agendamento').doc(booked.id);
    refs.push(appointment, ...[third, personal].map((profile) => db.collection('web_appointment_locks').doc(profile.id)));
    const savedAppointment = (await appointment.get()).data();
    assert.equal(savedAppointment.alunoId, third.id);
    assert.equal(savedAppointment.personalId, personal.id);

    const publicDirectory = await invites.listAgendaFitProfessionals.run({}, context(student));
    const listing = publicDirectory.find(({ id }) => id === personal.id);
    assert.equal(listing?.displayName, 'Personal de teste');
    assert.ok(!Object.hasOwn(listing, 'peso') && !Object.hasOwn(listing, 'objetivoNoApp'));

    const registrationEmail = 'qa-invite-' + suffix + '@example.test';
    await invites.registerStudentWithInvite.run({
      code, name: 'Aluno de teste', email: registrationEmail, password: randomUUID(),
    }, {});
    registeredId = (await getAuth(app).getUserByEmail(registrationEmail)).uid;
    assert.equal((await users.doc(registeredId).get()).data().accountType, 'aluno');

    await assert.rejects(
      invites.claimPersonalInvite.run({ code }, context(waiting)),
      (error) => error.code === 'resource-exhausted',
    );
    assert.equal((await waiting.get()).data().personalAccountId, undefined);
  } finally {
    if (registeredId) {
      refs.push(users.doc(registeredId));
      await getAuth(app).deleteUser(registeredId);
    }
    await Promise.all(refs.map((document) => document.delete()));
    await deleteApp(app);
  }
});

test('prepares one usable invitation code for concurrent requests and keeps legacy codes', {
  skip: !localEmulators && 'Requires local Firestore and Authentication emulators',
}, async () => {
  const app = initializeApp({ projectId: 'demo-mhportal-qa' });
  const db = getFirestore(app);
  const suffix = randomUUID().split('-')[0];
  const personal = db.doc('users/invite-first-' + suffix);
  const second = db.doc('users/invite-second-' + suffix);
  const legacy = db.doc('users/invite-legacy-' + suffix);
  const legacySource = db.doc('professorAccount/invite-legacy-' + suffix);
  const legacyCode = 8621160;
  const refs = [personal, second, legacy, legacySource];
  const prepare = (owner) => invites.ensurePersonalIdentity.run({}, { auth: { uid: owner.id } });
  try {
    await Promise.all([
      personal.set({ accountType: 'personal', display_name: 'Primeiro personal QA' }),
      second.set({ accountType: 'personal', display_name: 'Segundo personal QA', codigoPersonal: '0' }),
      legacy.set({ display_name: 'Personal legado QA' }),
      legacySource.set({ uid: legacy.id, codigoPersonal: legacyCode }),
    ]);
    const [first, duplicate, other, existing] = await Promise.all([
      prepare(personal), prepare(personal), prepare(second), prepare(legacy),
    ]);
    for (const code of new Set([first.code, duplicate.code, other.code])) {
      refs.push(db.doc('personalCodes/' + code));
    }
    assert.equal(first.code, duplicate.code);
    assert.notEqual(first.code, other.code);
    assert.equal(existing.code, legacyCode);
    assert.equal((await personal.get()).data().codigoPersonal, first.code);
    assert.equal((await second.get()).data().codigoPersonal, other.code);
    assert.equal((await legacy.get()).data().codigoPersonal, legacyCode);
    assert.equal((await invites.previewPersonalInvite.run({ code: first.code }, {})).displayName, 'Primeiro personal QA');
    assert.equal((await invites.previewPersonalInvite.run({ code: legacyCode }, {})).displayName, 'Personal legado QA');
  } finally {
    await Promise.all(refs.map((document) => document.delete()));
    await deleteApp(app);
  }
});
