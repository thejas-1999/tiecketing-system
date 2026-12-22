// Brute-force protection for login: after 10 failed attempts for the same email from the
// same computer within 15 minutes, that combination is blocked until the 15 minutes are up.
// Kept in memory (resets when the server restarts) — enough for an office LAN app.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;
const failures = new Map(); // "ip|email" → { count, firstAt }

const keyOf = (req) => `${req.ip}|${String(req.body?.email || '').trim().toLowerCase()}`;

function current(key) {
  const entry = failures.get(key);
  if (entry && Date.now() - entry.firstAt > WINDOW_MS) {
    failures.delete(key); // window over → start fresh
    return null;
  }
  return entry;
}

// Middleware: put BEFORE the login controller
function loginLimiter(req, res, next) {
  const entry = current(keyOf(req));
  if (entry && entry.count >= MAX_FAILURES) {
    const minutes = Math.ceil((entry.firstAt + WINDOW_MS - Date.now()) / 60000);
    return res.status(429).json({
      message: `Too many failed login attempts. Try again in ${minutes} minute(s).`,
    });
  }
  next();
}

// Called by the login controller
function recordFailure(req) {
  const key = keyOf(req);
  const entry = current(key);
  if (entry) entry.count++;
  else failures.set(key, { count: 1, firstAt: Date.now() });
}
const clearFailures = (req) => failures.delete(keyOf(req));

// Forget old entries every 10 minutes so the map doesn't grow forever
setInterval(() => {
  for (const key of failures.keys()) current(key);
}, 10 * 60 * 1000).unref();

module.exports = { loginLimiter, recordFailure, clearFailures, MAX_FAILURES };
