const prisma = require('../lib/prisma');
const httpError = require('../lib/httpError');
const { notify, adminIds, formatIST } = require('../lib/notify');
const validate = require('../lib/validate');
const { assertAssignable } = require('../lib/assignable');
const { taskVisibleWhere: visibleWhere } = require('../lib/visibility');

// Extra data sent with every task: who it's for and who assigned it
const taskInclude = {
  assignedTo: { select: { id: true, name: true, position: true, reportsToId: true } },
  assignedBy: { select: { id: true, name: true } },
  delegatedBy: { select: { id: true, name: true } }, // the manager who passed it on last, if any
  // Everyone who passed it on, in order: Ravi → Anu → …
  handovers: { select: { id: true, fromId: true, toId: true, from: { select: { id: true, name: true } } }, orderBy: { id: 'asc' } },
};

const STATUSES = ['pending', 'in_progress', 'completed'];
const PRIORITIES = ['low', 'medium', 'high'];
// The only step forward an assignee may take from each status
const NEXT_STATUS = { pending: 'in_progress', in_progress: 'completed' };

// ---------- small helpers ----------

function parseId(value, field = 'id') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, `Invalid ${field}`);
  return id;
}

// Add isOverdue so the frontend can show the red "Deadline passed" badge
const withOverdue = (task) => ({
  ...task,
  isOverdue: task.status !== 'completed' && task.deadline < new Date(),
});

async function findVisibleTask(req, id) {
  const task = await prisma.task.findFirst({
    where: { AND: [{ id }, await visibleWhere(req.user)] },
    include: taskInclude,
  });
  if (!task) throw httpError(404, 'Task not found');
  return task;
}

// Admin: any task. Manager: only tasks they created (a former manager, now an employee, can't).
const canManage = (user, task) =>
  user.role === 'admin' || (user.role === 'manager' && task.assignedById === user.id);

function assertCanManage(req, task) {
  if (!canManage(req.user, task)) {
    throw httpError(403, 'Only the person who assigned this task (or the admin) can do this');
  }
}

// Deadline must have a timezone (Z or +05:30) so there's no confusion about which 6 PM is meant
const TZ_RE = /(Z|[+-]\d{2}:?\d{2})$/i;
const MAX_DEADLINE_YEARS = 5; // anything further is almost certainly a typo (e.g. 2062 for 2026)
function parseDeadline(value) {
  const text = String(value || '').trim();
  if (!text) throw httpError(400, 'Deadline is required');
  if (!TZ_RE.test(text)) {
    throw httpError(400, 'Deadline must include a timezone, e.g. 2026-12-31T18:00:00+05:30');
  }
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) throw httpError(400, 'Invalid deadline');
  if (date <= new Date()) throw httpError(400, 'Deadline must be in the future');
  const latest = new Date();
  latest.setFullYear(latest.getFullYear() + MAX_DEADLINE_YEARS);
  if (date > latest) throw httpError(400, `Deadline can be at most ${MAX_DEADLINE_YEARS} years ahead`);
  return date;
}

const parseTitle = (value) => validate.text(value, 'title', { required: true });
const parseDescription = (value) => validate.text(value, 'description');

function parsePriority(value) {
  if (!PRIORITIES.includes(value)) throw httpError(400, 'Priority must be low, medium or high');
  return value;
}

const STATUS_LABEL = { pending: 'Pending', in_progress: 'In Progress', completed: 'Completed' };

// ---------- GET /api/tasks ----------
// Filters: ?status=  ?priority=  ?assignedToId=  ?overdue=true  ?search=text
exports.list = async (req, res) => {
  const { status, priority, assignedToId, overdue, search } = req.query;
  const filters = [await visibleWhere(req.user)];

  if (status) {
    if (!STATUSES.includes(status)) throw httpError(400, 'Invalid status filter');
    filters.push({ status });
  }
  if (priority) filters.push({ priority: parsePriority(priority) });
  if (assignedToId) filters.push({ assignedToId: parseId(assignedToId, 'assignedToId') });
  if (overdue === 'true') {
    filters.push({ deadline: { lt: new Date() }, status: { not: 'completed' } });
  }
  if (search) filters.push({ title: { contains: String(search).trim() } });

  const tasks = await prisma.task.findMany({
    where: { AND: filters },
    include: taskInclude,
    orderBy: [{ deadline: 'asc' }, { id: 'asc' }], // most urgent first
  });
  res.json({ tasks: tasks.map(withOverdue) });
};

