// API test: npm run test:api (the server must be running: npm run dev)
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const prisma = require(path.join(serverDir, 'src/lib/prisma'));
const ist = require(path.join(serverDir, 'src/lib/istTime'));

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
function check(label, res, expected, extra = true) {
  const ok = res.status === expected && extra;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${res.status}] ${label}${ok ? '' : '  → ' + JSON.stringify(res.body)}`);
}
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).body.token;
const at = (s) => new Date(s); // IST times written with +05:30
async function cleanup() {
  const t = { endsWith: '@test.local' };
  await prisma.task.deleteMany({ where: { OR: [{ assignedTo: { email: t } }, { assignedBy: { email: t } }] } });
  return prisma.user.deleteMany({ where: { email: t } });
}

(async () => {
  try {
    await cleanup();
    const admin = await login('admin@company.local', 'ChangeMe@123');
    const P = 'Pass@1234';
    const mk = async (body) => (await call('POST', '/users', admin, { password: P, ...body })).body.user;
    const mgrA = await mk({ name: 'T Mgr A', email: 'mgra@test.local', role: 'manager' });
    const mgrB = await mk({ name: 'T Mgr B', email: 'mgrb@test.local', role: 'manager' });
    const emp1 = await mk({ name: 'T Emp 1', email: 'emp1@test.local', reportsToId: mgrA.id });
    const emp2 = await mk({ name: 'T Emp 2', email: 'emp2@test.local', reportsToId: mgrA.id });
    const emp3 = await mk({ name: 'T Emp 3', email: 'emp3@test.local', reportsToId: mgrB.id });
    const [mA, mB, e1] = await Promise.all(['mgra', 'mgrb', 'emp1'].map((n) => login(`${n}@test.local`, P)));
    // those logins created sessions "now" — remove them so the numbers below are exact
    await prisma.session.deleteMany({ where: { userId: { in: [emp1.id, emp2.id, emp3.id] } } });
    const now = Date.now();

    // emp1: two overlapping tabs on 1 Dec (09:00–13:00 and 12:00–18:00 IST) → 9 h, not 10
    await prisma.session.createMany({ data: [
      { userId: emp1.id, loginAt: at('2026-12-01T09:00:00+05:30'), logoutAt: at('2026-12-01T13:00:00+05:30'), lastSeenAt: at('2026-12-01T13:00:00+05:30'), logoutType: 'manual' },
      { userId: emp1.id, loginAt: at('2026-12-01T12:00:00+05:30'), logoutAt: at('2026-12-01T18:00:00+05:30'), lastSeenAt: at('2026-12-01T18:00:00+05:30'), logoutType: 'auto' },
      // overnight 2 Dec 22:00 → 3 Dec 02:00 IST → 2 h on each day
      { userId: emp1.id, loginAt: at('2026-12-02T22:00:00+05:30'), logoutAt: at('2026-12-03T02:00:00+05:30'), lastSeenAt: at('2026-12-03T02:00:00+05:30'), logoutType: 'manual' },
      // emp2: online right now for 30 min
      { userId: emp2.id, loginAt: new Date(now - 30 * 60000), lastSeenAt: new Date(now) },
      // emp3: browser closed 20 min ago after 40 min of work (open session, no heartbeat)
      { userId: emp3.id, loginAt: new Date(now - 60 * 60000), lastSeenAt: new Date(now - 20 * 60000) },
    ] });

    // --- Summary
    let r = await call('GET', `/attendance/summary?from=2026-12-01&to=2026-12-03&userId=${emp1.id}`, admin);
    const s = r.body.users?.[0];
    check('summary: 3 days present, 780 min total', r, 200, s?.daysPresent === 3 && s.totalMinutes === 780);
    const d1 = s?.days[0];
    check('overlapping tabs merged: 1 Dec = 540 min, 2 sessions, 09:00–18:00 IST', r, 200,
      d1?.date === '2026-12-01' && d1.workedMinutes === 540 && d1.sessions === 2
      && d1.firstLogin === '2026-12-01T03:30:00.000Z' && d1.lastLogout === '2026-12-01T12:30:00.000Z');
    check('overnight split at IST midnight: 120 + 120 min', r, 200,
      s?.days[1]?.date === '2026-12-02' && s.days[1].workedMinutes === 120 && s.days[2]?.date === '2026-12-03' && s.days[2].workedMinutes === 120);

    r = await call('GET', `/attendance/summary?userId=${emp2.id}`, admin);
    const s2 = r.body.users?.[0];
    check('online today: ~30 min, lastLogout null, online=true', r, 200,
      s2?.online === true && s2.days[0]?.date === ist.todayIST() && Math.abs(s2.days[0].workedMinutes - 30) <= 1 && s2.days[0].lastLogout === null);
    r = await call('GET', `/attendance/summary?userId=${emp3.id}`, admin);
    const s3 = r.body.users?.[0];
    check('closed browser: counted only to last heartbeat (40 min), offline', r, 200,
      s3?.online === false && Math.abs(s3.days[0]?.workedMinutes - 40) <= 1);

    // --- Visibility
    r = await call('GET', '/attendance/summary', mA);
    check('manager A summary = self + team (3)', r, 200,
      r.body.users?.length === 3 && [mgrA.id, emp1.id, emp2.id].every((id) => r.body.users.some((u) => u.user.id === id)));
    check('manager B cannot see emp1 → 404', await call('GET', `/attendance/summary?userId=${emp1.id}`, mB), 404);
    const e1b = await login('emp1@test.local', P);
    r = await call('GET', '/attendance/summary?from=2026-12-01', e1b);
    check('employee summary = self only', r, 200, r.body.users?.length === 1 && r.body.users[0].user.id === emp1.id);
    check('employee asks for someone else → 404', await call('GET', `/attendance/summary?userId=${emp2.id}`, e1b), 404);
    check('employee /online → 403', await call('GET', '/attendance/online', e1b), 403);

    // --- Online
    r = await call('GET', '/attendance/online', mA);
    const byId = Object.fromEntries((r.body.users || []).map((u) => [u.id, u]));
    const flags = (r.body.users || []).map((u) => u.online);
    check('online: emp2 online since login, emp1 online, online people listed first', r, 200,
      byId[emp2.id]?.online === true && !!byId[emp2.id].onlineSince && byId[emp1.id]?.online === true
      && flags.indexOf(false) === -1 || flags.lastIndexOf(true) < flags.indexOf(false));
    r = await call('GET', `/attendance/online?userId=${emp3.id}`, admin);
    check('emp3 offline, lastActiveAt = last heartbeat', r, 200,
      r.body.users?.[0]?.online === false && Math.abs(new Date(r.body.users[0].lastActiveAt) - (now - 20 * 60000)) < 2000);
    check('manager B online cannot include emp1', await call('GET', `/attendance/online?userId=${emp1.id}`, mB), 404);

    // --- Sessions list
    r = await call('GET', `/attendance/sessions?from=2026-12-01&to=2026-12-03&userId=${emp1.id}`, admin);
    check('sessions list: 3 sessions, newest first, durations 240/360/240', r, 200,
      r.body.sessions?.length === 3 && r.body.sessions.map((x) => x.durationMinutes).join() === '240,360,240'
      && r.body.sessions[0].user.name === 'T Emp 1' && r.body.sessions[1].logoutType === 'auto');

    // --- Range validation
    check('bad date → 400', await call('GET', '/attendance/summary?from=2026-02-30', admin), 400);
    check('from after to → 400', await call('GET', '/attendance/summary?from=2026-12-10&to=2026-12-01', admin), 400);
    check('range > 92 days → 400', await call('GET', '/attendance/summary?from=2026-01-01&to=2026-12-31', admin), 400);
    check('bad userId → 400', await call('GET', '/attendance/summary?userId=abc', admin), 400);
    check('no token → 401', await call('GET', '/attendance/summary'), 401);

    // --- Deactivated user without attendance is hidden, with attendance is shown
    await call('PATCH', `/users/${emp3.id}`, admin, { isActive: false });
    r = await call('GET', '/attendance/summary?from=2026-12-01&to=2026-12-03', mB);
    check('deactivated user with no attendance in range hidden', r, 200, !r.body.users.some((u) => u.user.id === emp3.id));
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users (+ sessions).`);
    await prisma.$disconnect();
  }
})();
