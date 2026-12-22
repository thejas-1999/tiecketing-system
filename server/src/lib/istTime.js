// Helpers for IST calendar days. India has no daylight saving, so IST is always UTC + 5:30.
// Dates are passed around as 'YYYY-MM-DD' strings meaning an IST calendar day.
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// A moment in time → the IST date it falls on, e.g. 2026-12-01T20:00Z → '2026-12-02'
function toISTDate(date) {
  return new Date(new Date(date).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

// '2026-12-02' → the moment IST midnight starts that day (= 2026-12-01T18:30:00Z)
function istDayStart(dateStr) {
  return new Date(Date.parse(`${dateStr}T00:00:00Z`) - IST_OFFSET_MS);
}

// '2026-12-31' + 1 → '2027-01-01'
function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const todayIST = () => toISTDate(new Date());

// Real calendar date? (rejects '2026-02-30', '2026-13-01', 'yesterday')
function isValidDate(str) {
  if (!DATE_RE.test(str)) return false;
  const time = Date.parse(`${str}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === str;
}

// Number of days from one date to another (same day = 0)
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

// Monday of the week the date is in (weeks start on Monday)
function startOfWeek(dateStr) {
  const weekday = new Date(`${dateStr}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(dateStr, -((weekday + 6) % 7));
}

// '2026-12-22' → '2026-12-01'
const startOfMonth = (dateStr) => `${dateStr.slice(0, 8)}01`;

// A moment → 'YYYY-MM-DD HH:mm' in IST (a format Excel understands). Empty for null.
function formatISTDateTime(date) {
  if (!date) return '';
  const iso = new Date(new Date(date).getTime() + IST_OFFSET_MS).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

module.exports = {
  toISTDate, istDayStart, addDays, todayIST, isValidDate, daysBetween,
  startOfWeek, startOfMonth, formatISTDateTime,
};
