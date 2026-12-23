// API test: npm run test:api (the server must be running: npm run dev)
// Managers under managers, any number of levels:  Admin → Ravi → Anu → Priya (Team Lead) → Emp
// Uses temporary users (…@test.local); the real admin account is never touched.
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const bcrypt = require(path.join(serverDir, 'node_modules/bcryptjs'));
const prisma = require(path.join(serverDir, 'src/lib/prisma'));

const BASE = 'http://localhost:5000/api';
const P = 'Hier@Test1';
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
const cleanup = async () => {
  const t = { endsWith: '@test.local' };
  await prisma.notification.deleteMany({ where: { message: { contains: 'THi ' } } }); // also the copies the real admin got
  await prisma.task.deleteMany({ where: { OR: [{ assignedTo: { email: t } }, { assignedBy: { email: t } }] } });
  await prisma.session.deleteMany({ where: { user: { email: t } } });
  await prisma.user.updateMany({ where: { email: t }, data: { reportsToId: null, createdById: null } });
  return prisma.user.deleteMany({ where: { email: t } });
};
const login = async (email) => (await call('POST', '/auth/login', null, { email, password: P })).body.token;
const notes = async (userId, taskId) => (await prisma.notification.findMany({ where: { recipientId: userId, taskId }, orderBy: { id: 'asc' } })).map((n) => n.message);
const due = () => new Date(Date.now() + 2 * 86400000).toISOString();
const ids = (list) => list.map((x) => x.id).sort((a, b) => a - b).join();

