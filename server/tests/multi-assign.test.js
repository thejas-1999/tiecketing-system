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
    const [mA, e1] = await Promise.all(
      ['mgra', 'emp1'].map((n) => login(`${n}@test.local`, P)));

    // --- Create for several people
    const make = (token, ids, title = 'Read the policy') => call('POST', '/tasks', token, { title, deadline: inDays(2), assignedToIds: ids });
    const e3 = await login('emp3@test.local', P);
    let r = await make(admin, [emp1.id, emp2.id, emp3.id]);
    check('admin gives one task to 3 people → 3 copies', r, 201, r.body.tasks?.length === 3 && r.body.task.id === r.body.tasks[0].id && r.body.tasks.every((t) => t.others.length === 2 && t.groupId === r.body.task.groupId));
    const byPerson = Object.fromEntries((r.body.tasks || []).map((t) => [t.assignedToId, t]));
    const [c1, c2, c3] = [emp1, emp2, emp3].map((e) => byPerson[e.id]);
    const notes = await prisma.notification.findMany({ where: { taskId: { in: [c1.id, c2.id, c3.id] } }, include: { task: true } });
    check('each person is told once, about their own copy', fake(notes.length === 3 && notes.every((n) => n.recipientId === n.task.assignedToId && n.message.includes('you and 2 others'))), 200);
    r = await make(mA, [emp1.id], 'Just one');
    check('one person → an ordinary task', r, 201, r.body.tasks?.length === 1 && r.body.task.groupId === null && r.body.task.others.length === 0);
    r = await make(mA, [emp1.id, emp1.id], 'Twice');
    check('the same person twice → one copy', r, 201, r.body.tasks?.length === 1);
    const before = await prisma.task.count();
    check('one person outside the team → 403', await make(mA, [emp1.id, emp3.id]), 403);
    check('admin among them → 400', await make(admin, [emp1.id, 1]), 400);
    check('unknown person among them → 400', await make(admin, [emp1.id, 99999999]), 400);
    check('empty list → 400', await make(admin, []), 400);
    check('not a list → 400', await make(admin, 'x'), 400);
    check('more than 50 → 400', await make(admin, Array.from({ length: 51 }, (_, n) => n + 1)), 400);
    check('employee → 403', await make(e1, [emp2.id]), 403);
    check('nothing was created by the refused ones', fake((await prisma.task.count()) === before), 200);

    // --- Who sees what
    r = await call('GET', `/tasks/${c1.id}`, e1);
    check('employee sees the names, not status or id of the others', r, 200, r.body.task?.others.map((o) => o.name).sort().join() === 'T Emp 2,T Emp 3' && r.body.task.others.every((o) => o.status === null && o.taskId === null));
    check("employee can't open another copy → 404", await call('GET', `/tasks/${c2.id}`, e1), 404);
    r = await call('GET', `/tasks/${c1.id}`, mA);
    check('manager sees the status of their own team only', r, 200, r.body.task?.others.find((o) => o.name === 'T Emp 2')?.status === 'pending' && r.body.task.others.find((o) => o.name === 'T Emp 3')?.status === null);

    // --- Own status
    await call('PATCH', `/tasks/${c1.id}/status`, e1, { status: 'in_progress' });
    await call('PATCH', `/tasks/${c1.id}/status`, e1, { status: 'completed' });
    r = await call('GET', '/tasks?search=policy', admin);
    const mine = (r.body.tasks || []).filter((t) => t.groupId === c1.groupId);
    check('one person finishing does not finish the others', r, 200, mine.length === 3 && mine.filter((t) => t.status === 'completed').length === 1);

    // --- Edit
    const later = inDays(6);
    r = await call('PATCH', `/tasks/${c2.id}`, admin, { deadline: later, applyToAll: true });
    const [d1, d2, d3] = await Promise.all([c1, c2, c3].map((c) => prisma.task.findUnique({ where: { id: c.id } })));
    check('new deadline for everyone, except who already finished', r, 200, d2.deadline.toISOString() === later && d3.deadline.toISOString() === later && d1.deadline.toISOString() === c1.deadline);
    const told = await prisma.notification.findMany({ where: { taskId: { in: [c1.id, c2.id, c3.id] }, type: 'task_updated' } });
    check('only the two changed copies are announced', fake(told.length === 2 && told.every((n) => n.recipientId !== emp1.id)), 200);
    r = await call('PATCH', `/tasks/${c2.id}`, admin, { title: 'Only mine' });
    check('without applyToAll only that copy changes', r, 200, (await prisma.task.findUnique({ where: { id: c3.id } })).title === 'Read the policy');
    check('applyToAll + a new person → 400', await call('PATCH', `/tasks/${c2.id}`, admin, { assignedToId: mgrA.id, applyToAll: true }), 400);
    check('applyToAll alone → 400', await call('PATCH', `/tasks/${c2.id}`, admin, { applyToAll: true }), 400);
    check('applyToAll not true/false → 400', await call('PATCH', `/tasks/${c2.id}`, admin, { title: 'x', applyToAll: 'yes' }), 400);
    check('move a copy to someone who already has it → 400', await call('PATCH', `/tasks/${c2.id}`, admin, { assignedToId: emp3.id }), 400);
    check("manager can't change the admin's shared task → 403", await call('PATCH', `/tasks/${c2.id}`, mA, { title: 'x', applyToAll: true }), 403);

    // --- Pass on
    r = await make(admin, [mgrA.id, emp1.id], 'Passing');
    const forMgr = r.body.tasks.find((t) => t.assignedToId === mgrA.id);
    check('manager passes theirs to someone who already has it → 400', await call('POST', `/tasks/${forMgr.id}/delegate`, mA, { assignedToId: emp1.id }), 400);
    r = await call('POST', `/tasks/${forMgr.id}/delegate`, mA, { assignedToId: emp2.id });
    check('…to someone else works', r, 200, r.body.task?.others.length === 1);
    check('…and can be taken back', await call('POST', `/tasks/${forMgr.id}/delegate`, mA, { assignedToId: mgrA.id }), 200);

    // --- Delete
    check("manager can't delete the admin's for everyone → 403", await call('DELETE', `/tasks/${c2.id}?all=true`, mA), 403);
    check('delete one copy', await call('DELETE', `/tasks/${c3.id}`, admin), 200);
    r = await call('GET', `/tasks/${c2.id}`, admin);
    check('the others stay', r, 200, r.body.task?.others.length === 1);
    check('delete for everyone', await call('DELETE', `/tasks/${c2.id}?all=true`, admin), 200);
    check('all copies are gone', fake((await prisma.task.count({ where: { groupId: c1.groupId } })) === 0), 200);
    const gone = await prisma.notification.findMany({ where: { recipientId: { in: [emp1.id, emp2.id] }, type: 'task_unassigned', message: { contains: 'deleted the task' } } });
    check('only the person who had not finished is told', fake(gone.length === 1 && gone[0].recipientId === emp2.id), 200);
    check('a removed copy is gone for its person → 404', await call('GET', `/tasks/${c3.id}`, e3), 404);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users and their tasks.`);
    await prisma.$disconnect();
  }
})();
