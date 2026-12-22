// Auto-logout: closes sessions whose browser stopped sending heartbeats
// (tab closed, PC shut down, Wi-Fi lost). Runs every minute.
const cron = require('node-cron');
const prisma = require('../lib/prisma');

const TIMEOUT_MINUTES = Number(process.env.SESSION_TIMEOUT_MINUTES) || 10;

async function closeStaleSessions() {
  const cutoff = new Date(Date.now() - TIMEOUT_MINUTES * 60 * 1000);

  // logout_at = last_seen_at → the last moment we KNOW the user was there,
  // so attendance hours are accurate (not "when the job happened to run").
  const closed = await prisma.$executeRaw`
    UPDATE sessions
    SET logout_at = last_seen_at, logout_type = 'auto'
    WHERE logout_at IS NULL AND last_seen_at < ${cutoff}`;

  if (closed > 0) console.log(`⏱️  Auto-logged out ${closed} inactive session(s)`);
  return closed;
}

function startSessionCloser() {
  // Run once at startup (catches sessions left open while the server was off)...
  closeStaleSessions().catch((err) => console.error('Session closer failed:', err.message));
  // ...then every minute
  cron.schedule('* * * * *', () => {
    closeStaleSessions().catch((err) => console.error('Session closer failed:', err.message));
  });
  console.log(`⏱️  Session closer running (timeout: ${TIMEOUT_MINUTES} min)`);
}

module.exports = { startSessionCloser, closeStaleSessions, TIMEOUT_MINUTES };