// ---------- GET /api/tasks/:id ----------
exports.getOne = async (req, res) => {
  const task = await findVisibleTask(req, parseId(req.params.id));
  res.json({ task: withOverdue(task) });
};

// ---------- POST /api/tasks ----------
// Body: { title, description?, priority?, deadline, assignedToId }
exports.create = async (req, res) => {
  const title = parseTitle(req.body.title);
  const description = parseDescription(req.body.description);
  const priority = parsePriority(req.body.priority || 'medium');
  const deadline = parseDeadline(req.body.deadline);
  if (req.body.assignedToId == null) throw httpError(400, 'assignedToId is required');
  const assignedToId = parseId(req.body.assignedToId, 'assignedToId');
  await assertAssignable(req.user, assignedToId);

  // Save the task and its "new task" notification together (both or neither)
  const task = await prisma.$transaction(async (tx) => {
    const created = await tx.task.create({
      data: { title, description, priority, deadline, assignedToId, assignedById: req.user.id },
      include: taskInclude,
    });
    await notify([assignedToId], {
      type: 'task_assigned',
      taskId: created.id,
      message: `${req.user.name} assigned you "${title}" (due ${formatIST(deadline)})`,
    }, tx);
    return created;
  });
  res.status(201).json({ task: withOverdue(task) });
};

// ---------- PATCH /api/tasks/:id ----------
// Edit details: title, description, priority, deadline, assignedToId (admin or the assigner)
exports.update = async (req, res) => {
  const task = await findVisibleTask(req, parseId(req.params.id));
  assertCanManage(req, task);

  const body = req.body || {};
  if ('status' in body) throw httpError(400, 'Use PATCH /api/tasks/:id/status to change the status');
  const allowed = ['title', 'description', 'priority', 'deadline', 'assignedToId'];
  const notAllowed = Object.keys(body).filter((key) => !allowed.includes(key));
  if (notAllowed.length) throw httpError(400, `You can't change: ${notAllowed.join(', ')}`);
  if (Object.keys(body).length === 0) throw httpError(400, 'Nothing to update');

  const data = {};
  if ('title' in body) data.title = parseTitle(body.title);
  if ('description' in body) data.description = parseDescription(body.description);
  if ('priority' in body) data.priority = parsePriority(body.priority);
  if ('deadline' in body) {
    data.deadline = parseDeadline(body.deadline);
    data.overdueNotified = false; // new deadline → the overdue alert may fire again
  }
  if ('assignedToId' in body) {
    data.assignedToId = parseId(body.assignedToId, 'assignedToId');
    await assertAssignable(req.user, data.assignedToId);
  }

  const reassigned = data.assignedToId !== undefined && data.assignedToId !== task.assignedToId;
  if (reassigned) data.delegatedById = null; // the assigner chose a new person — any hand-over ends

  // What really changed (for the assignee's notification)
  const changes = [];
  if (data.title !== undefined && data.title !== task.title) changes.push('title');
  if (data.description !== undefined && data.description !== task.description) changes.push('description');
  if (data.priority !== undefined && data.priority !== task.priority) changes.push(`priority → ${data.priority}`);
  if (data.deadline !== undefined && data.deadline.getTime() !== task.deadline.getTime()) {
    changes.push(`deadline → ${formatIST(data.deadline)}`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (reassigned) await tx.taskHandover.deleteMany({ where: { taskId: task.id } });
    const saved = await tx.task.update({ where: { id: task.id }, data, include: taskInclude });
    if (reassigned) {
      // New person: "assigned to you". Old person: "taken off you".
      await notify([saved.assignedToId], {
        type: 'task_assigned',
        taskId: saved.id,
        message: `${req.user.name} assigned you "${saved.title}" (due ${formatIST(saved.deadline)})`,
      }, tx);
      await notify([task.assignedToId], {
        type: 'task_unassigned',
        taskId: saved.id,
        message: `${req.user.name} moved "${task.title}" from you to ${saved.assignedTo.name}`,
      }, tx);
    } else if (changes.length > 0 && task.status !== 'completed') {
      await notify([saved.assignedToId], {
        type: 'task_updated',
        taskId: saved.id,
        message: `${req.user.name} updated "${saved.title}": ${changes.join(', ')}`,
      }, tx);
    }
    return saved;
  });
  res.json({ task: withOverdue(updated) });
};

