// "No tasks" alerts: when an employee has been LOGGED IN with no unfinished tasks for more than
// IDLE_ALERT_AFTER_MINUTES (default 2 h), tell their manager — and again every
// IDLE_ALERT_REPEAT_MINUTES (default 1 h) while it stays that way.
//  - Only logged-in time counts, so nobody is alerted about someone who went home.
//  - No manager (or the manager is deactivated) → the admin is told instead.
//  - Stops by itself as soon as they get a task, log out, or are deactivated.
const cron = require('node-cron');
const prisma = require('../lib/prisma');
const { notify, adminIds } = require('../lib/notify');
const { computeAvailability } = require('../lib/availability');

const num = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);
const AFTER_MINUTES = num(process.env.IDLE_ALERT_AFTER_MINUTES, 120);
const REPEAT_MINUTES = num(process.env.IDLE_ALERT_REPEAT_MINUTES, 60);

// 135 → "2h 15m"
const hm = (mins) => (mins >= 60 ? `${Math.floor(mins / 60)}h${mins % 60 ? ` ${mins % 60}m` : ''}` : `${mins}m`);

let running = false;

async function checkIdleEmployees(now = new Date()) {
  if (running) return 0;
  running = true;
  try {
    const people = await computeAvailability({ isActive: true, role: 'employee' }, now);
    const repeatBefore = new Date(now.getTime() - REPEAT_MINUTES * 60000);

    const due = people.filter((p) =>
      p.free && p.online && p.onlineMinutesWhileFree >= AFTER_MINUTES
      // never alerted, alerted before they last became free, or the last alert is an hour old
      && (!p.idleAlertedAt || p.idleAlertedAt < p.freeSince || p.idleAlertedAt <= repeatBefore));
    if (due.length === 0) return 0;

    let admins = null;
    let alerted = 0;
    for (const p of due) {
      const manager = p.reportsTo?.isActive ? p.reportsTo : null;
      const recipients = manager ? [manager.id] : (admins ??= await adminIds());

      await prisma.$transaction(async (tx) => {
        // Claim: only one alert per person per hour, even if two checks run at once
        const claimed = await tx.user.updateMany({
          where: {
            id: p.id,
            OR: [{ idleAlertedAt: null }, { idleAlertedAt: { lt: p.freeSince } }, { idleAlertedAt: { lte: repeatBefore } }],
          },
          data: { idleAlertedAt: now },
        });
        if (claimed.count === 0) return;

        const last = p.lastCompletedTask ? ` Last finished: "${p.lastCompletedTask.title}".` : ' They have not had a task yet.';
        await notify(recipients, {
          type: 'employee_idle',
          message: `${p.name} has no tasks — logged in for ${hm(p.onlineMinutesWhileFree)} without work` +
            `${manager ? '' : ' (no manager)'}.${last}`,
        }, tx);
        alerted++;
      });
    }

    if (alerted > 0) console.log(`💤 Sent "no tasks" alerts for ${alerted} employee(s)`);
    return alerted;
  } finally {
    running = false;
  }
}

function startIdleChecker() {
  const run = () => checkIdleEmployees().catch((err) => console.error('Idle checker failed:', err.message));
  cron.schedule('*/5 * * * *', run); // every 5 minutes (alerts themselves repeat hourly)
  console.log(`💤 Idle checker running (alert after ${hm(AFTER_MINUTES)} logged in without tasks, repeat every ${hm(REPEAT_MINUTES)})`);
}

module.exports = { startIdleChecker, checkIdleEmployees, AFTER_MINUTES, REPEAT_MINUTES };
