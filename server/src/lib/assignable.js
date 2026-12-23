// Who can receive a task from whom — shared by tasks (create / edit) and users (reassign).
const prisma = require('./prisma');
const httpError = require('./httpError');
const { teamIds } = require('./hierarchy');

// Admin → any active manager or employee. Manager → anyone active below them, at any level.
async function assertAssignable(byUser, userId) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive) throw httpError(400, 'The new assignee must be an active user');

  if (byUser.role === 'admin') {
    if (user.role === 'admin') throw httpError(400, "Tasks can't be assigned to the admin");
  } else if (!(await teamIds(byUser)).includes(user.id)) {
    throw httpError(403, 'Managers can only assign tasks to their own team members');
  }
  return user;
}

// The list of people `byUser` may hand tasks to (for dropdowns), optionally leaving one out
async function assignableWhere(byUser, exceptId) {
  const where = { isActive: true, role: { in: ['manager', 'employee'] }, id: { not: exceptId ?? 0 } };
  if (byUser.role !== 'admin') where.id.in = await teamIds(byUser);
  return where;
}

module.exports = { assertAssignable, assignableWhere };