// ---------- PATCH /api/tasks/:id/status ----------
// Body: { status }. Assignee: one step forward only. Assigner / admin: any status (e.g. reopen).
exports.updateStatus = async (req, res) => {
  const task = await findVisibleTask(req, parseId(req.params.id));
  const status = req.body.status;
  if (!STATUSES.includes(status)) {
    throw httpError(400, 'Status must be pending, in_progress or completed');
  }
  if (status === task.status) throw httpError(400, `Task is already ${status}`);

  const manager = canManage(req.user, task);
  const isAssignee = task.assignedToId === req.user.id;

  if (!manager) {
    if (!isAssignee) throw httpError(403, 'You can only change the status of your own tasks');
    if (NEXT_STATUS[task.status] !== status) {
      throw httpError(400, task.status === 'completed'
        ? 'This task is completed. Ask the person who assigned it to reopen it'
        : `You can only move this task from ${task.status} to ${NEXT_STATUS[task.status]}`);
    }
  }

  // Keep the timestamps in step with the status
  const now = new Date();
  const data = { status };
  if (status === 'pending') {
    data.startedAt = null;
    data.completedAt = null;
  } else if (status === 'in_progress') {
    data.startedAt = task.startedAt || now;
    data.completedAt = null;
  } else {
    data.startedAt = task.startedAt || now;
    data.completedAt = now;
  }

  const updated = await prisma.$transaction(async (tx) => {
    // Only update if nobody changed the status in the meantime (e.g. two tabs, or the
    // manager reopening while the employee completes) — otherwise the 2nd click would win silently
    const result = await tx.task.updateMany({ where: { id: task.id, status: task.status }, data });
    if (result.count === 0) {
      throw httpError(409, 'This task was just changed by someone else. Refresh and try again.');
    }

    if (status === 'completed' && task.assignedById !== req.user.id) {
      // Tell the assigner. If they've been deactivated, tell the employee's manager / the admin instead.
      const assigner = await tx.user.findUnique({ where: { id: task.assignedById }, select: { isActive: true } });
      const recipients = assigner?.isActive
        ? [task.assignedById]
        : [task.assignedTo.reportsToId, ...(await adminIds(tx))];
      recipients.push(...task.handovers.map((h) => h.fromId)); // every manager who passed it on
      await notify(recipients.filter((id) => id !== req.user.id), {
        type: 'task_completed',
        taskId: task.id,
        message: `${task.assignedTo.name} completed "${task.title}"`,
      }, tx);
    }
    if (!isAssignee) {
      // Assigner/admin changed the status (e.g. reopened it) → tell the employee
      await notify([task.assignedToId], {
        type: 'task_updated',
        taskId: task.id,
        message: `${req.user.name} moved "${task.title}" from ${STATUS_LABEL[task.status]} to ${STATUS_LABEL[status]}`,
      }, tx);
    }
    return tx.task.findUnique({ where: { id: task.id }, include: taskInclude });
  });
  res.json({ task: withOverdue(updated) });
};

