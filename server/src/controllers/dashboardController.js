const prisma = require('../lib/prisma');
const ist = require('../lib/istTime');
const { taskVisibleWhere, userVisibleWhere } = require('../lib/visibility');
const { TIMEOUT_MS, overlapsRange, summarize } = require('../lib/attendanceCalc');

const NOT_DONE = { status: { not: 'completed' } };
const taskBrief = {
  id: true,
  title: true,
  priority: true,
  status: true,
  deadline: true,
  assignedTo: { select: { id: true, name: true } },
};

// ---------- GET /api/dashboard ----------
// Everything the home screen needs, in one call. What's counted depends on the role:
// admin → whole office · manager → their team · employee → their own work.
exports.get = async (req, res) => {
  const me = req.user;
  const now = new Date();

  // IST calendar boundaries
  const today = ist.todayIST();
  const todayStart = ist.istDayStart(today);
  const tomorrowStart = ist.istDayStart(ist.addDays(today, 1));
  const monday = ist.startOfWeek(today);
  const weekStart = ist.istDayStart(monday);
  const weekEnd = ist.istDayStart(ist.addDays(monday, 7));

  const visible = taskVisibleWhere(me);
  const where = (extra) => ({ AND: [visible, extra] });

  // ---- Tasks (everyone) ----
  const [byStatus, overdue, dueToday, dueThisWeek, completedToday, completedThisWeek,
    upcoming, overdueTasks, unreadNotifications, mySessions] = await Promise.all([
    prisma.task.groupBy({ by: ['status'], where: visible, _count: { _all: true } }),
    prisma.task.count({ where: where({ ...NOT_DONE, deadline: { lt: now } }) }),
    prisma.task.count({ where: where({ ...NOT_DONE, deadline: { gte: now, lt: tomorrowStart } }) }),
    prisma.task.count({ where: where({ ...NOT_DONE, deadline: { gte: now, lt: weekEnd } }) }),
    prisma.task.count({ where: where({ completedAt: { gte: todayStart, lt: tomorrowStart } }) }),
    prisma.task.count({ where: where({ completedAt: { gte: weekStart, lt: weekEnd } }) }),
    prisma.task.findMany({
      where: where({ ...NOT_DONE, deadline: { gte: now } }),
      orderBy: { deadline: 'asc' }, take: 5, select: taskBrief,
    }),
    prisma.task.findMany({
      where: where({ ...NOT_DONE, deadline: { lt: now } }),
      orderBy: { deadline: 'asc' }, take: 5, select: taskBrief, // most overdue first
    }),
    prisma.notification.count({ where: { recipientId: me.id, isRead: false } }),
    prisma.session.findMany({
      where: { userId: me.id, ...overlapsRange(weekStart, weekEnd) },
      select: { loginAt: true, logoutAt: true, lastSeenAt: true },
    }),
  ]);

  const count = (status) => byStatus.find((g) => g.status === status)?._count._all || 0;
  const tasks = {
    total: byStatus.reduce((sum, g) => sum + g._count._all, 0),
    pending: count('pending'),
    inProgress: count('in_progress'),
    completed: count('completed'),
    overdue,
    dueToday,
    dueThisWeek,
    completedToday,
    completedThisWeek,
  };

  // My own hours (this week, Monday → today)
  const week = summarize(mySessions, weekStart, weekEnd, now);
  const myAttendance = {
    todayMinutes: week.days.find((d) => d.date === today)?.workedMinutes || 0,
    weekMinutes: week.totalMinutes,
    daysPresentThisWeek: week.daysPresent,
  };

  const result = {
    role: me.role,
    today,
    weekStart: monday,
    tasks,
    upcoming,
    overdueTasks,
    unreadNotifications,
    myAttendance,
  };

  // ---- People + workload (admin and managers only) ----
  if (me.role !== 'employee') {
    const people = await prisma.user.findMany({
      where: { AND: [userVisibleWhere(me), { role: { not: 'admin' } }] },
      select: { id: true, name: true, role: true, position: true, isActive: true },
      orderBy: { name: 'asc' },
    });
    const active = people.filter((p) => p.isActive);
    const ids = active.map((p) => p.id);

    const [liveSessions, workTasks] = await Promise.all([
      prisma.session.findMany({
        where: { userId: { in: ids }, logoutAt: null, lastSeenAt: { gte: new Date(now - TIMEOUT_MS) } },
        distinct: ['userId'],
        select: { userId: true },
      }),
      // Open tasks + tasks completed this week of these people
      prisma.task.findMany({
        where: { assignedToId: { in: ids }, OR: [NOT_DONE, { completedAt: { gte: weekStart } }] },
        select: { assignedToId: true, status: true, deadline: true, completedAt: true },
      }),
    ]);
    const online = new Set(liveSessions.map((s) => s.userId));

    result.people = me.role === 'admin'
      ? {
        managers: active.filter((p) => p.role === 'manager').length,
        employees: active.filter((p) => p.role === 'employee').length,
        deactivated: people.length - active.length,
        onlineNow: online.size,
      }
      : {
        teamSize: active.filter((p) => p.id !== me.id).length,
        onlineNow: [...online].filter((id) => id !== me.id).length,
      };

    // One row per person; people who need attention (overdue, then most open work) first
    result.workload = active
      .filter((p) => p.id !== me.id)
      .map((p) => {
        const mine = workTasks.filter((t) => t.assignedToId === p.id);
        const open = mine.filter((t) => t.status !== 'completed');
        return {
          user: p,
          online: online.has(p.id),
          open: open.length,
          inProgress: open.filter((t) => t.status === 'in_progress').length,
          overdue: open.filter((t) => t.deadline < now).length,
          completedThisWeek: mine.filter((t) => t.completedAt && t.completedAt >= weekStart).length,
        };
      })
      .sort((a, b) => b.overdue - a.overdue || b.open - a.open || a.user.name.localeCompare(b.user.name));
  }

  res.json(result);
};
