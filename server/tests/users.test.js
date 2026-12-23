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
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).body.token;

(async () => {
  try {
    const admin = await login('admin@company.local', 'ChangeMe@123');
    const P = 'Pass@1234';

    // --- Admin creates users
    let r = await call('POST', '/users', admin, { name: 'Test Manager A', email: 'MgrA@Test.local', password: P, role: 'manager', position: 'Team Lead' });
    check('admin creates manager A (email lowercased)', r, 201, r.body.user?.email === 'mgra@test.local' && !('passwordHash' in r.body.user));
    const mgrA = r.body.user;
    r = await call('POST', '/users', admin, { name: 'Test Manager B', email: 'mgrb@test.local', password: P, role: 'manager' });
    const mgrB = r.body.user;
    r = await call('POST', '/users', admin, { name: 'Test Emp 1', email: 'emp1@test.local', password: P, reportsToId: mgrA.id, position: 'Developer' });
    check('admin creates employee in team A', r, 201, r.body.user?.reportsTo?.name === 'Test Manager A');
    const emp1 = r.body.user;

    check('duplicate email → 409', await call('POST', '/users', admin, { name: 'X', email: 'emp1@test.local', password: P }), 409);
    check('create admin → 400', await call('POST', '/users', admin, { name: 'X', email: 'x1@test.local', password: P, role: 'admin' }), 400);
    check('short password → 400', await call('POST', '/users', admin, { name: 'X', email: 'x2@test.local', password: 'abc' }), 400);
    check('bad email → 400', await call('POST', '/users', admin, { name: 'X', email: 'not-an-email', password: P }), 400);
    check('missing name → 400', await call('POST', '/users', admin, { email: 'x3@test.local', password: P }), 400);
    check('reportsTo an employee → 400', await call('POST', '/users', admin, { name: 'X', email: 'x4@test.local', password: P, reportsToId: emp1.id }), 400);

    // --- Manager A
    const mA = await login('mgra@test.local', P);
    r = await call('POST', '/users', mA, { name: 'Test Emp 2', email: 'emp2@test.local', password: P, reportsToId: mgrB.id });
    check('manager adds employee → forced into own team', r, 201, r.body.user?.reportsToId === mgrA.id);
    const emp2 = r.body.user;
    check('…waiting for the admin, then approved', await call('POST', `/users/${emp2.id}/approve`, admin), 200);
    check('manager tries to add a manager → 403', await call('POST', '/users', mA, { name: 'X', email: 'x5@test.local', password: P, role: 'manager' }), 403);
    r = await call('GET', '/users', mA);
    check('manager list = own team only (2)', r, 200, r.body.users?.length === 2 && r.body.users.every((u) => u.reportsToId === mgrA.id));
    check('manager cannot see admin → 404', await call('GET', '/users/1', mA), 404);
    check('manager cannot see manager B → 404', await call('GET', `/users/${mgrB.id}`, mA), 404);
    check('manager edits team member position', await call('PATCH', `/users/${emp1.id}`, mA, { position: 'Senior Developer' }), 200);
    check('manager tries to change role → 400', await call('PATCH', `/users/${emp1.id}`, mA, { role: 'manager' }), 400);
    check('manager resets team member password', await call('POST', `/users/${emp2.id}/reset-password`, mA, { newPassword: 'NewPass@99' }), 200);
    check('employee logs in with reset password', { status: (await login('emp2@test.local', 'NewPass@99')) ? 200 : 401, body: {} }, 200);

    // --- Employee
    const e1 = await login('emp1@test.local', P);
    check('employee GET /users → 403', await call('GET', '/users', e1), 403);

    // --- Admin list + filters
    r = await call('GET', '/users?search=test.local&role=employee', admin);
    check('admin filter role=employee + search (2)', r, 200, r.body.users?.length === 2);
    r = await call('GET', `/users?managerId=${mgrA.id}`, admin);
    check('admin filter managerId', r, 200, r.body.users?.length === 2);
    check('invalid id → 400', await call('GET', '/users/abc', admin), 400);
    check('unknown id → 404', await call('GET', '/users/999999', admin), 404);

    // --- Team rules
    check('deactivate manager A with team → 400', await call('PATCH', `/users/${mgrA.id}`, admin, { isActive: false }), 400);
    check('demote manager A with team → 400', await call('PATCH', `/users/${mgrA.id}`, admin, { role: 'employee' }), 400);
    r = await call('PATCH', `/users/${emp1.id}`, admin, { reportsToId: mgrB.id });
    check('admin moves emp1 to team B', r, 200, r.body.user?.reportsTo?.name === 'Test Manager B');
    check('admin cannot change own role → 400', await call('PATCH', '/users/1', admin, { role: 'manager' }), 400);
    check('admin cannot deactivate self → 400', await call('PATCH', '/users/1', admin, { isActive: false }), 400);
    check('unknown field → 400', await call('PATCH', `/users/${emp1.id}`, admin, { passwordHash: 'x' }), 400);
    check('isActive must be boolean → 400', await call('PATCH', `/users/${emp1.id}`, admin, { isActive: 'no' }), 400);

    // --- Deactivation ends sessions
    check('emp1 token works before deactivation', await call('GET', '/auth/me', e1), 200);
    check('admin deactivates emp1', await call('PATCH', `/users/${emp1.id}`, admin, { isActive: false }), 200);
    check('emp1 old token → 401', await call('GET', '/auth/me', e1), 401);
    check('emp1 login → 403 deactivated', await call('POST', '/auth/login', null, { email: 'emp1@test.local', password: P }), 403);
    const open = await prisma.session.count({ where: { userId: emp1.id, logoutAt: null } });
    check('emp1 has no open sessions in DB', { status: open === 0 ? 200 : 500, body: { open } }, 200);
    check('reactivate emp1', await call('PATCH', `/users/${emp1.id}`, admin, { isActive: true }), 200);

    // --- Promote employee → manager keeps their boss
    r = await call('PATCH', `/users/${emp2.id}`, admin, { role: 'manager' });
    check('promote emp2 to manager → keeps their boss', r, 200, r.body.user?.role === 'manager' && r.body.user.reportsToId === mgrA.id);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    // Clean up all test users (their sessions are deleted by cascade)
    await prisma.notification.deleteMany({ where: { type: 'user_approval', message: { contains: 'Test Manager A asked to add' } } }); // the copy the real admin got
    const del = await prisma.user.deleteMany({ where: { email: { endsWith: '@test.local' } } });
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users.`);
    await prisma.$disconnect();
  }
})();
