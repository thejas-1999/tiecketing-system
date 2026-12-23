const httpError = require('../lib/httpError');
const { teamIds } = require('../lib/hierarchy');
const { computeAvailability, MAX_LOOKBACK_DAYS } = require('../lib/availability');

// ---------- GET /api/users/availability ----------
// Who has no unfinished work, since when, and how long they were logged in meanwhile.
//   Admin   → active managers + employees   (?role=manager|employee, ?managerId=5 for one team)
//   Manager → everyone active below them (?role= works too)
//   ?free=true → only the people without unfinished tasks
exports.availability = async (req, res) => {
  const isAdmin = req.user.role === 'admin';
  const { role, jobRoleId, managerId } = req.query;
  if (role && !['manager', 'employee'].includes(role)) throw httpError(400, 'Invalid role filter');
  const where = { isActive: true, role: role || { in: ['manager', 'employee'] } };
  if (jobRoleId) {
    where.jobRoleId = Number(jobRoleId);
    if (!Number.isInteger(where.jobRoleId) || where.jobRoleId <= 0) throw httpError(400, 'Invalid jobRoleId');
  }

  if (isAdmin) {
    if (managerId) {
      const id = Number(managerId);
      if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'Invalid managerId');
      where.reportsToId = id;
    }
  } else {
    where.id = { in: await teamIds(req.user) };
  }

  // idleAlertedAt is internal bookkeeping for the alert job — not sent to the browser
  let result = (await computeAvailability(where)).map(({ idleAlertedAt, ...p }) => p);

  const summary = { total: result.length, free: result.filter((p) => p.free).length };
  summary.busy = summary.total - summary.free;

  if (req.query.free === 'true') result = result.filter((p) => p.free);
  // Free people first, longest free at the top; then busy people with the most work first
  result.sort((a, b) => (a.free !== b.free ? (a.free ? -1 : 1)
    : a.free ? a.freeSince - b.freeSince : b.openTasks - a.openTasks));

  res.json({ people: result, summary, lookbackDays: MAX_LOOKBACK_DAYS });
};