// ---------- POST /api/tasks/:id/delegate  (managers) ----------
// A manager passes a task they were GIVEN (e.g. by the admin) to anyone below them,
// or moves it to someone else, or takes it back. That person may be a manager who passes it
// on again (Ravi → Anu → Priya); taking it back removes the later steps. The original assigner stays the assigner.
// Body: { assignedToId }  — someone below them, or the manager's own id to take it back
exports.delegate = async (req, res) => {
  const task = await findVisibleTask(req, parseId(req.params.id));
  const me = req.user;
  if (me.role !== 'manager') throw httpError(403, 'Only managers pass tasks on to their team');
  const givenToMe = task.assignedToId === me.id && task.assignedById !== me.id;
  const myStep = task.handovers.findIndex((h) => h.fromId === me.id);
  const passedByMe = myStep !== -1;
  if (!givenToMe && !passedByMe) {
    throw httpError(403, 'You can only pass on tasks that were given to you');
  }
  if (task.status === 'completed') throw httpError(400, 'This task is already completed');
  if (req.body.assignedToId == null) throw httpError(400, 'assignedToId is required');
  const toId = parseId(req.body.assignedToId, 'assignedToId');
  if (toId === task.assignedToId) throw httpError(400, `This task is already with ${task.assignedTo.name}`);

  const takingBack = toId === me.id;
  // The chain above me stays; my own step and everything after it is replaced
  const above = passedByMe ? task.handovers.slice(0, myStep) : task.handovers;
  const dropped = passedByMe ? task.handovers.slice(myStep + 1) : [];
  if (toId === task.assignedById || above.some((h) => h.fromId === toId)) {
    throw httpError(400, "You can't pass a task back to someone who gave it to you");
  }
  const to = takingBack ? { id: me.id, name: me.name } : await assertAssignable(me, toId);

  const updated = await prisma.$transaction(async (tx) => {
    // Only if nobody moved it in the meantime
    const result = await tx.task.updateMany({
      where: { id: task.id, assignedToId: task.assignedToId, status: { not: 'completed' } },
      data: { assignedToId: to.id, delegatedById: takingBack ? above.at(-1)?.fromId ?? null : me.id },
    });
    if (result.count === 0) throw httpError(409, 'This task was just changed by someone else. Refresh and try again.');
    if (passedByMe) {
      await tx.taskHandover.deleteMany({ where: { taskId: task.id, id: { gte: task.handovers[myStep].id } } });
    }
    if (!takingBack) await tx.taskHandover.create({ data: { taskId: task.id, fromId: me.id, toId: to.id } });

    const saved = await tx.task.findUnique({ where: { id: task.id }, include: taskInclude });
    if (!takingBack) {
      await notify([to.id], {
        type: 'task_assigned',
        taskId: task.id,
        message: `${me.name} passed you "${task.title}" from ${task.assignedBy.name} (due ${formatIST(task.deadline)})`,
      }, tx);
    }
    if (task.assignedToId !== me.id) {
      await notify([task.assignedToId], {
        type: 'task_unassigned',
        taskId: task.id,
        message: `${me.name} moved "${task.title}" from you to ${takingBack ? 'themselves' : to.name}`,
      }, tx);
    }
    // Managers further down who had passed it on: it's no longer theirs
    await notify(dropped.map((h) => h.fromId).filter((id) => id !== to.id), {
      type: 'task_unassigned',
      taskId: task.id,
      message: `${me.name} moved "${task.title}" to ${takingBack ? 'themselves' : to.name}; you no longer look after it`,
    }, tx);
    // Keep the person who gave the task, and everyone above me who passed it on, informed
    await notify([task.assignedById, ...above.map((h) => h.fromId)], {
      type: 'task_updated',
      taskId: task.id,
      message: takingBack
        ? `${me.name} took back "${task.title}" and is doing it themselves`
        : `${me.name} passed "${task.title}" to ${to.name}`,
    }, tx);
    return saved;
  });
  res.json({ task: withOverdue(updated) });
};

// ---------- DELETE /api/tasks/:id ----------
exports.remove = async (req, res) => {
  const task = await findVisibleTask(req, parseId(req.params.id));
  assertCanManage(req, task);

  await prisma.$transaction(async (tx) => {
    await tx.task.delete({ where: { id: task.id } }); // its notifications are deleted too (cascade)
    if (task.status !== 'completed') {
      // Tell the employee it's gone (no taskId — the task no longer exists)
      await notify([task.assignedToId], {
        type: 'task_unassigned',
        message: `${req.user.name} deleted the task "${task.title}"`,
      }, tx);
    }
  });
  res.json({ message: 'Task deleted' });
};
