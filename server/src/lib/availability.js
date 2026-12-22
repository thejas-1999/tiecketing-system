// Who has no unfinished tasks, since when, and how long they were logged in meanwhile.
// Shared by GET /api/users/availability and the idle-alert job, so both use the same rules.
//
// "Free since" = the later of: when they finished their last task, or when their account was made.
// "Online while free" = logged-in time since then (same maths as the attendance report),
//  counted over at most the last MAX_LOOKBACK_DAYS days.
const prisma = require('./prisma');
const { overlapsRange, summarize, minutes } = require('./attendanceCalc');

const MAX_LOOKBACK_DAYS = 92;
const DAY_MS = 24 * 60 * 60 * 1000;

// where = which users to look at (a Prisma user filter)
async function computeAvailability(where, now = new Date()) {
  const people = await prisma.user.findMany({
    where,
    select: { id: true, name: true, role: true, position: true, createdAt: true, idleAlertedAt: true, reportsTo: { select: { id: true, name: true, isActive: true } } },
    orderBy: { name: 'asc' },
  });
  const ids = people.map((p) => p.id);

  // Open tasks per person (+ how many overdue, + next deadline) and their last finished task
  const [openGroups, overdueGroups, lastDone] = await Promise.all([
    prisma.task.groupBy({
      by: ['assignedToId'],
      where: { assignedToId: { in: ids }, status: { not: 'completed' } },
      _count: { _all: true },
      _min: { deadline: true },
    }),
    prisma.task.groupBy({
      by: ['assignedToId'],
      where: { assignedToId: { in: ids }, status: { not: 'completed' }, deadline: { lt: now } },
      _count: { _all: true },
    }),
    prisma.task.findMany({
      where: { assignedToId: { in: ids }, status: 'completed', completedAt: { not: null } },
      orderBy: { completedAt: 'desc' },
      distinct: ['assignedToId'], // newest completed task per person
      select: { id: true, title: true, completedAt: true, assignedToId: true },
    }),
  ]);
  const openBy = new Map(openGroups.map((g) => [g.assignedToId, g]));
  const overdueBy = new Map(overdueGroups.map((g) => [g.assignedToId, g._count._all]));
  const lastBy = new Map(lastDone.map((t) => [t.assignedToId, t]));

  // When each free person became free
  const freeSince = new Map();
  for (const p of people) {
    if (openBy.has(p.id)) continue;
    const last = lastBy.get(p.id);
    freeSince.set(p.id, last && last.completedAt > p.createdAt ? last.completedAt : p.createdAt);
  }

  // Their login sessions since then (one query for everyone, then split per person)
  const lookbackStart = new Date(now.getTime() - MAX_LOOKBACK_DAYS * DAY_MS);
  const starts = [...freeSince.values()].map((d) => (d < lookbackStart ? lookbackStart : d));
  const earliest = starts.length ? new Date(Math.min(...starts)) : now;
  const sessions = freeSince.size
    ? await prisma.session.findMany({
      where: { userId: { in: [...freeSince.keys()] }, ...overlapsRange(earliest, now) },
      select: { userId: true, loginAt: true, logoutAt: true, lastSeenAt: true },
    })
    : [];

  return people.map((p) => {
    const open = openBy.get(p.id);
    const last = lastBy.get(p.id);
    const since = freeSince.get(p.id) ?? null;
    let onlineMinutesWhileFree = null;
    let online = false;
    if (since) {
      const from = since < lookbackStart ? lookbackStart : since;
      const summary = summarize(sessions.filter((s) => s.userId === p.id), from, now, now);
      onlineMinutesWhileFree = summary.totalMinutes;
      online = summary.online;
    }
    return {
      id: p.id,
      name: p.name,
      role: p.role,
      position: p.position,
      reportsTo: p.reportsTo,
      free: !open,
      openTasks: open?._count._all ?? 0,
      overdueTasks: overdueBy.get(p.id) ?? 0,
      nextDeadline: open?._min.deadline ?? null,
      freeSince: since,
      freeMinutes: since ? minutes(now - since) : null,
      onlineMinutesWhileFree,
      onlineCountedFrom: since && since < lookbackStart ? lookbackStart : since, // differs when capped
      online, // logged in right now (only worked out for free people)
      lastCompletedTask: last ? { id: last.id, title: last.title, completedAt: last.completedAt } : null,
      idleAlertedAt: p.idleAlertedAt,
    };
  });

}

module.exports = { computeAvailability, MAX_LOOKBACK_DAYS };
