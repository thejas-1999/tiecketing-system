// Job test: npm run test:api (the server must be running: npm run dev)
// "No tasks" alerts — calls the job directly with sessions put straight into the database
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const prisma = require(path.join(serverDir, 'src/lib/prisma'));
const { checkIdleEmployees } = require(path.join(serverDir, 'src/jobs/idleChecker'));

const BASE = 'http://localhost:5000/api';
let pass = 0, fail = 0;

async function call(method, url, token, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}
function check(label, ok, info = '') {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : '  → ' + info}`);
}
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).body.token;
const MIN = 60000;
const ago = (m) => new Date(Date.now() - m * MIN);
const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();
const idleAlerts = (recipientId, name) => prisma.notification.count({
  where: { recipientId, type: 'employee_idle', message: { startsWith: name } },
});
// A login that has been alive for `minutes` (heartbeat just now) — or a finished one
const liveSession = (userId, minutes) => prisma.session.create({ data: { userId, loginAt: ago(minutes), lastSeenAt: new Date() } });
const pastSession = (userId, from, to) => prisma.session.create({ data: { userId, loginAt: ago(from), logoutAt: ago(to), lastSeenAt: ago(to), logoutType: 'manual' } });

async function cleanup() {
  const t = { endsWith: '@test.local' };
  await prisma.notification.deleteMany({ where: { type: 'employee_idle', message: { startsWith: 'Idle ' } } }); // the admin's copies
  await prisma.task.deleteMany({ where: { OR: [{ assignedTo: { email: t } }, { assignedBy: { email: t } }] } });
  return prisma.user.deleteMany({ where: { email: t } });
}

(async () => {
  try {
    await cleanup();
    const admin = await login('admin@company.local', 'ChangeMe@123');
    const adminUser = await prisma.user.findUnique({ where: { email: 'admin@company.local' } });
    const P = 'Pass@1234';
    const mk = async (body) => (await call('POST', '/users', admin, { password: P, ...body })).body.user;
    const mgr = await mk({ name: 'Idle Mgr', email: 'idle.mgr@test.local', role: 'manager' });
    const sitting = await mk({ name: 'Idle Sitting', email: 'idle.sit@test.local', reportsToId: mgr.id });
    const short = await mk({ name: 'Idle Short', email: 'idle.short@test.local', reportsToId: mgr.id });
    const home = await mk({ name: 'Idle Went Home', email: 'idle.home@test.local', reportsToId: mgr.id });
    const working = await mk({ name: 'Idle Working', email: 'idle.work@test.local', reportsToId: mgr.id });
    const orphan = await mk({ name: 'Idle No Manager', email: 'idle.orphan@test.local' });
    // Accounts made 6 h ago, so "free since" is 6 h ago
    await prisma.user.updateMany({ where: { email: { startsWith: 'idle.', endsWith: '@test.local' } }, data: { createdAt: ago(360) } });

    await liveSession(sitting.id, 150);  // logged in 2.5 h, no tasks → alert
    await liveSession(short.id, 60);     // only 1 h → not yet
    await pastSession(home.id, 300, 60); // 4 h earlier, but logged out now → no alert
    await liveSession(working.id, 200);  // has a task → no alert
    await call('POST', '/tasks', admin, { title: 'Real work', deadline: inDays(2), assignedToId: working.id });
    await liveSession(orphan.id, 180);   // no manager → admin is told

    await checkIdleEmployees();
    check('logged in 2.5 h without tasks → manager alerted', (await idleAlerts(mgr.id, 'Idle Sitting')) === 1);
    const n = await prisma.notification.findFirst({ where: { recipientId: mgr.id, type: 'employee_idle' } });
    check('message says how long, and that they never had a task', /logged in for 2h 30m without work/.test(n?.message) && /not had a task yet/.test(n?.message), n?.message);
    check('only 1 h logged in → no alert yet', (await idleAlerts(mgr.id, 'Idle Short')) === 0);
    check('logged out (went home) → no alert', (await idleAlerts(mgr.id, 'Idle Went Home')) === 0);
    check('has a task → no alert', (await idleAlerts(mgr.id, 'Idle Working')) === 0);
    check('no manager → the admin is alerted', (await idleAlerts(adminUser.id, 'Idle No Manager')) === 1);
    check('the employee themselves gets nothing', (await prisma.notification.count({ where: { recipientId: sitting.id, type: 'employee_idle' } })) === 0);

    await checkIdleEmployees();
    check('checking again within the hour → no duplicate', (await idleAlerts(mgr.id, 'Idle Sitting')) === 1);

    await prisma.user.update({ where: { id: sitting.id }, data: { idleAlertedAt: ago(61) } });
    await checkIdleEmployees();
    check('an hour later, still free → alerted again', (await idleAlerts(mgr.id, 'Idle Sitting')) === 2);

    // Gets a task → alerts stop
    await prisma.user.update({ where: { id: sitting.id }, data: { idleAlertedAt: ago(61) } });
    await call('POST', '/tasks', admin, { title: 'Finally something', deadline: inDays(1), assignedToId: sitting.id });
    await checkIdleEmployees();
    check('after getting a task → no more alerts', (await idleAlerts(mgr.id, 'Idle Sitting')) === 2);

    // Manager deactivated → falls back to the admin
    await call('PATCH', `/users/${short.id}`, admin, { reportsToId: null });
    await prisma.session.updateMany({ where: { userId: short.id }, data: { loginAt: ago(130) } });
    await checkIdleEmployees();
    check('after 2 h+ (moved out of the team) → admin alerted instead', (await idleAlerts(adminUser.id, 'Idle Short')) === 1);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users and their tasks.`);
    await prisma.$disconnect();
  }
})();
