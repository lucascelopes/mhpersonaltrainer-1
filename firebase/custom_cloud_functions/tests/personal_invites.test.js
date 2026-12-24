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
  const suspendedPersonal = ref('suspended-personal');
  const refs = [personal, student, invited, third, waiting, suspendedPersonal];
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
      personal.set({
        accountType: 'personal',
        display_name: 'Personal de teste',
        codigoPersonal: code,
        servicos: [{ nome: 'Acompanhamento', campoPrivado: 'valor de teste' }],
        email: 'qa-personal@example.test',
        phone_number: '0000000000',
        stripeAccountId: 'acct_qa_personal',
      }),
      suspendedPersonal.set({ accountType: 'personal', acessoSuspenso: true }),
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

    await assert.rejects(
      invites.listAgendaFitProfessionals.run({}, {}),
      (error) => error.code === 'unauthenticated',
    );
    const publicDirectory = await invites.listAgendaFitProfessionals.run({}, context(student));
    const listings = new Map(publicDirectory.map((listing) => [listing.id, listing]));
    assert.deepEqual(listings.get(personal.id), {
      id: personal.id,
      uid: personal.id,
      displayName: 'Personal de teste',
      photoUrl: '',
      bio: '',
      especializacao: '',
      cidade: '',
      estado: '',
      servicos: [{ servicos: 'Acompanhamento' }],
    });
    assert.equal(listings.has(suspendedPersonal.id), false);
    assert.equal(listings.has(student.id), false);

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

