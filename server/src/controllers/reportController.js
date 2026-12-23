const prisma = require('../lib/prisma');
const httpError = require('../lib/httpError');
const ist = require('../lib/istTime');
const { taskVisibleWhere, findVisibleUsers } = require('../lib/visibility');
const { parseRange } = require('../lib/dateRange');
const { sendCsv, wantsCsv } = require('../lib/csv');

// Reports default to the current month (1st → today) and may cover up to a year
const rangeOptions = { defaultFrom: ist.startOfMonth, maxDays: 366 };

// How a task turned out
function resultOf(task, now) {
  if (task.status === 'completed') return task.completedAt <= task.deadline ? 'on_time' : 'late';
  return task.deadline < now ? 'overdue' : 'open';
}
const RESULT_LABEL = { on_time: 'On time', late: 'Late', overdue: 'Overdue', open: 'Open' };
const round1 = (n) => Math.round(n * 10) / 10;

// ---------- GET /api/reports/tasks ----------
// Performance per person in the range: assigned, completed, on time / late, on-time %,
// average completion time, open + overdue right now.  ?from= ?to= ?userId= ?format=csv
exports.taskSummary = async (req, res) => {
  const csv = wantsCsv(req);
  const range = parseRange(req.query, rangeOptions);
  const users = await findVisibleUsers(req, { excludeAdmin: true }); // the admin isn't given tasks
  const now = new Date();
  const inRange = { gte: range.start, lt: range.end };

  const tasks = await prisma.task.findMany({
    where: {
      assignedToId: { in: users.map((u) => u.id) },
      OR: [{ createdAt: inRange }, { completedAt: inRange }, { status: { not: 'completed' } }],
    },
    select: { assignedToId: true, status: true, deadline: true, createdAt: true, completedAt: true },
  });

  const stats = (list) => {
    const assigned = list.filter((t) => t.createdAt >= range.start && t.createdAt < range.end);
    const completed = list.filter((t) => t.completedAt && t.completedAt >= range.start && t.completedAt < range.end);
    const onTime = completed.filter((t) => t.completedAt <= t.deadline).length;
    const open = list.filter((t) => t.status !== 'completed');
    const totalHours = completed.reduce((sum, t) => sum + (t.completedAt - t.createdAt) / 3600000, 0);
    return {
      assigned: assigned.length,
      completed: completed.length,
      completedOnTime: onTime,
      completedLate: completed.length - onTime,
      onTimeRate: completed.length ? Math.round((onTime / completed.length) * 100) : null, // %
      avgCompletionHours: completed.length ? round1(totalHours / completed.length) : null,
      openNow: open.length,
      overdueNow: open.filter((t) => t.deadline < now).length,
    };
  };

  const rows = users
    .map(({ reportsToId, ...user }) => ({ user, ...stats(tasks.filter((t) => t.assignedToId === user.id)) }))
    // hide deactivated people with nothing to report
    .filter((r) => r.user.isActive || r.assigned || r.completed || r.openNow);
  const totals = stats(tasks);

  if (csv) {
    const show = (v, suffix = '') => (v === null ? '' : `${v}${suffix}`);
    return sendCsv(res, `task-report_${range.from}_to_${range.to}.csv`, [
      { label: 'Name', value: (r) => r.user.name },
      { label: 'Role', value: (r) => r.user.role },
      { label: 'Position', value: (r) => r.user.position },
      { label: 'Assigned', value: 'assigned' },
      { label: 'Completed', value: 'completed' },
      { label: 'On time', value: 'completedOnTime' },
      { label: 'Late', value: 'completedLate' },
      { label: 'On-time %', value: (r) => show(r.onTimeRate, '%') },
      { label: 'Avg completion (hours)', value: (r) => show(r.avgCompletionHours) },
      { label: 'Open now', value: 'openNow' },
      { label: 'Overdue now', value: 'overdueNow' },
    ], [...rows, { user: { name: 'TOTAL', role: '', position: '' }, ...totals }]);
  }
  res.json({ from: range.from, to: range.to, users: rows, totals });
};

