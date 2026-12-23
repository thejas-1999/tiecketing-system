// "Who can see what" — one place for the rules, used by tasks, dashboard and reports.
const prisma = require('./prisma');
const httpError = require('./httpError');

// Tasks: admin → all · manager → tasks they created, tasks given to them, all of their team's
// tasks · employee → only their own
function taskVisibleWhere(user) {
  if (user.role === 'admin') return {};
  if (user.role === 'manager') {
    return {
      OR: [
        { assignedById: user.id },
        { assignedToId: user.id },
        { assignedTo: { reportsToId: user.id } },
        { delegatedById: user.id }, // tasks they passed on, even if that person later changes team
      ],
    };
  }
  return { assignedToId: user.id };
}

// People (reports): admin → everyone · manager → self + team · employee → self
function userVisibleWhere(user) {
  if (user.role === 'admin') return {};
  if (user.role === 'manager') return { OR: [{ id: user.id }, { reportsToId: user.id }] };
  return { id: user.id };
}

// The people a report is about: everyone visible, or just ?userId= (404 if not visible)
async function findVisibleUsers(req, { excludeAdmin = false } = {}) {
  const filters = [userVisibleWhere(req.user)];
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