(async () => {
  try {
    await cleanup();
    const hash = await bcrypt.hash(P, 10);
    const admin = await prisma.user.create({ data: { name: 'THi Admin', email: 'hi.admin@test.local', role: 'admin', passwordHash: hash } });
    const a = await login(admin.email);
    const add = async (name, role, reportsToId = null, extra = {}) =>
      (await call('POST', '/users', a, { name: `THi ${name}`, email: `hi.${name.toLowerCase()}@test.local`, password: P, role, reportsToId, ...extra })).body.user;

    // ===== Building the tree
    const ravi = await add('Ravi', 'manager');
    let r = await call('POST', '/users', a, { name: 'THi Anu', email: 'hi.anu@test.local', password: P, role: 'manager', reportsToId: ravi.id });
    const anu = r.body.user;
    check('admin adds a manager under a manager', r, 201, anu?.reportsTo?.id === ravi.id && anu.canManagePeople === true);
    r = await call('POST', '/users', a, { name: 'THi Priya', email: 'hi.priya@test.local', password: P, role: 'manager', position: 'Team Lead', reportsToId: anu.id, canManagePeople: false });
    const priya = r.body.user;
    check('admin adds a Team Lead who can\'t manage people', r, 201, priya?.canManagePeople === false);
    const emp = await add('Emp', 'employee', priya.id);
    const emp3 = await add('Emp3', 'employee', anu.id);
    const john = await add('John', 'manager', ravi.id);
    const emp4 = await add('Emp4', 'employee', john.id);
    const meera = await add('Meera', 'manager');
    const [rT, anT, pT, eT, jT, mT] = [await login(ravi.email), await login(anu.email), await login(priya.email), await login(emp.email), await login(john.email), await login(meera.email)];

    check('loop: Ravi can\'t report to Priya (below him) → 400', await call('PATCH', `/users/${ravi.id}`, a, { reportsToId: priya.id }), 400);
    check('loop: nobody reports to themselves → 400', await call('PATCH', `/users/${ravi.id}`, a, { reportsToId: ravi.id }), 400);
    check("canManagePeople isn't for employees → 400", await call('PATCH', `/users/${emp.id}`, a, { canManagePeople: false }), 400);
    check('canManagePeople must be true/false → 400', await call('PATCH', `/users/${priya.id}`, a, { canManagePeople: 'yes' }), 400);
    check("a manager can't change the tree → 400", await call('PATCH', `/users/${anu.id}`, rT, { reportsToId: null }), 400);
    check("a manager can't change the switch → 400", await call('PATCH', `/users/${priya.id}`, anT, { canManagePeople: true }), 400);

    // ===== Who sees whom
    r = await call('GET', '/users', rT);
    check('Ravi sees everyone below him, every level', r, 200, ids(r.body.users) === ids([anu, priya, emp, emp3, john, emp4]));
    r = await call('GET', '/users', anT);
    check('Anu sees only her branch', r, 200, ids(r.body.users) === ids([priya, emp, emp3]));
    r = await call('GET', '/users', pT);
    check('Priya sees her employee', r, 200, ids(r.body.users) === ids([emp]));
    check("Anu can't see her boss → 404", await call('GET', `/users/${ravi.id}`, anT), 404);
    check("Anu can't see John's branch → 404", await call('GET', `/users/${emp4.id}`, anT), 404);
    r = await call('GET', '/users/availability', rT);
    check('"No tasks" covers every level', r, 200, ids(r.body.people) === ids([anu, priya, emp, emp3, john, emp4]));
    r = await call('GET', '/dashboard', rT);
    check('dashboard team size and workload cover every level', r, 200, r.body.people?.teamSize === 6 && r.body.workload.length === 6);
    r = await call('GET', '/reports/tasks', anT);
    check('reports: Anu + her branch', r, 200, ids((r.body.users || r.body.people).map((x) => x.user)) === ids([anu, priya, emp, emp3]));

    // ===== "Can manage people" switch
    const body = { name: 'THi New', email: 'hi.new@test.local', password: P };
    check("Team Lead can't add people → 403", await call('POST', '/users', pT, body), 403);
    check("Team Lead can't edit people → 403", await call('PATCH', `/users/${emp.id}`, pT, { position: 'X' }), 403);
    check("Team Lead can't deactivate → 403", await call('PATCH', `/users/${emp.id}`, pT, { isActive: false }), 403);
    check("Team Lead can't reset passwords → 403", await call('POST', `/users/${emp.id}/reset-password`, pT, { newPassword: 'Another@123' }), 403);
    r = await call('POST', '/tasks', pT, { title: 'THi lead task', deadline: due(), assignedToId: emp.id });
    check('Team Lead can give tasks', r, 201);
    const leadTask = r.body.task;
    check('Anu (switch on) can edit someone two levels down', await call('PATCH', `/users/${emp.id}`, anT, { position: 'Developer' }), 200);
    check("…but not another branch → 404", await call('PATCH', `/users/${emp4.id}`, anT, { position: 'X' }), 404);
    r = await call('PATCH', `/users/${priya.id}`, a, { canManagePeople: true });
    check('admin turns the switch on', r, 200, r.body.user?.canManagePeople === true);
    check('…and it works at once, without a new login', await call('PATCH', `/users/${emp.id}`, pT, { position: 'Senior Developer' }), 200);
    await call('PATCH', `/users/${priya.id}`, a, { canManagePeople: false });

    // ===== Tasks across levels
    r = await call('GET', `/tasks/${leadTask.id}`, rT);
    check("Ravi sees a task three levels down", r, 200);
    check("John's branch doesn't → 404", await call('GET', `/tasks/${leadTask.id}`, jT), 404);
    check("Ravi can't edit it (he didn't give it) → 403", await call('PATCH', `/tasks/${leadTask.id}`, rT, { title: 'x' }), 403);
    check('Ravi gives a task to an employee two levels down', await call('POST', '/tasks', rT, { title: 'THi direct', deadline: due(), assignedToId: emp3.id }), 201);
    check("Anu can't give tasks to her boss → 403", await call('POST', '/tasks', anT, { title: 'x', deadline: due(), assignedToId: ravi.id }), 403);
    check("Anu can't give tasks to a manager beside her → 403", await call('POST', '/tasks', anT, { title: 'x', deadline: due(), assignedToId: john.id }), 403);

    // ===== Passing on, step by step: Admin → Ravi → Anu → Priya → Emp
    r = await call('POST', '/tasks', a, { title: 'THi Big job', deadline: due(), assignedToId: ravi.id });
    const T = r.body.task.id;
    const pass_ = (token, to) => call('POST', `/tasks/${T}/delegate`, token, { assignedToId: to.id });
    const chain = (res) => (res.body.task?.handovers || []).map((h) => h.from.name.replace('THi ', '')).join('>');
    await pass_(rT, anu);
    await pass_(anT, priya);
    r = await pass_(pT, emp);
    check('three managers pass it on; every step is kept', r, 200, chain(r) === 'Ravi>Anu>Priya' && r.body.task.assignedTo.id === emp.id && r.body.task.assignedBy.id === admin.id);
    check('Ravi hears that Priya passed it on', r, 200, (await notes(ravi.id, T)).some((m) => m.includes('THi Priya passed "THi Big job" to THi Emp')));

    r = await pass_(anT, emp3);
    check('Anu moves it to someone else: steps after hers are gone', r, 200, chain(r) === 'Ravi>Anu' && r.body.task.assignedTo.id === emp3.id);
    check('Priya is told it left her', r, 200, (await notes(priya.id, T)).some((m) => m.includes('you no longer look after it')));
    check('Priya can no longer pass it on → 404', await pass_(pT, emp), 404);
    r = await pass_(anT, anu);
    check('Anu takes it back: Ravi is again the last who passed it on', r, 200, chain(r) === 'Ravi' && r.body.task.delegatedBy?.id === ravi.id);
    await pass_(anT, priya);
    r = await pass_(rT, ravi);
    check('Ravi (top) takes it back from two levels down', r, 200, chain(r) === '' && r.body.task.delegatedBy === null && r.body.task.assignedTo.id === ravi.id);

    await pass_(rT, anu); await pass_(anT, priya); await pass_(pT, emp);
    await call('PATCH', `/tasks/${T}/status`, eT, { status: 'in_progress' });
    r = await call('PATCH', `/tasks/${T}/status`, eT, { status: 'completed' });
    const told = await Promise.all([admin, ravi, anu, priya].map(async (u) => (await notes(u.id, T)).filter((m) => m.includes('completed')).length));
    check('completed: admin and every manager in the chain are told once', r, 200, told.join() === '1,1,1,1');

    // ===== Moving open tasks keeps the chain right
    r = await call('POST', '/tasks', a, { title: 'THi Second job', deadline: due(), assignedToId: ravi.id });
    const T2 = r.body.task.id;
    await call('POST', `/tasks/${T2}/delegate`, rT, { assignedToId: anu.id });
    await call('POST', `/tasks/${T2}/delegate`, anT, { assignedToId: emp3.id });
    await call('POST', `/users/${emp3.id}/reassign-tasks`, a, { toUserId: anu.id, taskIds: [T2] });
    r = await call('GET', `/tasks/${T2}`, a);
    check('moved back to a manager in the chain → their step ends', r, 200, chain(r) === 'Ravi' && r.body.task.delegatedBy?.id === ravi.id && r.body.task.assignedTo.id === anu.id);
    r = await call('PATCH', `/tasks/${T2}`, a, { assignedToId: emp4.id });
    check('the assigner picks a new person → the whole chain ends', r, 200, chain(r) === '' && r.body.task.delegatedBy === null);

    // ===== Changing the tree
    check('a manager with a team can\'t be deactivated → 400', await call('PATCH', `/users/${anu.id}`, a, { isActive: false, keepTasks: true }), 400);
    r = await call('PATCH', `/users/${anu.id}`, a, { reportsToId: meera.id });
    check('admin moves Anu under Meera', r, 200, r.body.user?.reportsTo?.id === meera.id);
    r = await call('GET', '/users', mT);
    check('…her whole branch moves along', r, 200, ids(r.body.users) === ids([anu, priya, emp, emp3]));
    r = await call('GET', '/users', rT);
    check('…and leaves Ravi', r, 200, ids(r.body.users) === ids([john, emp4]));
    r = await call('PATCH', `/users/${emp4.id}`, a, { role: 'manager' });
    check('an employee promoted to manager keeps their boss', r, 200, r.body.user?.role === 'manager' && r.body.user.reportsTo?.id === john.id && r.body.user.canManagePeople === true);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users.`);
    await prisma.$disconnect();
  }
})();
