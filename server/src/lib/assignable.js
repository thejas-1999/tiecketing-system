// Who can receive a task from whom — shared by tasks (create / edit) and users (reassign).
const prisma = require('./prisma');
const httpError = require('./httpError');
const { teamIds } = require('./hierarchy');

// Admin → any active manager or employee. Manager → anyone active below them, at any level.
// Checks everyone in one go; one person who isn't allowed → nobody gets the task.
async function assertAllAssignable(byUser, userIds) {
  const users = await prisma.user.findMany({ where: { id: { in: userIds }, isActive: true } });
  if (users.length !== userIds.length) throw httpError(400, 'The new assignee must be an active user');

  if (byUser.role === 'admin') {
    if (users.some((u) => u.role === 'admin')) throw httpError(400, "Tasks can't be assigned to the admin");
  } else {
    const team = await teamIds(byUser);
    if (!userIds.every((id) => team.includes(id))) {
      throw httpError(403, 'Managers can only assign tasks to their own team members');
    }
  }
  return users;
}

const assertAssignable = async (byUser, userId) => (await assertAllAssignable(byUser, [userId]))[0];

// The list of people `byUser` may hand tasks to (for dropdowns), optionally leaving one out
async function assignableWhere(byUser, exceptId) {
  const where = { isActive: true, role: { in: ['manager', 'employee'] }, id: { not: exceptId ?? 0 } };
  if (byUser.role !== 'admin') where.id.in = await teamIds(byUser);
  return where;
}

module.exports = { assertAssignable, assertAllAssignable, assignableWhere };
