// API test: npm run test:api (the server must be running: npm run dev)
// Edge cases: login protection, input limits, concurrent changes, notification completeness,
// deactivated people, demoted managers, cleanup job.
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const prisma = require(path.join(serverDir, 'src/lib/prisma'));
const { checkOverdueTasks } = require(path.join(serverDir, 'src/jobs/overdueChecker'));
const { cleanupOldNotifications } = require(path.join(serverDir, 'src/jobs/cleanup'));

const BASE = 'http://localhost:5000/api';
let pass = 0, fail = 0;
async function call(method, url, token, body, raw) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: raw !== undefined ? raw : body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}
function check(label, res, expected, extra = true) {
  const ok = res.status === expected && extra;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${res.status}] ${label}${ok ? '' : '  → ' + JSON.stringify(res.body)}`);
}
const fact = (label, ok, info) => check(label, { status: ok ? 200 : 500, body: info }, 200);
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).body.token;
const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();
const notes = (where) => prisma.notification.findMany({ where, orderBy: { id: 'asc' } });
async function cleanup() {
  const t = { endsWith: '@test.local' };
  await prisma.task.deleteMany({ where: { OR: [{ assignedTo: { email: t } }, { assignedBy: { email: t } }] } });
  await prisma.notification.deleteMany({ where: { recipient: { email: t } } });
  return prisma.user.deleteMany({ where: { email: t } });
}

(async () => {
  try {
    await cleanup();
    let n;
    const admin = await login('admin@company.local', 'ChangeMe@123');
    const P = 'Pass@1234';
    const mk = async (body) => (await call('POST', '/users', admin, { password: P, ...body })).body.user;
    const mgrA = await mk({ name: 'T Mgr A', email: 'mgra@test.local', role: 'manager' });
    const emp1 = await mk({ name: 'T Emp 1', email: 'emp1@test.local', reportsToId: mgrA.id });
    const emp2 = await mk({ name: 'T Emp 2', email: 'emp2@test.local', reportsToId: mgrA.id });
    const mA = await login('mgra@test.local', P);
    const e1 = await login('emp1@test.local', P);

    // ===== Login protection
    const fakeEmail = `bf-${Date.now()}@test.local`;
    let codes = [];
    for (let i = 0; i < 10; i++) codes.push((await call('POST', '/auth/login', null, { email: fakeEmail, password: 'wrong-pass' })).status);
    fact('10 failed logins → all 401', codes.every((c) => c === 401), codes);
    check('11th attempt → 429 blocked', await call('POST', '/auth/login', null, { email: fakeEmail, password: 'wrong-pass' }), 429);
    check('other accounts are not blocked', await call('POST', '/auth/login', null, { email: 'emp2@test.local', password: P }), 200);

    const time = async (body) => { const t = Date.now(); await call('POST', '/auth/login', null, body); return Date.now() - t; };
    const tWrongPw = await time({ email: 'emp2@test.local', password: 'wrong-pass' });
    const tNoUser = await time({ email: `nobody-${Date.now()}@test.local`, password: 'wrong-pass' });
    fact('unknown email takes about as long as a wrong password (no email guessing)', tNoUser >= tWrongPw * 0.5, { tWrongPw, tNoUser });

    // ===== Input checks
    check('broken JSON → 400 friendly message', await call('POST', '/tasks', mA, null, '{"title": "x",'), 400);
    check('name > 100 chars → 400', await call('POST', '/users', admin, { name: 'x'.repeat(101), email: 'long@test.local', password: P }), 400);
    check('position > 100 chars → 400', await call('PATCH', `/users/${emp1.id}`, admin, { position: 'x'.repeat(101) }), 400);
    check('password > 72 bytes → 400', await call('POST', '/users', admin, { name: 'X', email: 'pw@test.local', password: 'a'.repeat(73) }), 400);
    check('title > 191 chars → 400', await call('POST', '/tasks', mA, { title: 'x'.repeat(192), deadline: inDays(1), assignedToId: emp1.id }), 400);
    check('description > 5000 chars → 400', await call('POST', '/tasks', mA, { title: 'x', description: 'x'.repeat(5001), deadline: inDays(1), assignedToId: emp1.id }), 400);
    check('deadline 6 years ahead → 400', await call('POST', '/tasks', mA, { title: 'x', deadline: inDays(6 * 366), assignedToId: emp1.id }), 400);
    let r = await call('POST', '/tasks', mA, { title: 'T'.repeat(191), deadline: inDays(1), assignedToId: emp1.id });
    check('max-length title works (notification no longer too long — was a 500)', r, 201);
    await call('DELETE', `/tasks/${r.body.task?.id}`, mA);

    // ===== Password changes log out other sessions
    const e2a = await login('emp2@test.local', P);
    const e2b = await login('emp2@test.local', P);
    r = await call('POST', '/auth/change-password', e2a, { currentPassword: P, newPassword: 'Changed@123' });
    check('change-password → 200', r, 200);
    check('...this session still works', await call('GET', '/auth/me', e2a), 200);
    check('...other session logged out', await call('GET', '/auth/me', e2b), 401);
    await call('POST', `/users/${emp2.id}/reset-password`, admin, { newPassword: P });
    check('admin reset-password → user logged out everywhere', await call('GET', '/auth/me', e2a), 401);
    const e2 = await login('emp2@test.local', P);

    // ===== Concurrent status change
    let t = (await call('POST', '/tasks', mA, { title: 'Race', deadline: inDays(2), assignedToId: emp1.id })).body.task;
    const both = await Promise.all([
      call('PATCH', `/tasks/${t.id}/status`, e1, { status: 'in_progress' }),
      call('PATCH', `/tasks/${t.id}/status`, e1, { status: 'in_progress' }),
    ]);
    const statuses = both.map((x) => x.status).sort();
    fact('two clicks at once → exactly one wins, other gets 409/400', statuses[0] === 200 && [400, 409].includes(statuses[1]), both.map((x) => x.body));

    // ===== Notifications for edits / reopen / delete
    await call('PATCH', `/tasks/${t.id}`, mA, { deadline: '2030-03-01T17:00:00+05:30', priority: 'high' });
    n = await notes({ taskId: t.id, type: 'task_updated' });
    fact('deadline + priority change → task_updated to employee', n.length === 1 && n[0].recipientId === emp1.id
      && n[0].message.includes('deadline → 1 Mar 2030, 5:00 pm') && n[0].message.includes('priority → high'), n.map((x) => x.message));
    await call('PATCH', `/tasks/${t.id}`, mA, { priority: 'high' });
    fact('saving the same value → no notification', (await notes({ taskId: t.id, type: 'task_updated' })).length === 1);
    await call('PATCH', `/tasks/${t.id}/status`, e1, { status: 'completed' });
    await call('PATCH', `/tasks/${t.id}/status`, mA, { status: 'in_progress' });
    n = await notes({ taskId: t.id, type: 'task_updated' });
    fact('manager reopens → employee told "Completed to In Progress"', n.length === 2 && n[1].message.includes('from Completed to In Progress'), n.map((x) => x.message));
    await call('PATCH', `/tasks/${t.id}`, mA, { assignedToId: emp2.id });
    n = await notes({ taskId: t.id, type: 'task_unassigned' });
    fact('reassigned → old assignee gets task_unassigned', n.length === 1 && n[0].recipientId === emp1.id, n);
    await call('DELETE', `/tasks/${t.id}`, mA);
    n = await notes({ recipientId: emp2.id, type: 'task_unassigned', taskId: null });
    fact('open task deleted → assignee told (no task link)', n.length === 1 && n[0].message.includes('deleted the task "Race"'), n);
    const done = (await call('POST', '/tasks', mA, { title: 'Done one', deadline: inDays(2), assignedToId: emp2.id })).body.task;
    await call('PATCH', `/tasks/${done.id}/status`, mA, { status: 'completed' });
    const before = (await notes({ recipientId: emp2.id, type: 'task_unassigned' })).length;
    await call('DELETE', `/tasks/${done.id}`, mA);
    fact('completed task deleted → no notification', (await notes({ recipientId: emp2.id, type: 'task_unassigned' })).length === before);

    // ===== Deactivated assigner: "completed" goes to the employee's manager + admin instead
    const mgrC = await mk({ name: 'T Mgr C', email: 'mgrc@test.local', role: 'manager' });
    const emp5 = await mk({ name: 'T Emp 5', email: 'emp5@test.local', reportsToId: mgrC.id });
    const mC = await login('mgrc@test.local', P);
    t = (await call('POST', '/tasks', mC, { title: 'Orphan', deadline: inDays(2), assignedToId: emp5.id })).body.task;
    await call('PATCH', `/users/${emp5.id}`, admin, { reportsToId: mgrA.id }); // move emp5 to team A
    check('deactivate manager C (no team left)', await call('PATCH', `/users/${mgrC.id}`, admin, { isActive: false }), 200);
    const e5 = await login('emp5@test.local', P);
    await call('PATCH', `/tasks/${t.id}/status`, e5, { status: 'in_progress' });
    await call('PATCH', `/tasks/${t.id}/status`, e5, { status: 'completed' });
    const ids = (await notes({ taskId: t.id, type: 'task_completed' })).map((x) => x.recipientId).sort((a, b) => a - b);
    fact('completed → emp\'s manager + admin, NOT the deactivated assigner', JSON.stringify(ids) === JSON.stringify([1, mgrA.id].sort((a, b) => a - b)), ids);

    // ===== Overdue task of a deactivated employee says so
    const emp6 = await mk({ name: 'T Emp 6', email: 'emp6@test.local', reportsToId: mgrA.id });
    const late = await prisma.task.create({ data: { title: 'Left behind', deadline: new Date(Date.now() - 60000), assignedToId: emp6.id, assignedById: mgrA.id } });
    await call('PATCH', `/users/${emp6.id}`, admin, { isActive: false, keepTasks: true });
    await checkOverdueTasks();
    n = await notes({ taskId: late.id, type: 'task_overdue' });
    fact('overdue alert mentions the employee is deactivated', n.length === 2 && n.every((x) => x.message.includes('deactivated, please reassign')), n.map((x) => x.message));

    // ===== Standalone reassign tells the old assignee
    const x1 = (await call('POST', '/tasks', mA, { title: 'Leave cover', deadline: inDays(2), assignedToId: emp1.id })).body.task;
    await call('POST', `/users/${emp1.id}/reassign-tasks`, mA, { toUserId: emp2.id, taskIds: [x1.id] });
    n = await notes({ recipientId: emp1.id, type: 'task_unassigned', taskId: null });
    fact('reassign-tasks → old assignee gets a summary', n.some((y) => y.message.includes('moved 1 of your task(s) to T Emp 2')), n.map((y) => y.message));

    // ===== Demoted manager can no longer manage tasks they created
    const mgrD = await mk({ name: 'T Mgr D', email: 'mgrd@test.local', role: 'manager' });
    const emp7 = await mk({ name: 'T Emp 7', email: 'emp7@test.local', reportsToId: mgrD.id });
    const mD = await login('mgrd@test.local', P);
    t = (await call('POST', '/tasks', mD, { title: 'Old boss task', deadline: inDays(2), assignedToId: emp7.id })).body.task;
    await call('PATCH', `/users/${emp7.id}`, admin, { reportsToId: mgrA.id });
    await call('PATCH', `/users/${mgrD.id}`, admin, { role: 'employee' });
    r = await call('PATCH', `/tasks/${t.id}/status`, mD, { status: 'completed' });
    fact('demoted manager cannot change status of old task', [403, 404].includes(r.status), r);

    // ===== Cleanup job
    const oldDate = new Date(Date.now() - 100 * 86400000);
    const oldRead = await prisma.notification.create({ data: { recipientId: emp2.id, type: 'task_assigned', message: 'old read', isRead: true, createdAt: oldDate } });
    const oldUnread = await prisma.notification.create({ data: { recipientId: emp2.id, type: 'task_assigned', message: 'old unread', createdAt: oldDate } });
    await cleanupOldNotifications();
    fact('cleanup: old READ notification deleted', !(await prisma.notification.findUnique({ where: { id: oldRead.id } })));
    fact('cleanup: old UNREAD notification kept', !!(await prisma.notification.findUnique({ where: { id: oldUnread.id } })));
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users.`);
    await prisma.$disconnect();
  }
})();