// ---------- GET /api/reports/trend ----------
// How tasks turned out per day / week / month / year, counted by due date. The last row is the current period.
// score = % finished on time, of the tasks with a result (on time, late or overdue).  ?period= ?userId=
const PERIODS = {
  day: { count: 14, startOf: (d) => d },
  week: { count: 12, startOf: ist.startOfWeek },
  month: { count: 12, startOf: ist.startOfMonth },
  year: { count: 5, startOf: (d) => `${d.slice(0, 4)}-01-01` },
};
exports.trend = async (req, res) => {
  const period = req.query.period ?? 'month';
  if (!Object.hasOwn(PERIODS, period)) throw httpError(400, `period must be one of: ${Object.keys(PERIODS).join(', ')}`);
  const { count, startOf } = PERIODS[period];
  const users = await findVisibleUsers(req, { excludeAdmin: true });
  const now = new Date();

  // Newest first: the day before a period starts is in the period before it
  const rows = [];
  let from = startOf(ist.todayIST());
  // 32 / 7 / 1 / 366 days later is always inside the next period
  let next = startOf(ist.addDays(from, { day: 1, week: 7, month: 32, year: 366 }[period]));
  for (let i = 0; i < count; i++) {
    rows.unshift({ from, to: ist.addDays(next, -1), total: 0, onTime: 0, late: 0, overdue: 0, open: 0 });
    next = from;
    from = startOf(ist.addDays(from, -1));
  }

  const tasks = await prisma.task.findMany({
    where: {
      assignedToId: { in: users.map((u) => u.id) },
      deadline: { gte: ist.istDayStart(rows[0].from), lt: ist.istDayStart(ist.addDays(rows.at(-1).to, 1)) },
    },
    select: { status: true, deadline: true, completedAt: true },
  });
  const byStart = new Map(rows.map((r) => [r.from, r]));
  const FIELD = { on_time: 'onTime', late: 'late', overdue: 'overdue', open: 'open' };
  for (const t of tasks) {
    const row = byStart.get(startOf(ist.toISTDate(t.deadline)));
    row.total++;
    row[FIELD[resultOf(t, now)]]++;
  }
  res.json({
    period,
    rows: rows.map((r) => {
      const results = r.onTime + r.late + r.overdue;
      return { ...r, score: results ? Math.round((r.onTime / results) * 100) : null };
    }),
  });
};

// ---------- GET /api/reports/task-list ----------
// Every task DUE in the range, with how it turned out (on time / late / overdue / open).
// ?from= ?to= ?userId= (assignee) ?status= ?format=csv
exports.taskList = async (req, res) => {
  const csv = wantsCsv(req);
  const range = parseRange(req.query, rangeOptions);
  const now = new Date();

  const filters = [await taskVisibleWhere(req.user), { deadline: { gte: range.start, lt: range.end } }];
  if (req.query.userId) {
    const id = Number(req.query.userId);
    if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'Invalid userId');
    filters.push({ assignedToId: id });
  }
  if (req.query.status) {
    if (!['pending', 'in_progress', 'completed'].includes(req.query.status)) {
      throw httpError(400, 'Invalid status filter');
    }
    filters.push({ status: req.query.status });
  }

  const tasks = (await prisma.task.findMany({
    where: { AND: filters },
    include: {
      assignedTo: { select: { id: true, name: true } },
      assignedBy: { select: { id: true, name: true } },
    },
    orderBy: [{ deadline: 'asc' }, { id: 'asc' }],
    take: 10000,
  })).map((t) => ({ ...t, result: resultOf(t, now) }));

  if (csv) {
    return sendCsv(res, `tasks_${range.from}_to_${range.to}.csv`, [
      { label: 'ID', value: 'id' },
      { label: 'Title', value: 'title' },
      { label: 'Assigned to', value: (t) => t.assignedTo.name },
      { label: 'Assigned by', value: (t) => t.assignedBy.name },
      { label: 'Priority', value: 'priority' },
      { label: 'Status', value: 'status' },
      { label: 'Result', value: (t) => RESULT_LABEL[t.result] },
      { label: 'Deadline (IST)', value: 'deadline' },
      { label: 'Created (IST)', value: 'createdAt' },
      { label: 'Started (IST)', value: 'startedAt' },
      { label: 'Completed (IST)', value: 'completedAt' },
    ], tasks);
  }
  res.json({ from: range.from, to: range.to, tasks });
};
