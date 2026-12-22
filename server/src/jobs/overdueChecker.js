// Deadline alerts: every minute, find tasks whose deadline has passed and that are
// not completed, and alert the assigner + the employee's manager + the admin — ONCE per task.
const cron = require('node-cron');
const prisma = require('../lib/prisma');
const { notify, adminIds, formatIST } = require('../lib/notify');

let running = false; // don't start a new check while the previous one is still busy

async function checkOverdueTasks() {
  if (running) return 0;
  running = true;
  try {
    const tasks = await prisma.task.findMany({
      where: { deadline: { lt: new Date() }, status: { not: 'completed' }, overdueNotified: false },
      include: { assignedTo: { select: { id: true, name: true, reportsToId: true, isActive: true } } },
    });
    if (tasks.length === 0) return 0;

    const admins = await adminIds();

    let alerted = 0;
    for (const task of tasks) {
      // Who to tell: assigner, the employee's manager, the admin (duplicates removed by notify).
      // Not the employee themselves — they see the red "Deadline passed" badge instead.
      const recipients = [task.assignedById, task.assignedTo.reportsToId, ...admins]
        .filter((id) => id && id !== task.assignedToId);

      await prisma.$transaction(async (tx) => {
        // "Claim" the task: only succeeds if nobody marked it yet → never alerts twice
        const claimed = await tx.task.updateMany({
          where: { id: task.id, overdueNotified: false },
          data: { overdueNotified: true },
        });
        if (claimed.count === 0) return;

        await notify(recipients, {
          type: 'task_overdue',
          taskId: task.id,
          message: `Deadline passed: "${task.title}" (assigned to ${task.assignedTo.name}` +
            `${task.assignedTo.isActive ? '' : ' — deactivated, please reassign'}) was due ${formatIST(task.deadline)}`,
        }, tx);
        alerted++;
      });
    }

    if (alerted > 0) console.log(`⏰ Sent overdue alerts for ${alerted} task(s)`);
    return alerted;
  } finally {
    running = false;
  }
}

function startOverdueChecker() {
  const run = () => checkOverdueTasks().catch((err) => console.error('Overdue checker failed:', err.message));
  run(); // once at startup (catches deadlines that passed while the server was off)
  cron.schedule('* * * * *', run); // then every minute
  console.log('⏰ Overdue checker running (every minute)');
}

module.exports = { startOverdueChecker, checkOverdueTasks };
