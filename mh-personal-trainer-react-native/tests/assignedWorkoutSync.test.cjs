const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const firebaseApp = require('firebase/app');
const firebaseAuth = require('firebase/auth');
const firestore = require('firebase/firestore');

const root = path.resolve(__dirname, '../..');
const localEndpoint = /^(?:127\.0\.0\.1|localhost):\d+$/;
const useEmulators = [process.env.FIRESTORE_EMULATOR_HOST, process.env.FIREBASE_AUTH_EMULATOR_HOST]
  .every((host) => localEndpoint.test(host || ''));

function loadService(relative, overrides = {}) {
  const file = path.join(root, relative);
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const fromFile = createRequire(file);
  const run = vm.runInThisContext('(function(module, exports, require) {' + source + '\n})', { filename: file });
  run(module, module.exports, (id) => Object.hasOwn(overrides, id) ? overrides[id] : fromFile(id));
  return module.exports;
}

async function waitForRows(read, predicate) {
  const limit = Date.now() + 10000;
  while (Date.now() < limit) {
    if (predicate(read())) return read();
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail('The workout listener did not receive the expected server update.');
}

test('keeps assigned strength and cardio workouts consistent between web and mobile', {
  skip: !useEmulators && 'Requires local Firestore and Authentication emulators',
}, async () => {
  const adminRequire = createRequire(path.join(root, 'firebase/custom_cloud_functions/package.json'));
  const adminApp = adminRequire('firebase-admin/app');
  const projectId = 'demo-mhportal-qa';
  const id = randomUUID().split('-')[0];
  const owner = 'qa-sync-personal-' + id;
  const student = 'qa-sync-student-' + id;
  const credentials = [
    { uid: owner, email: owner + '@example.test', password: randomUUID() },
    { uid: student, email: student + '@example.test', password: randomUUID() },
  ];
  const app = adminApp.initializeApp({ projectId }, id);
  const adminDb = adminRequire('firebase-admin/firestore').getFirestore(app);
  const authAdmin = adminRequire('firebase-admin/auth').getAuth(app);
  const tracked = [];
  const apps = [];
  let stop;
  let stopCardio;
  let stopCardioList;

  async function client(account) {
    const web = firebaseApp.initializeApp({ projectId, apiKey: 'local-emulator-key' }, account.uid);
    apps.push(web);
    const auth = firebaseAuth.getAuth(web);
    firebaseAuth.connectAuthEmulator(auth, 'http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST, { disableWarnings: true });
    const db = firestore.getFirestore(web);
    const location = new URL('http://' + process.env.FIRESTORE_EMULATOR_HOST);
    firestore.connectFirestoreEmulator(db, location.hostname, Number(location.port));
    await firebaseAuth.signInWithEmailAndPassword(auth, account.email, account.password);
    return db;
  }

  try {
    const users = adminDb.collection('users');
    const personalRef = users.doc(owner);
    const studentRef = users.doc(student);
    const assigned = studentRef.collection('createTreinos').doc('sync-strength');
    const cardio = studentRef.collection('treinoaerobico').doc('sync-cardio');
    tracked.push(personalRef, studentRef, assigned, cardio);
    await Promise.all(credentials.map((account) => authAdmin.createUser(account)));
    await Promise.all([
      personalRef.set({ accountType: 'personal', professorAccount: true }),
      studentRef.set({ accountType: 'aluno', personalAccountId: owner }),
    ]);

    const [trainerDb, studentDb] = await Promise.all(credentials.map(client));
    const workoutMetrics = loadService('mh-personal-trainer-react-native/src/utils/workoutMetrics.ts');
    const loadNativeWorkouts = (db) => loadService('mh-personal-trainer-react-native/src/services/workouts.ts', {
      './firebase': { db },
      '../utils/date': loadService('mh-personal-trainer-react-native/src/utils/date.ts'),
      '../utils/workoutMetrics': workoutMetrics,
    });
    const trainerWorkouts = loadNativeWorkouts(trainerDb);
    const studentWorkouts = loadNativeWorkouts(studentDb);
    const webSets = loadService('web-next/lib/workoutSets.ts');
    const workout = {
      nomeDoTreino: 'Treino de sincronização', treino: ['Remada QA', 'Agachamento QA'],
      seriesRep: [2, 1], repeticoes: ['10', '12'], carga: ['15', '10'],
      intervalo: ['45', '60'], duracao: '28 min', arquivos: false,
    };
    const initialSets = [
      [{ reps: '10', load: '15', interval: '45' }, { reps: '10', load: '15', interval: '45' }],
      [{ reps: '12', load: '10', interval: '60' }],
    ];
    let rows;
    let listenerError;
    stop = studentWorkouts.listenToActiveUserWorkouts(student, (items) => { rows = items; }, (error) => { listenerError = error; });
    const read = () => {
      if (listenerError) throw listenerError;
      return rows;
    };

    await waitForRows(read, (items) => Array.isArray(items) && !items.length);
    const webRef = firestore.doc(trainerDb, assigned.path);
    await firestore.setDoc(webRef, {
      ...workout,
      seriesValues: webSets.serializeWorkoutSets(initialSets),
      exerciseConfigs: webSets.serializeNativeWorkoutExercises(assigned.id, workout, initialSets),
    });
    await waitForRows(read, (items) => items?.[0]?.exerciseConfigs?.[0]?.seriesDetalhes?.length === 2);
    const nativeWorkout = (await studentWorkouts.fetchUserWorkoutById(student, assigned.id)).data;
    assert.equal(nativeWorkout.duracao, '28 min');
    assert.equal(nativeWorkout.exerciseConfigs[0].seriesDetalhes.length, 2);

    const edit = nativeWorkout.exerciseConfigs.map((exercise, index) => index === 0 ? {
      ...exercise, seriesDetalhes: [{ repeticoes: '10', carga: '15', intervalo: '45' }, { repeticoes: '14', carga: '20', intervalo: '30' }],
    } : { ...exercise, seriesDetalhes: [] });
    const update = await trainerWorkouts.updateUserWorkout(student, assigned.id, { treino: workout.treino, exerciseConfigs: edit });
    assert.equal(update.error, null);
    const edited = (await firestore.getDocFromServer(webRef)).data();
    const reloaded = webSets.readAssignedWorkoutSets(edited, edited.seriesValues, edited.exerciseConfigs);
    assert.deepEqual(reloaded[0][1], { reps: '14', load: '20', interval: '30' });
    assert.deepEqual(reloaded[1], []);

    await firestore.updateDoc(webRef, {
      lastSessionAt: firestore.serverTimestamp(),
      lastSessionStatus: 'partial',
      lastSessionRemainingExercises: 1,
    });
    const active = await waitForRows(read, (items) => items?.[0]?.lastSessionStatus === 'partial');
    assert.equal(active[0].lastSessionRemainingExercises, 1);
    assert.ok(active[0].lastSessionAt instanceof Date);

    assert.equal((await trainerWorkouts.archiveUserWorkout(student, assigned.id, true)).error, null);
    await waitForRows(read, (items) => Array.isArray(items) && !items.length);
    assert.equal((await studentWorkouts.fetchUserWorkouts(student, false)).data.length, 0);
    assert.equal((await studentWorkouts.fetchUserWorkouts(student, true)).data.length, 1);

    let aerobicWorkout;
    let cardioRows;
    let cardioError;
    let cardioListError;
    stopCardio = studentWorkouts.listenToAerobicWorkout(student, cardio.id, (workout) => {
      aerobicWorkout = workout;
    }, (error) => { cardioError = error; });
    const readCardio = () => {
      if (cardioError) throw cardioError;
      return aerobicWorkout;
    };

    stopCardioList = studentWorkouts.listenToAerobicWorkouts(student, (workouts) => {
      cardioRows = workouts;
    }, (error) => { cardioListError = error; });
    const readCardioList = () => {
      if (cardioListError) throw cardioListError;
      return cardioRows;
    };

    await waitForRows(readCardio, (workout) => workout === null);
    await waitForRows(readCardioList, (workouts) => Array.isArray(workouts) && !workouts.length);
    const cardioRef = firestore.doc(trainerDb, cardio.path);
    await firestore.setDoc(cardioRef, { treinos: ['Bicicleta QA'] });
    const legacy = await waitForRows(readCardio, (workout) => workout?.items[0]?.nome === 'Bicicleta QA');
    assert.equal(legacy.id, cardio.id);
    const listedLegacy = await waitForRows(readCardioList, (workouts) => workouts?.[0]?.items?.[0]?.nome === 'Bicicleta QA');
    assert.equal(listedLegacy[0].id, cardio.id);

    await firestore.updateDoc(cardioRef, {
      items: [{ nome: 'Bicicleta QA', duracaoMin: 23.5, intensidade: 'Moderada' }],
    });
    const updated = await waitForRows(readCardio, (workout) => workout?.items[0]?.duracaoMin === 23.5);
    assert.equal(updated.items[0].intensidade, 'Moderada');
    const listedUpdate = await waitForRows(readCardioList, (workouts) => workouts?.[0]?.items?.[0]?.duracaoMin === 23.5);
    assert.deepEqual(listedUpdate[0].items, updated.items);
    assert.deepEqual((await studentWorkouts.fetchAerobicWorkoutById(student, cardio.id)).data?.items, updated.items);

    await cardio.delete();
    await waitForRows(readCardio, (workout) => workout === null);
    await waitForRows(readCardioList, (workouts) => Array.isArray(workouts) && !workouts.length);
  } finally {
    stop?.();
    stopCardio?.();
    stopCardioList?.();
    await Promise.all(apps.map((clientApp) => firebaseApp.deleteApp(clientApp)));
    await Promise.all(tracked.map((ref) => ref.delete()));
    await Promise.allSettled(credentials.map(({ uid }) => authAdmin.deleteUser(uid)));
    await adminApp.deleteApp(app);
  }
});