test('counts direct and legacy links once and lets an existing student refresh their invitation code', {
  skip: !localEmulators && 'Requires local Firestore and Authentication emulators',
}, async () => {
  const app = initializeApp({ projectId: 'demo-mhportal-qa' });
  const db = getFirestore(app);
  const auth = getAuth(app);
  const suffix = randomUUID().split('-')[0];
  const code = Number.parseInt(suffix, 16) + 1;
  const profile = (name) => db.doc('users/qa-invite-quota-' + name + '-' + suffix);
  const personal = profile('personal');
  const direct = profile('direct');
  const reference = profile('reference');
  const nested = profile('nested');
  const path = profile('path');
  const waiting = profile('waiting');
  const otherPersonal = profile('other-personal');
  const fromOtherRoster = profile('other-student');
  const registeredEmail = 'qa-invite-quota-' + suffix + '@example.test';
  const refs = [personal, direct, reference, nested, path, waiting, otherPersonal, fromOtherRoster];
  const student = { accountType: 'aluno' };
  const claim = (ref) => invites.claimPersonalInvite.run({ code }, { auth: { uid: ref.id } });

  try {
    await Promise.all([
      personal.set({ accountType: 'personal', codigoPersonal: code }),
      direct.set({ ...student, personalAccountId: personal.id }),
      reference.set({ ...student, codigoPersonal: String(code), personalAccount: personal }),
      nested.set({ ...student, personalAccount: { id: personal.id }, acessoSuspenso: true }),
      path.set({ ...student, personalAccount: { path: personal.path } }),
      waiting.set(student),
      otherPersonal.set({ accountType: 'personal' }),
      fromOtherRoster.set({ ...student, codigoPersonal: code, personalAccountId: otherPersonal.id }),
    ]);

    await assert.rejects(claim(waiting), (error) => error.code === 'resource-exhausted');
    await assert.rejects(
      invites.registerStudentWithInvite.run({
        code, name: 'Aluno de teste', email: registeredEmail, password: randomUUID(),
      }, {}),
      (error) => error.code === 'resource-exhausted',
    );
    await assert.rejects(auth.getUserByEmail(registeredEmail), (error) => error.code === 'auth/user-not-found');
    assert.equal((await waiting.get()).data().personalAccountId, undefined);

    // Older teams can already have more than four records after a move from another plan.
    const legacy = profile('legacy-code');
    refs.push(legacy);
    await legacy.set({ ...student, codigoPersonal: code });
    assert.deepEqual(await claim(direct), { linked: true });
    assert.equal((await direct.get()).data().codigoPersonal, code);
    await assert.rejects(claim(waiting), (error) => error.code === 'resource-exhausted');

    await Promise.all([legacy.delete(), path.delete()]);
    const [claimed, enrolled] = await Promise.allSettled([
      claim(waiting),
      invites.registerStudentWithInvite.run({
        code, name: 'Aluno de teste', email: registeredEmail, password: randomUUID(),
      }, {}),
    ]);
    const invitationResults = [claimed, enrolled];
    assert.equal(invitationResults.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(invitationResults.find((result) => result.status === 'rejected').reason.code, 'resource-exhausted');
    assert.equal((await waiting.get()).data().personalAccountId, claimed.status === 'fulfilled' ? personal.id : undefined);
    if (enrolled.status === 'fulfilled') {
      const created = await auth.getUserByEmail(registeredEmail);
      assert.equal((await db.doc('users/' + created.uid).get()).data().personalAccountId, personal.id);
    } else {
      await assert.rejects(auth.getUserByEmail(registeredEmail), (error) => error.code === 'auth/user-not-found');
    }
    assert.equal((await fromOtherRoster.get()).data().personalAccountId, otherPersonal.id);
  } finally {
    const registered = await auth.getUserByEmail(registeredEmail).catch((error) => {
      if (error.code !== 'auth/user-not-found') throw error;
      return null;
    });
    if (registered) {
      refs.push(db.doc('users/' + registered.uid));
      await auth.deleteUser(registered.uid);
    }
    await Promise.all(refs.map((ref) => ref.delete()));
    await deleteApp(app);
  }
});

test('retires an old invitation code once the professional has a different primary code', {
  skip: !localEmulators && 'Requires local Firestore and Authentication emulators',
}, async () => {
  const app = initializeApp({ projectId: 'demo-mhportal-qa' });
  const db = getFirestore(app);
  const auth = getAuth(app);
  const suffix = randomUUID().split('-')[0];
  const staleSignupEmail = `qa-invite-review-${suffix}@example.test`;
  const oldCode = Number.parseInt(suffix, 16) + 1;
  const currentCode = oldCode + 1;
  const owner = db.doc('users/qa-invite-retired-' + suffix);
  const legacy = db.doc('professorAccount/qa-invite-retired-' + suffix);
  const second = db.doc('users/qa-invite-active-legacy-' + suffix);
  const secondLegacy = db.doc('professorAccount/qa-invite-active-legacy-' + suffix);
  const student = db.doc('users/qa-invite-reassigned-student-' + suffix);
  const preview = (code, context = {}) => invites.previewPersonalInvite.run({ code }, context);
  const studentContext = { auth: { uid: student.id } };
  const prepare = (ref) => invites.ensurePersonalIdentity.run({}, { auth: { uid: ref.id } });

  try {
    await Promise.all([
      owner.set({ accountType: 'personal', display_name: 'Personal QA' }),
      legacy.set({ uid: owner.id, codigoPersonal: oldCode }),
      student.set({ accountType: 'aluno', codigoPersonal: oldCode, personalAccountId: owner.id, personalAccount: owner }),
    ]);
    const reviewedInvite = await preview(oldCode);
    assert.equal(reviewedInvite.displayName, 'Personal QA');
    assert.equal((await preview(oldCode, studentContext)).alreadyLinked, true);
    const original = await invites.findPersonal(db, invites.parseCode(oldCode));
    await owner.update({ codigoPersonal: currentCode });
    await assert.rejects(preview(oldCode), (error) => error.code === 'not-found');
    assert.equal((await preview(currentCode)).code, String(currentCode));
    const changed = await db.runTransaction((tx) => invites.verifyInviteOwner(tx, original, invites.parseCode(oldCode)));
    assert.equal(changed, null);

    await Promise.all([
      second.set({ display_name: 'Outro personal QA' }),
      secondLegacy.set({ uid: second.id, codigoPersonal: oldCode }),
    ]);
    const latestInvite = await preview(oldCode);
    assert.equal(latestInvite.displayName, 'Outro personal QA');
    assert.notEqual(latestInvite.inviteVersion, reviewedInvite.inviteVersion);
    assert.equal((await prepare(second)).code, oldCode);
    const rejectsStaleInvite = (error) => error.code === 'failed-precondition' && error.details?.reason === 'invite-changed';
    await assert.rejects(invites.claimPersonalInvite.run({
      code: oldCode, inviteVersion: reviewedInvite.inviteVersion,
    }, studentContext), rejectsStaleInvite);
    await assert.rejects(invites.registerStudentWithInvite.run({
      code: oldCode, inviteVersion: reviewedInvite.inviteVersion,
      name: 'Aluno de teste', email: staleSignupEmail, password: randomUUID(),
    }, {}), rejectsStaleInvite);
    await assert.rejects(auth.getUserByEmail(staleSignupEmail), (error) => error.code === 'auth/user-not-found');
    assert.equal((await student.get()).data().personalAccountId, owner.id);
    assert.equal((await preview(oldCode, studentContext)).alreadyLinked, false);
    assert.equal('alreadyLinked' in await preview(oldCode), false);
    assert.equal((await invites.claimPersonalInvite.run({ code: oldCode, inviteVersion: latestInvite.inviteVersion }, studentContext)).linked, true);
    assert.equal((await student.get()).data().personalAccountId, second.id);
    assert.equal((await preview(oldCode, studentContext)).alreadyLinked, true);

    await second.update({ acessoSuspenso: true });
    await assert.rejects(prepare(second), (error) =>
      error.code === 'failed-precondition' && error.details?.reason === 'personal-suspended');
    await second.update({ acessoSuspenso: false, codigoPersonal: currentCode });
    await assert.rejects(prepare(second), (error) =>
      error.code === 'failed-precondition' && error.details?.reason === 'invite-code-conflict');
    assert.equal((await second.get()).data().codigoPersonal, currentCode);
  } finally {
    const unexpectedAccount = await auth.getUserByEmail(staleSignupEmail).catch((error) => {
      if (error.code !== 'auth/user-not-found') throw error;
      return null;
    });
    if (unexpectedAccount) {
      await db.collection('users').doc(unexpectedAccount.uid).delete();
      await auth.deleteUser(unexpectedAccount.uid);
    }
    await Promise.all([owner, legacy, second, secondLegacy, student].map((ref) => ref.delete()));
    await deleteApp(app);
  }
});
