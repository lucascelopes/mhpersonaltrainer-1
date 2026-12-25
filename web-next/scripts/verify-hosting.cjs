const { createHash } = require('node:crypto');
const { readFile, readdir } = require('node:fs/promises');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '../out');
const staticRoot = join(root, '_next/static');
const redirects = [
  ['/me', 302, '/'],
  ['/me?source=portal', 302, '/?source=portal'],
  ['/funcionalidades', 301, '/beneficios'],
  ['/planos', 301, '/#planos'],
  ['/sobre', 301, '/equipe'],
  ['/app/?source=home', 301, '/app?source=home'],
  ['/students/?source=roster', 301, '/students?source=roster'],
  ['/workouts/', 301, '/workouts'],
  ['/admin/', 301, '/admin'],
  ['/academy/', 301, '/academy'],
  ['/login/?redirect=%2Fstudents%2Fqa-release', 301, '/login?redirect=%2Fstudents%2Fqa-release'],
];

const routes = new Map([
  ['/login', 'login.html'],
  ['/login-aluno', 'login-aluno.html'],
  ['/forgot-password?from=personal&redirect=%2Fstudents', 'forgot-password.html'],
  ['/app', 'app.html'],
  ['/progress', 'progress.html'],
  ['/workouts', 'workouts.html'],
  ['/workout/archived', 'workout/archived.html'],
  ['/workout/templates', 'workout/templates.html'],
  ['/start-workout', 'start-workout.html'],
  ['/workout/create', 'workout/create.html'],
  ['/workout/exercise/qa-release', 'workout/exercise/placeholder.html'],
  ['/workout/qa-release', 'workout/placeholder.html'],
  ['/students', 'students.html'],
  ['/students/qa-release', 'students/placeholder.html'],
  ['/schedule', 'schedule.html'],
  ['/schedule/create', 'schedule/create.html'],
  ['/schedule/qa-release', 'schedule/placeholder.html'],
  ['/feedbacks', 'feedbacks.html'],
  ['/notifications/admin', 'notifications/admin.html'],
  ['/documents', 'documents.html'],
  ['/documents/upload', 'documents/upload.html'],
  ['/documents/view/qa-release', 'documents/view/placeholder.html'],
  ['/chat/qa-release', 'chat/placeholder.html'],
  ['/evaluations', 'evaluations.html'],
  ['/evaluations/online', 'evaluations/online.html'],
  ['/evaluations/qa-release', 'evaluations/placeholder.html'],
  ['/ai/assistant', 'ai/assistant.html'],
  ['/mh-agenda-fit', 'mh-agenda-fit.html'],
  ['/profile/subscription', 'profile/subscription.html'],
  ['/admin', 'admin.html'],
  ['/admin/dashboard', 'admin/dashboard.html'],
  ['/admin/emails', 'admin/emails.html'],
  ['/admin/support', 'admin/support.html'],
  ['/admin/students', 'admin/students.html'],
  ['/admin/users', 'admin/users.html'],
  ['/admin/academy', 'admin/academy.html'],
  ['/admin/student/qa-release', 'admin/student/placeholder.html'],
  ['/admin/treinors/qa-release', 'admin/treinors/placeholder.html'],
]);

