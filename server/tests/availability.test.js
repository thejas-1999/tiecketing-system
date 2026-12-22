// API test: npm run test:api (the server must be running: npm run dev)
// GET /api/users/availability — who has no unfinished tasks, since when, online time while free
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const prisma = require(path.join(serverDir, 'src/lib/prisma'));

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
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${res.status}] ${label}${ok ? '' : '  → ' + JSON.stringify(res.body).slice(0, 400)}`);
}
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).body.token;
const H = 3600000;
const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();
const ago = (h) => new Date(Date.now() - h * H);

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
    const mgr = await mk({ name: 'Av Mgr', email: 'av.mgr@test.local', role: 'manager' });
    const mgr2 = await mk({ name: 'Av Mgr Two', email: 'av.mgr2@test.local', role: 'manager' });
    const busy = await mk({ name: 'Av Busy', email: 'av.busy@test.local', reportsToId: mgr.id });
    const done = await mk({ name: 'Av Done', email: 'av.done@test.local', reportsToId: mgr.id });
    const fresh = await mk({ name: 'Av Fresh', email: 'av.fresh@test.local', reportsToId: mgr.id });
    const other = await mk({ name: 'Av Other Team', email: 'av.other@test.local', reportsToId: mgr2.id });
    const gone = await mk({ name: 'Av Gone', email: 'av.gone@test.local', reportsToId: mgr.id });
    const mTok = await login('av.mgr@test.local', P);
    const eTok = await login('av.busy@test.local', P);

    // busy: 2 open tasks, one overdue (made overdue directly in the DB)
    const t1 = (await call('POST', '/tasks', mTok, { title: 'Busy 1', deadline: inDays(2), assignedToId: busy.id })).body.task;
    const t2 = (await call('POST', '/tasks', mTok, { title: 'Busy 2', deadline: inDays(3), assignedToId: busy.id })).body.task;
    await prisma.task.update({ where: { id: t2.id }, data: { deadline: ago(5), overdueNotified: true } });
    // done: finished a task 30 h ago, then online 2 h + 1 h since (and 4 h BEFORE, which must not count)
    const t3 = (await call('POST', '/tasks', mTok, { title: 'Finished report', deadline: inDays(2), assignedToId: done.id })).body.task;
    await prisma.task.update({ where: { id: t3.id }, data: { status: 'completed', startedAt: ago(40), completedAt: ago(30) } });
    await prisma.user.update({ where: { id: done.id }, data: { createdAt: ago(100) } });
    await prisma.session.createMany({ data: [
      { userId: done.id, loginAt: ago(36), logoutAt: ago(32), lastSeenAt: ago(32), logoutType: 'manual' }, // before free
      { userId: done.id, loginAt: ago(31), logoutAt: ago(28), lastSeenAt: ago(28), logoutType: 'manual' }, // 31 h→28 h ago: only the 2 h after becoming free count
      { userId: done.id, loginAt: ago(5), logoutAt: ago(4), lastSeenAt: ago(4), logoutType: 'auto' },      // 1 h
    ] });
    await call('PATCH', `/users/${gone.id}`, admin, { isActive: false });

    // --- Admin view
    let r = await call('GET', '/users/availability', admin);
    const find = (name) => r.body.people?.find((p) => p.name === name);
    check('admin: managers + employees, only active', r, 200,
      !!find('Av Mgr') && !!find('Av Other Team') && !find('Av Gone') && !r.body.people.some((p) => p.role === 'admin'));
    const b = find('Av Busy');
    check('busy person: 2 open, 1 overdue, not free', r, 200,
      b && b.free === false && b.openTasks === 2 && b.overdueTasks === 1 && b.freeSince === null && b.onlineMinutesWhileFree === null
      && Math.abs(new Date(b.nextDeadline) - ago(5)) < 60000); // earliest deadline = the overdue one
    const d = find('Av Done');
    check('free since their last completed task (30 h ago)', r, 200,
      d && d.free === true && Math.abs(new Date(d.freeSince) - ago(30)) < 60000 && Math.abs(d.freeMinutes - 30 * 60) <= 1
      && d.lastCompletedTask?.title === 'Finished report');
    check('online while free = only the time after they became free (2 h + 1 h)', r, 200,
      d && Math.abs(d.onlineMinutesWhileFree - 180) <= 1);
    const f = find('Av Fresh');
    check('never had a task → free since the account was made', r, 200,
      f && f.free && f.lastCompletedTask === null && Math.abs(new Date(f.freeSince) - new Date(fresh.createdAt)) < 1000 && f.onlineMinutesWhileFree === 0);
    check('free people first, longest free at the top', r, 200,
      r.body.people.findIndex((p) => p.name === 'Av Done') < r.body.people.findIndex((p) => p.name === 'Av Fresh')
      && r.body.people.findIndex((p) => p.name === 'Av Fresh') < r.body.people.findIndex((p) => p.name === 'Av Busy'));
    check('summary counts', r, 200, r.body.summary.total === r.body.people.length && r.body.summary.free + r.body.summary.busy === r.body.summary.total);

    r = await call('GET', '/users/availability?free=true&role=manager', admin);
    check('admin: ?free=true&role=manager → only free managers', r, 200,
      r.body.people.length > 0 && r.body.people.every((p) => p.free && p.role === 'manager') && !!r.body.people.find((p) => p.name === 'Av Mgr Two'));
    r = await call('GET', `/users/availability?managerId=${mgr.id}`, admin);
    check('admin: ?managerId → one team', r, 200, r.body.people.length === 3 && r.body.people.every((p) => p.reportsTo?.id === mgr.id));
    check('admin: bad role filter → 400', await call('GET', '/users/availability?role=admin', admin), 400);

    // --- Manager view: own active employees only
    r = await call('GET', '/users/availability', mTok);
    check('manager: own team only (no other team, no managers, no deactivated)', r, 200,
      r.body.people.length === 3 && !find('Av Other Team') && !find('Av Mgr') && !find('Av Gone'));
    r = await call('GET', '/users/availability?free=true', mTok);
    check('manager: ?free=true → Done + Fresh', r, 200, r.body.people.map((p) => p.name).sort().join() === 'Av Done,Av Fresh');
    r = await call('GET', `/users/availability?managerId=${mgr2.id}`, mTok);
    check("manager can't look at another team via ?managerId", r, 200, !find('Av Other Team'));

    // --- Employees can't use it
    check('employee → 403', await call('GET', '/users/availability', eTok), 403);
    check('no token → 401', await call('GET', '/users/availability'), 401);

    // --- Finishing the last task makes someone free "now"
    await call('PATCH', `/tasks/${t1.id}/status`, eTok, { status: 'in_progress' });
    await call('PATCH', `/tasks/${t1.id}/status`, eTok, { status: 'completed' });
    await call('PATCH', `/tasks/${t2.id}/status`, mTok, { status: 'completed' });
    r = await call('GET', '/users/availability?free=true', mTok);
    const nowFree = find('Av Busy');
    check('finishing all tasks → free since just now', r, 200, nowFree && nowFree.freeMinutes <= 1 && nowFree.lastCompletedTask.title === 'Busy 2');
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users and their tasks.`);
    await prisma.$disconnect();
  }
})();
