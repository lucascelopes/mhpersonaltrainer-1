const assert = require('node:assert/strict');
const test = require('node:test');
const { randomUUID } = require('node:crypto');
const { deleteApp, initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { bookWebAppointment } = require('../schedule_booking');

const localFirestore = /^(?:127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '');

test('keeps one appointment for overlapping requests and recovers an interrupted confirmation', {
  skip: !localFirestore && 'Requires the local Firestore emulator',
}, async () => {
  const app = initializeApp({ projectId: 'demo-mhportal-qa' });
  const db = getFirestore(app);
  const users = db.collection('users');
  const appointments = db.collection('agendamento_mh_agendamento');
  const suffix = randomUUID();
  const personal = users.doc('qa-booking-personal-' + suffix);
  const students = ['first', 'second'].map((label) => users.doc('qa-booking-' + label + '-' + suffix));
  const participants = [personal, ...students];
  const hourMs = 60 * 60 * 1000;
  const dayKey = new Date(Date.now() + 48 * hourMs).toISOString().slice(0, 10);
  const startMs = Date.parse(dayKey + 'T00:00:00Z');
  const requests = students.map((student) => ({
    alunoId: student.id,
    personalId: personal.id,
    dayKey,
    timeZone: 'UTC',
    startMs,
    endMs: startMs + 24 * hourMs,
    startAtMs: startMs + 10 * hourMs,
    endAtMs: startMs + 11 * hourMs,
    horaInicio: '10:00',
    horaFim: '11:00',
    tipo: 'treino',
    attemptId: randomUUID(),
  }));
  const submit = (request) => bookWebAppointment.run(request, { auth: { uid: request.alunoId } });
  const savedForTrainer = () => appointments.where('personalId', '==', personal.id).get();

  try {
    await Promise.all([
      personal.set({ accountType: 'personal' }),
      ...students.map((student) => student.set({ accountType: 'aluno', personalAccountId: personal.id })),
    ]);
    const results = await Promise.allSettled(requests.map(submit));
    const accepted = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    assert.equal(accepted.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.code, 'already-exists');

    const { id, recovered } = accepted[0].value;
    const winningRequest = requests[results.indexOf(accepted[0])];
    assert.equal(recovered, false);
    assert.deepEqual(await submit(winningRequest), { id, recovered: true });

    const saved = await savedForTrainer();
    assert.equal(saved.size, 1);
    assert.equal(saved.docs[0].id, id);
    assert.equal(saved.docs[0].get('alunoId'), winningRequest.alunoId);
    assert.equal(saved.docs[0].get('requestedByStudent'), true);
  } finally {
    try {
      const saved = await savedForTrainer();
      const batch = db.batch();
      for (const doc of saved.docs) batch.delete(doc.ref);
      for (const ref of participants) {
        batch.delete(ref);
        batch.delete(db.collection('web_appointment_locks').doc(ref.id));
      }
      for (const { alunoId, attemptId } of requests) {
        batch.delete(db.collection('web_appointment_requests').doc(alunoId).collection('attempts').doc(attemptId));
      }
      await batch.commit();
    } finally {
      await deleteApp(app);
    }
  }
});
