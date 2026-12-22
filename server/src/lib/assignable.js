// Who can receive a task from whom — shared by tasks (create / edit) and users (reassign).
const prisma = require('./prisma');
const httpError = require('./httpError');

// Admin → any active manager or employee. Manager → active employees of their own team.
async function assertAssignable(byUser, userId) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw httpError(400, 'The new assignee must be an active user');

  if (byUser.role === 'admin') {
    if (user.role === 'admin') throw httpError(400, "Tasks can't be assigned to the admin");
  } else if (user.role !== 'employee' || user.reportsToId !== byUser.id) {
    throw httpError(403, 'Managers can only assign tasks to their own team members');
  }
  return user;
}

// The list of people `byUser` may hand tasks to (for dropdowns), optionally leaving one out
function assignableWhere(byUser, exceptId) {
  const where = { isActive: true, id: { not: exceptId ?? 0 } };
  if (byUser.role === 'admin') where.role = { in: ['manager', 'employee'] };
  else Object.assign(where, { role: 'employee', reportsToId: byUser.id });
  return where;
}

module.exports = { assertAssignable, assignableWhere };
