// API test: npm run test:api (the server must be running: npm run dev)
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
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${res.status}] ${label}${ok ? '' : '  → ' + JSON.stringify(res.body)}`);
}
const fake = (ok) => ({ status: ok ? 200 : 500, body: {} });
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).body.token;
const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();

async function cleanup() {
  const t = { endsWith: '@test.local' };
  await prisma.task.deleteMany({ where: { OR: [{ assignedTo: { email: t } }, { assignedBy: { email: t } }] } });
  return prisma.user.deleteMany({ where: { email: t } });
}

(async () => {
  try {
    await cleanup(); // leftovers from a previous failed run
    const admin = await login('admin@company.local', 'ChangeMe@123');
    const P = 'Pass@1234';
    const mk = async (body) => (await call('POST', '/users', admin, { password: P, ...body })).body.user;
    const mgrA = await mk({ name: 'T Mgr A', email: 'mgra@test.local', role: 'manager' });
    const mgrB = await mk({ name: 'T Mgr B', email: 'mgrb@test.local', role: 'manager' });
    const emp1 = await mk({ name: 'T Emp 1', email: 'emp1@test.local', reportsToId: mgrA.id });
    const emp2 = await mk({ name: 'T Emp 2', email: 'emp2@test.local', reportsToId: mgrA.id });
    const emp3 = await mk({ name: 'T Emp 3', email: 'emp3@test.local', reportsToId: mgrB.id });
    const [mA, mB, e1, e2] = await Promise.all(
      ['mgra', 'mgrb', 'emp1', 'emp2'].map((n) => login(`${n}@test.local`, P)));

    // --- Create
    let r = await call('POST', '/tasks', admin, { title: 'Prepare report', description: 'Q4 numbers', priority: 'high', deadline: inDays(2), assignedToId: emp1.id });
    check('admin creates task for emp1', r, 201, r.body.task?.status === 'pending' && r.body.task.isOverdue === false && r.body.task.assignedTo.name === 'T Emp 1');
    const T1 = r.body.task;
    r = await call('POST', '/tasks', mA, { title: 'Fix login bug', deadline: '2030-01-15T18:00:00+05:30', assignedToId: emp2.id });
    check('manager A creates task for own team (IST deadline → UTC)', r, 201, r.body.task?.deadline === '2030-01-15T12:30:00.000Z' && r.body.task.priority === 'medium');
    const T2 = r.body.task;
    r = await call('POST', '/tasks', admin, { title: 'Plan sprint', deadline: inDays(3), assignedToId: mgrA.id });
    check('admin assigns task to a manager', r, 201);
    const T3 = r.body.task;
    r = await call('POST', '/tasks', mB, { title: 'B team task', deadline: inDays(3), assignedToId: emp3.id });
    const T4 = r.body.task;

    check('manager A → other team employee → 403', await call('POST', '/tasks', mA, { title: 'x', deadline: inDays(1), assignedToId: emp3.id }), 403);
    check('manager A → another manager → 403', await call('POST', '/tasks', mA, { title: 'x', deadline: inDays(1), assignedToId: mgrB.id }), 403);
    check('assign to admin → 400', await call('POST', '/tasks', admin, { title: 'x', deadline: inDays(1), assignedToId: 1 }), 400);
    check('employee creates task → 403', await call('POST', '/tasks', e1, { title: 'x', deadline: inDays(1), assignedToId: emp2.id }), 403);
    check('deadline without timezone → 400', await call('POST', '/tasks', admin, { title: 'x', deadline: '2030-01-01T18:00', assignedToId: emp1.id }), 400);
    check('deadline in the past → 400', await call('POST', '/tasks', admin, { title: 'x', deadline: inDays(-1), assignedToId: emp1.id }), 400);
    check('invalid deadline → 400', await call('POST', '/tasks', admin, { title: 'x', deadline: 'tomorrowZ', assignedToId: emp1.id }), 400);
    check('missing deadline → 400', await call('POST', '/tasks', admin, { title: 'x', assignedToId: emp1.id }), 400);
    check('missing title → 400', await call('POST', '/tasks', admin, { deadline: inDays(1), assignedToId: emp1.id }), 400);
    check('bad priority → 400', await call('POST', '/tasks', admin, { title: 'x', priority: 'urgent', deadline: inDays(1), assignedToId: emp1.id }), 400);
    check('missing assignedToId → 400', await call('POST', '/tasks', admin, { title: 'x', deadline: inDays(1) }), 400);

    // --- Visibility
    r = await call('GET', '/tasks', e1);
    check('emp1 sees only own task (1)', r, 200, r.body.tasks?.length === 1 && r.body.tasks[0].id === T1.id);
    r = await call('GET', '/tasks', mA);
    check('manager A sees team + own + created (3)', r, 200, r.body.tasks?.length === 3);
    r = await call('GET', '/tasks', mB);
    check('manager B sees only B team (1)', r, 200, r.body.tasks?.length === 1 && r.body.tasks[0].id === T4.id);
    check('emp1 cannot see emp2 task → 404', await call('GET', `/tasks/${T2.id}`, e1), 404);
    check('manager B cannot see team A task → 404', await call('GET', `/tasks/${T1.id}`, mB), 404);
    check('manager A sees admin-assigned team task', await call('GET', `/tasks/${T1.id}`, mA), 200);

    // --- Status flow (assignee)
    check('emp1 pending → completed (skip) → 400', await call('PATCH', `/tasks/${T1.id}/status`, e1, { status: 'completed' }), 400);
    r = await call('PATCH', `/tasks/${T1.id}/status`, e1, { status: 'in_progress' });
    check('emp1 pending → in_progress, startedAt set', r, 200, !!r.body.task?.startedAt && !r.body.task.completedAt);
    check('emp1 in_progress → pending (back) → 400', await call('PATCH', `/tasks/${T1.id}/status`, e1, { status: 'pending' }), 400);
    check('same status → 400', await call('PATCH', `/tasks/${T1.id}/status`, e1, { status: 'in_progress' }), 400);
    check('invalid status → 400', await call('PATCH', `/tasks/${T1.id}/status`, e1, { status: 'done' }), 400);
    r = await call('PATCH', `/tasks/${T1.id}/status`, e1, { status: 'completed' });
    check('emp1 in_progress → completed, completedAt set', r, 200, !!r.body.task?.completedAt);
    check('emp1 reopens completed → 400', await call('PATCH', `/tasks/${T1.id}/status`, e1, { status: 'in_progress' }), 400);
    check('manager A changes admin-assigned task status → 403', await call('PATCH', `/tasks/${T1.id}/status`, mA, { status: 'pending' }), 403);
    check('emp2 changes emp1 task → 404', await call('PATCH', `/tasks/${T1.id}/status`, e2, { status: 'pending' }), 404);
    r = await call('PATCH', `/tasks/${T1.id}/status`, admin, { status: 'pending' });
    check('admin reopens → pending, timestamps cleared', r, 200, r.body.task?.startedAt === null && r.body.task.completedAt === null);
    r = await call('PATCH', `/tasks/${T2.id}/status`, mA, { status: 'completed' });
    check('assigner (manager A) sets any status', r, 200, !!r.body.task?.startedAt && !!r.body.task.completedAt);

    // --- Edit
    await prisma.task.update({ where: { id: T2.id }, data: { overdueNotified: true } });
    r = await call('PATCH', `/tasks/${T2.id}`, mA, { title: 'Fix login bug (urgent)', priority: 'high', deadline: inDays(5) });
    const t2db = await prisma.task.findUnique({ where: { id: T2.id } });
    check('manager edits own task; new deadline resets overdueNotified', r, 200, r.body.task?.title === 'Fix login bug (urgent)' && t2db.overdueNotified === false);
    check('manager A edits admin task → 403', await call('PATCH', `/tasks/${T1.id}`, mA, { title: 'x' }), 403);
    check('employee edits task → 403', await call('PATCH', `/tasks/${T1.id}`, e1, { title: 'x' }), 403);
    check('status via edit route → 400', await call('PATCH', `/tasks/${T2.id}`, mA, { status: 'pending' }), 400);
    check('unknown field → 400', await call('PATCH', `/tasks/${T2.id}`, mA, { assignedById: 1 }), 400);
    check('reassign to other team → 403', await call('PATCH', `/tasks/${T2.id}`, mA, { assignedToId: emp3.id }), 403);
    r = await call('PATCH', `/tasks/${T2.id}`, mA, { assignedToId: emp1.id });
    check('reassign within team', r, 200, r.body.task?.assignedTo.id === emp1.id);

    // --- Overdue
    const late = await prisma.task.create({ data: { title: 'Late one', deadline: new Date(Date.now() - 3600000), assignedToId: emp1.id, assignedById: mgrA.id } });
    r = await call('GET', '/tasks?overdue=true', e1);
    check('overdue filter returns late task with isOverdue=true', r, 200, r.body.tasks?.length === 1 && r.body.tasks[0].id === late.id && r.body.tasks[0].isOverdue === true);
    await prisma.task.update({ where: { id: late.id }, data: { status: 'completed', completedAt: new Date() } });
    r = await call('GET', `/tasks/${late.id}`, e1);
    check('completed late task → isOverdue=false', r, 200, r.body.task?.isOverdue === false);

    // --- Filters
    r = await call('GET', `/tasks?status=pending&assignedToId=${emp1.id}`, admin);
    check('filter status + assignedToId', r, 200, r.body.tasks?.every((t) => t.status === 'pending' && t.assignedToId === emp1.id) && r.body.tasks.length === 1);
    r = await call('GET', '/tasks?search=login', mA);
    check('search by title', r, 200, r.body.tasks?.length === 1);
    check('bad status filter → 400', await call('GET', '/tasks?status=done', admin), 400);

    // --- Inactive assignee
    await call('PATCH', `/users/${emp2.id}`, admin, { isActive: false });
    check('assign to deactivated user → 400', await call('POST', '/tasks', mA, { title: 'x', deadline: inDays(1), assignedToId: emp2.id }), 400);

    // --- Delete
    check('manager A deletes admin task → 403', await call('DELETE', `/tasks/${T1.id}`, mA), 403);
    check('employee deletes → 403', await call('DELETE', `/tasks/${T1.id}`, e1), 403);
    check('manager A deletes own task', await call('DELETE', `/tasks/${T2.id}`, mA), 200);
    check('deleted task → 404', await call('GET', `/tasks/${T2.id}`, admin), 404);
    check('admin deletes any task', await call('DELETE', `/tasks/${T3.id}`, admin), 200);
    check('employee without token → 401', await call('GET', '/tasks'), 401);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users and their tasks.`);
    await prisma.$disconnect();
  }
})();