const hash = (data) => createHash('sha256').update(data).digest('hex');
const expectedCallables = [
  'bookWebAppointment',
  'webAssistantReply',
  'listAgendaFitProfessionals',
  'createWebSubscriptionCheckout',
];

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function run() {
  const origin = new URL(process.argv[2] || 'http://127.0.0.1:5000');
  const release = process.argv[3] === '--release';
  check(!process.argv[3] || release, 'The optional build mode must be --release.');
  check(origin.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname),
    'Use the address of a local Firebase Hosting emulator.');
  const request = (route) => fetch(new URL(route, origin), {
    redirect: 'manual',
    signal: AbortSignal.timeout(12000),
  });

  for (const [route, status, destination] of redirects) {
    const response = await request(route);
    const location = response.headers.get('location');
    check(response.status === status && location && new URL(location, origin).href === new URL(destination, origin).href,
      `${route} did not redirect to ${destination} with HTTP ${status}.`);
  }

  for (const [route, file] of routes) {
    const expected = hash(await readFile(join(root, file)));
    const response = await request(route);
    check(response.status === 200, `${route} returned HTTP ${response.status}.`);
    check(hash(Buffer.from(await response.arrayBuffer())) === expected,
      `${route} served different content from ${file} in this export.`);
  }

  const payloads = [...routes].filter(([, file]) => file.endsWith('/placeholder.html'));
  payloads.push(['/workout/create', 'workout/create.html']);
  for (const [route, file] of payloads) {
    const expectedFile = file.replace(/\.html$/, '.txt');
    const response = await request(`${route}.txt?_rsc=verify-hosting`);
    const contentType = response.headers.get('content-type') || '';
    check(response.status === 200 && contentType.startsWith('text/plain'),
      `${route}.txt did not serve the Next.js navigation payload as text/plain.`);
    check(hash(Buffer.from(await response.arrayBuffer())) === hash(await readFile(join(root, expectedFile))),
      `${route}.txt served different content from ${expectedFile} in this export.`);
  }

  for (const route of ['/students/qa-release', '/workout/exercise/qa-release']) {
    const response = await request(`${route}/?source=shared`);
    check(response.status === 200 && hash(Buffer.from(await response.arrayBuffer())) ===
      hash(await readFile(join(root, routes.get(route)))),
    `${route}/ did not serve the expected dynamic page with a trailing slash.`);
  }

  const missing = await request('/qa-hosting-missing');
  check(missing.status === 404, 'An unknown route did not return HTTP 404.');

  const files = await readdir(staticRoot, { recursive: true });
  const scriptNames = files.filter((name) => name.endsWith('.js'));
  const deniedSecretPattern = /sk-or-v1-[a-f0-9]{64}|sk_live_[a-zA-Z0-9]{16,}|sk_test_[a-zA-Z0-9]{16,}/;
  const { projects } = JSON.parse(await readFile(join(__dirname, '../../.firebaserc'), 'utf8'));
  check(typeof projects?.default === 'string' && projects.default.length > 0, 'Firebase project alias is missing.');
  let hasProject = false;
  let hasDisabledPublicAi = false;
  const callablesFound = new Set();
  for (const file of scriptNames) {
    const source = await readFile(join(staticRoot, file), 'utf8');
    check(!deniedSecretPattern.test(source), 'A Stripe or OpenRouter private-key pattern appeared in client JavaScript.');
    hasProject ||= source.includes(projects.default);
    hasDisabledPublicAi ||= source.includes('hosting-preview-disabled');
    if (release) {
      for (const name of expectedCallables) {
        if (source.includes(name)) callablesFound.add(name);
      }
    }
  }
  check(hasProject, 'The configured Firebase project is absent from client JavaScript.');
  check(hasDisabledPublicAi, 'The Hosting marker for the disabled public AI key is absent.');

  async function verifyPageBundle(pagePath) {
    const matches = scriptNames.map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.startsWith(`chunks/app/${pagePath}/page-`) && !file.substring(`chunks/app/${pagePath}/`.length).includes('/'));
    check(matches.length === 1, `Expected exactly one JavaScript entry for ${pagePath}.`);
    const [file] = matches;
    const bytes = await readFile(join(staticRoot, file));
    const served = await request(`/_next/static/${file}`);
    check(served.status === 200 && hash(Buffer.from(await served.arrayBuffer())) === hash(bytes),
      `Hosting did not serve the local JavaScript export for ${pagePath}.`);
    return bytes;
  }

  const login = await verifyPageBundle('(auth)/login');
  check(!login.includes('Aluno (mobile)'), 'The old restricted student login label is present.');
  const booking = await verifyPageBundle('(app)/schedule/create');
  const usesLegacyBooking = booking.includes('Confira a agenda antes de tentar novamente.');
  check(usesLegacyBooking !== release, release
    ? 'Set NEXT_PUBLIC_WEB_BOOKING_MODE=transactional for the full release.'
    : 'The production-compatible export must use the existing Firestore booking flow.');
  if (release) {
    const missing = expectedCallables.filter((name) => !callablesFound.has(name));
    check(missing.length === 0, `Release client is missing callable references: ${missing.join(', ')}.`);
    const outline = await verifyPageBundle('(app)/evaluations/online');
    check(outline.includes('Gerar com IA'), 'Enable the evaluation outline with NEXT_PUBLIC_WEB_ASSISTANT_ENABLED=1 for the full release.');
    console.log(`Verified ${expectedCallables.length} callable references and the enabled evaluation outline.`);
  }
  console.log(`Verified ${redirects.length} redirect cases, ${routes.size} HTML responses, ${payloads.length} Next.js navigation payloads and the public Hosting bundle.`);
}

run().catch((error) => {
  console.error(`Hosting verification failed: ${error.message}`);
  process.exitCode = 1;
});
