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
const fact = (label, ok, info) => check(label, { status: ok ? 200 : 500, body: info }, 200);
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).body.token;
const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();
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
    const mA = await login('mgra@test.local', P);
    const newTask = async (token, title, assignedToId) =>
      (await call('POST', '/tasks', token, { title, deadline: inDays(3), assignedToId })).body.task;

    const t1 = await newTask(mA, 'Task one', emp1.id);
    const t2 = await newTask(admin, 'Task two (by admin)', emp1.id);
    const t3 = await newTask(mA, 'Task three', emp1.id);
    await call('PATCH', `/tasks/${t3.id}/status`, mA, { status: 'completed' }); // completed → never moved

    // --- Warning dialog data
    let r = await call('GET', `/users/${emp1.id}/deactivation-check`, mA);
    check('deactivation-check: 2 open tasks, warning, can deactivate', r, 200,
      r.body.canDeactivate === true && r.body.openTasks?.length === 2 && !!r.body.warning
      && !r.body.openTasks.some((t) => t.id === t3.id));
    check('manager reassign options = own team only, not the user themselves', r, 200,
      r.body.reassignOptions.length === 1 && r.body.reassignOptions[0].id === emp2.id);
    r = await call('GET', `/users/${emp1.id}/deactivation-check`, admin);
    check('admin options: managers + employees (same team first), never admin/self', r, 200,
      r.body.reassignOptions[0].id === emp2.id && r.body.reassignOptions.every((u) => u.role !== 'admin' && u.id !== emp1.id)
      && r.body.reassignOptions.some((u) => u.id === mgrB.id));
    r = await call('GET', `/users/${mgrA.id}/deactivation-check`, admin);
    check('manager with team → blocker listed, canDeactivate=false', r, 200, r.body.canDeactivate === false && r.body.blockers.length === 1);
    r = await call('GET', '/users/1/deactivation-check', admin);
    check('admin account → blockers', r, 200, r.body.canDeactivate === false);

    // --- Server-side warning
    r = await call('PATCH', `/users/${emp1.id}`, mA, { isActive: false });
    check('deactivate with open tasks, no choice → 409 OPEN_TASKS + task list', r, 409,
      r.body.code === 'OPEN_TASKS' && r.body.openTasks?.length === 2);
    const still = await prisma.user.findUnique({ where: { id: emp1.id } });
    fact('user still active after 409', still.isActive === true);
    check('both choices at once → 400', await call('PATCH', `/users/${emp1.id}`, mA, { isActive: false, keepTasks: true, reassignTasksTo: emp2.id }), 400);
    check('keepTasks without deactivating → 400', await call('PATCH', `/users/${emp1.id}`, mA, { position: 'x', keepTasks: true }), 400);
    check('manager reassigns to other team → 403', await call('PATCH', `/users/${emp1.id}`, mA, { isActive: false, reassignTasksTo: emp3.id }), 403);
    check('reassign to self → 400', await call('PATCH', `/users/${emp1.id}`, mA, { isActive: false, reassignTasksTo: emp1.id }), 400);
    fact('nothing changed after failed attempts', (await prisma.task.count({ where: { assignedToId: emp1.id, status: { not: 'completed' } } })) === 2);

    // --- Deactivate + reassign in one step
    const e1 = await login('emp1@test.local', P);
    r = await call('PATCH', `/users/${emp1.id}`, mA, { isActive: false, reassignTasksTo: emp2.id });
    check('deactivate + reassign → 200, 2 tasks moved to emp2', r, 200,
      r.body.user?.isActive === false && r.body.reassignedTasks === 2 && r.body.reassignedTo === 'T Emp 2');
    const moved = await prisma.task.findMany({ where: { id: { in: [t1.id, t2.id, t3.id] } }, orderBy: { id: 'asc' } });
    fact('open tasks now emp2, completed stays emp1, assigners unchanged',
      moved[0].assignedToId === emp2.id && moved[1].assignedToId === emp2.id && moved[2].assignedToId === emp1.id
      && moved[1].assignedById === 1 && moved[0].assignedById === mgrA.id, moved);
    const n = await prisma.notification.findMany({ where: { recipientId: emp2.id, taskId: { in: [t1.id, t2.id] } } });
    fact('emp2 got a "reassigned" notification per task', n.length === 2 && n.every((x) => x.message.includes('reassigned') && x.message.includes('from T Emp 1')), n.map((x) => x.message));
    check('emp1 logged out at once', await call('GET', '/auth/me', e1), 401);

    // --- Deactivate and keep tasks
    const t4 = await newTask(mA, 'Task four', emp2.id);
    r = await call('PATCH', `/users/${emp2.id}`, mA, { isActive: false, keepTasks: true });
    check('deactivate with keepTasks: true → 200, tasks stay', r, 200, r.body.user?.isActive === false);
    fact('tasks still with emp2', (await prisma.task.count({ where: { assignedToId: emp2.id, status: { not: 'completed' } } })) === 3);

    // --- Reassign later (standalone endpoint), incl. a deactivated user's leftovers
    const emp4 = await mk({ name: 'T Emp 4', email: 'emp4@test.local', reportsToId: mgrA.id });
    r = await call('POST', `/users/${emp2.id}/reassign-tasks`, mA, { toUserId: emp4.id, taskIds: [t4.id] });
    check('reassign selected task later (from deactivated user)', r, 200, r.body.reassignedTasks === 1);
    check('taskIds that are not theirs → 400', await call('POST', `/users/${emp2.id}/reassign-tasks`, mA, { toUserId: emp4.id, taskIds: [t3.id] }), 400);
    check('empty taskIds → 400', await call('POST', `/users/${emp2.id}/reassign-tasks`, mA, { toUserId: emp4.id, taskIds: [] }), 400);
    check('to a deactivated user → 400', await call('POST', `/users/${emp4.id}/reassign-tasks`, mA, { toUserId: emp1.id }), 400);
    check('missing toUserId → 400', await call('POST', `/users/${emp2.id}/reassign-tasks`, mA, {}), 400);
    r = await call('POST', `/users/${emp2.id}/reassign-tasks`, admin, { toUserId: emp3.id });
    check('admin moves all remaining tasks to another team', r, 200, r.body.reassignedTasks === 2);
    check('nothing left to move → 400', await call('POST', `/users/${emp2.id}/reassign-tasks`, admin, { toUserId: emp3.id }), 400);
    const e3 = await login('emp3@test.local', P);
    r = await call('GET', '/tasks', e3);
    check('new assignee sees the moved tasks', r, 200, r.body.tasks?.length === 2);
    check('manager B cannot reassign team A tasks → 404', await call('POST', `/users/${emp4.id}/reassign-tasks`, await login('mgrb@test.local', P), { toUserId: emp3.id }), 404);
    check('employee cannot use it → 403', await call('POST', `/users/${emp4.id}/reassign-tasks`, e3, { toUserId: emp3.id }), 403);

    // --- No open tasks → plain deactivation still works
    check('emp4 (holds a moved task) → 409 warning', await call('PATCH', `/users/${emp4.id}`, admin, { isActive: false }), 409);
    const emp5 = await mk({ name: 'T Emp 5', email: 'emp5@test.local', reportsToId: mgrA.id });
    check('user with no open tasks deactivates without extra choice', await call('PATCH', `/users/${emp5.id}`, admin, { isActive: false }), 200);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users.`);
    await prisma.$disconnect();
  }
})();
