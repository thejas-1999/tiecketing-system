// "Who can see what" — one place for the rules, used by tasks, dashboard and reports.
const prisma = require('./prisma');
const httpError = require('./httpError');
const { teamIds } = require('./hierarchy');

// Tasks: admin → all · manager → tasks they created, tasks given to them, all tasks of everyone
// below them (every level) · employee → only their own
async function taskVisibleWhere(user) {
  if (user.role === 'admin') return {};
  if (user.role === 'manager') {
    return {
      OR: [
        { assignedById: user.id },
        { assignedToId: user.id },
        { assignedToId: { in: await teamIds(user) } },
        { handovers: { some: { fromId: user.id } } }, // tasks they passed on, even if that person later changes team
      ],
    };
  }
  return { assignedToId: user.id };
}

// People (reports): admin → everyone · manager → self + everyone below · employee → self
async function userVisibleWhere(user) {
  if (user.role === 'admin') return {};
  if (user.role === 'manager') return { id: { in: [user.id, ...(await teamIds(user))] } };
  return { id: user.id };
}

// The people a report is about: everyone visible, or just ?userId= (404 if not visible)
async function findVisibleUsers(req, { excludeAdmin = false } = {}) {
  const filters = [await userVisibleWhere(req.user)];
  if (excludeAdmin) filters.push({ role: { not: 'admin' } });
  filters.push({ isApproved: true }); // not people still waiting for approval
  if (req.query.userId) {
    const id = Number(req.query.userId);
    if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'Invalid userId');
    filters.push({ id });
  }
  const users = await prisma.user.findMany({
    where: { AND: filters },
    select: { id: true, name: true, role: true, position: true, isActive: true, reportsToId: true },
    orderBy: { name: 'asc' },
  });
  if (req.query.userId && users.length === 0) throw httpError(404, 'User not found');
  return users;
}

module.exports = { taskVisibleWhere, userVisibleWhere, findVisibleUsers };
