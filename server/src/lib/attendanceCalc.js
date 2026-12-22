// Attendance maths: turns login sessions into worked time per IST day.
// Used by the attendance report and the dashboard.
const ist = require('./istTime');
const { TIMEOUT_MINUTES } = require('../jobs/sessionCloser');

const TIMEOUT_MS = TIMEOUT_MINUTES * 60 * 1000;
const minutes = (ms) => Math.round(ms / 60000);

// Sessions that overlap [start, end): started before the end, and not finished before the start
const overlapsRange = (start, end) => ({
  loginAt: { lt: end },
  OR: [{ logoutAt: null }, { logoutAt: { gt: start } }],
});

// Is an open session still alive? (heartbeat within the timeout)
const isLive = (s, now) => !s.logoutAt && now - s.lastSeenAt <= TIMEOUT_MS;

// When a session ended. Still open → "now" if alive, otherwise the last heartbeat
// (same rule as the auto-logout job, so numbers don't jump when it closes the session).
function sessionEnd(s, now) {
  if (s.logoutAt) return s.logoutAt;
  return isLive(s, now) ? now : s.lastSeenAt;
}

// One user's sessions → per-day report within [start, end)
function summarize(sessions, start, end, now) {
  // 1. Cut every session to the requested date range
  const intervals = sessions
    .map((s) => [Math.max(s.loginAt, start), Math.min(sessionEnd(s, now), end)])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);

  // 2. Count sessions per day (by the IST day each one starts in the range)
  const days = new Map();
  const day = (date) => {
    if (!days.has(date)) days.set(date, { date, firstLogin: null, lastLogout: null, workedMs: 0, sessions: 0 });
    return days.get(date);
  };
  for (const [a] of intervals) day(ist.toISTDate(a)).sessions++;

  // 3. Merge overlapping sessions (two tabs open at once must not count twice)
  const merged = [];
  for (const [a, b] of intervals) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }

  // 4. Split the merged time at IST midnight and add it to each day
  for (const [a, b] of merged) {
    let cursor = a;
    while (cursor < b) {
      const date = ist.toISTDate(cursor);
      const segmentEnd = Math.min(b, ist.istDayStart(ist.addDays(date, 1)).getTime());
      const d = day(date);
      d.workedMs += segmentEnd - cursor;
      if (d.firstLogin === null || cursor < d.firstLogin) d.firstLogin = cursor;
      if (d.lastLogout === null || segmentEnd > d.lastLogout) d.lastLogout = segmentEnd;
      cursor = segmentEnd;
    }
  }

  const online = sessions.some((s) => isLive(s, now));
  const today = ist.toISTDate(now);
  const dayList = [...days.values()]
    .filter((d) => d.workedMs > 0)
    .sort((x, y) => (x.date < y.date ? -1 : 1))
    .map((d) => ({
      date: d.date,
      firstLogin: new Date(d.firstLogin),
      lastLogout: online && d.date === today ? null : new Date(d.lastLogout), // still working → none yet
      workedMinutes: minutes(d.workedMs),
      sessions: d.sessions,
    }));

  return {
    online,
    daysPresent: dayList.length,
    totalMinutes: dayList.reduce((sum, d) => sum + d.workedMinutes, 0),
    days: dayList,
  };
}

// 465 → "7:45"
const hoursMinutes = (mins) => `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;

module.exports = { TIMEOUT_MS, minutes, overlapsRange, isLive, sessionEnd, summarize, hoursMinutes };
