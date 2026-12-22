const prisma = require('../lib/prisma');
const { findVisibleUsers } = require('../lib/visibility');
const { parseRange } = require('../lib/dateRange');
const { sendCsv, wantsCsv } = require('../lib/csv');
const { TIMEOUT_MS, minutes, overlapsRange, isLive, sessionEnd, summarize, hoursMinutes } =
  require('../lib/attendanceCalc');

// ---------- GET /api/attendance/online ----------
// Who is online right now (admin: everyone, manager: self + team)
exports.online = async (req, res) => {
  const users = (await findVisibleUsers(req)).filter((u) => u.isActive);
  const ids = users.map((u) => u.id);
  const now = new Date();

  const [liveSessions, lastActivity] = await Promise.all([
    prisma.session.findMany({
      where: { userId: { in: ids }, logoutAt: null, lastSeenAt: { gte: new Date(now - TIMEOUT_MS) } },
      orderBy: { loginAt: 'asc' },
    }),
    prisma.session.groupBy({
      by: ['userId'],
      where: { userId: { in: ids } },
      _max: { lastSeenAt: true, logoutAt: true },
    }),
  ]);

  const result = users
    .map(({ reportsToId, ...u }) => {
      const live = liveSessions.filter((s) => s.userId === u.id);
      const last = lastActivity.find((g) => g.userId === u.id)?._max;
      const lastTimes = [last?.lastSeenAt, last?.logoutAt].filter(Boolean);
      return {
        ...u,
        online: live.length > 0,
        onlineSince: live[0]?.loginAt || null,
        lastActiveAt: lastTimes.length ? new Date(Math.max(...lastTimes)) : null, // null = never logged in
      };
    })
    .sort((a, b) => b.online - a.online || a.name.localeCompare(b.name)); // online people first

  res.json({ onlineCount: result.filter((u) => u.online).length, users: result });
};

// ---------- GET /api/attendance/summary ----------
// The attendance report: per user, per IST day. ?from= ?to= ?userId= ?format=csv
exports.summary = async (req, res) => {
  const csv = wantsCsv(req);
  const range = parseRange(req.query);
  const users = await findVisibleUsers(req);
  const now = new Date();

  const sessions = await prisma.session.findMany({
    where: { userId: { in: users.map((u) => u.id) }, ...overlapsRange(range.start, range.end) },
    select: { userId: true, loginAt: true, logoutAt: true, lastSeenAt: true },
  });

  const report = users
    .map(({ reportsToId, ...user }) => ({
      user,
      ...summarize(sessions.filter((s) => s.userId === user.id), range.start, range.end, now),
    }))
    .filter((r) => r.user.isActive || r.days.length > 0); // hide deactivated users with no attendance

  if (csv) {
    // One row per person per day
    const rows = report.flatMap((r) => r.days.map((d) => ({ ...d, user: r.user })));
    return sendCsv(res, `attendance_${range.from}_to_${range.to}.csv`, [
      { label: 'Name', value: (r) => r.user.name },
      { label: 'Role', value: (r) => r.user.role },
      { label: 'Position', value: (r) => r.user.position },
      { label: 'Date', value: 'date' },
      { label: 'First login (IST)', value: 'firstLogin' },
      { label: 'Last logout (IST)', value: (r) => r.lastLogout || 'still online' },
      { label: 'Worked (h:mm)', value: (r) => hoursMinutes(r.workedMinutes) },
      { label: 'Worked minutes', value: 'workedMinutes' },
      { label: 'Sessions', value: 'sessions' },
    ], rows);
  }
  res.json({ from: range.from, to: range.to, timezone: 'Asia/Kolkata', users: report });
};

// ---------- GET /api/attendance/sessions ----------
// Raw login/logout list, newest first. ?from= ?to= ?userId= ?format=csv
exports.sessions = async (req, res) => {
  const csv = wantsCsv(req);
  const range = parseRange(req.query);
  const users = await findVisibleUsers(req);
  const now = new Date();

  const sessions = (await prisma.session.findMany({
    where: { userId: { in: users.map((u) => u.id) }, ...overlapsRange(range.start, range.end) },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { loginAt: 'desc' },
    take: csv ? 10000 : 500,
  })).map((s) => ({
    ...s,
    online: isLive(s, now),
    durationMinutes: minutes(sessionEnd(s, now) - s.loginAt),
  }));

  if (csv) {
    return sendCsv(res, `sessions_${range.from}_to_${range.to}.csv`, [
      { label: 'Name', value: (s) => s.user.name },
      { label: 'Login (IST)', value: 'loginAt' },
      { label: 'Logout (IST)', value: (s) => s.logoutAt || (s.online ? 'still online' : '') },
      { label: 'Duration (h:mm)', value: (s) => hoursMinutes(s.durationMinutes) },
      { label: 'Logout type', value: (s) => s.logoutType || '' },
    ], sessions);
  }
  res.json({ from: range.from, to: range.to, sessions });
};
