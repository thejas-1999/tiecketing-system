const { randomUUID } = require('crypto');
const prisma = require('../lib/prisma');
const httpError = require('../lib/httpError');
const { notify, notifyEach, adminIds, formatIST } = require('../lib/notify');
const validate = require('../lib/validate');
const { assertAssignable, assertAllAssignable } = require('../lib/assignable');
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

// ---------- one task given to several people ----------
// Everyone gets their own copy (own status, own deadline alerts, own place in the reports).
// Copies share a groupId.
const MAX_PEOPLE = 50;

const groupCopies = (task) =>
  task.groupId ? prisma.task.findMany({ where: { groupId: task.groupId, id: { not: task.id } }, include: taskInclude }) : [];

// Add `others`: who else has this task. Everyone in it sees the names; status and id only
// of copies this user may open anyway.
async function present(req, tasks) {
  const groupIds = [...new Set(tasks.map((t) => t.groupId).filter(Boolean))];
  if (groupIds.length === 0) return tasks.map((t) => ({ ...withOverdue(t), others: [] }));

  const inGroups = { groupId: { in: groupIds } };
  const [copies, visible] = await Promise.all([
    prisma.task.findMany({
      where: inGroups,
      select: { id: true, groupId: true, status: true, assignedTo: { select: { name: true } } },
      orderBy: { id: 'asc' },
    }),
    prisma.task.findMany({ where: { AND: [inGroups, await visibleWhere(req.user)] }, select: { id: true } }),
  ]);
  const visibleIds = new Set(visible.map((t) => t.id));
  return tasks.map((t) => ({
    ...withOverdue(t),
    others: copies.filter((c) => t.groupId && c.groupId === t.groupId && c.id !== t.id).map((c) => ({
      name: c.assignedTo.name,
      taskId: visibleIds.has(c.id) ? c.id : null,
      status: visibleIds.has(c.id) ? c.status : null,
    })),
  }));
}
const presentOne = async (req, task) => (await present(req, [task]))[0];

// The same person shouldn't end up with two copies of one task
async function assertNotInGroup(task, person) {
  if (!task.groupId) return;
  const copy = await prisma.task.findFirst({ where: { groupId: task.groupId, assignedToId: person.id, id: { not: task.id } } });
  if (copy) throw httpError(400, `${person.name} already has this task`);
}

// Body: assignedToIds: [3, 4] (several people) or assignedToId: 3
function parseAssignees(body) {
  if (body.assignedToIds === undefined) {
    if (body.assignedToId == null) throw httpError(400, 'assignedToId is required');
    return [parseId(body.assignedToId, 'assignedToId')];
  }
  if (!Array.isArray(body.assignedToIds) || body.assignedToIds.length === 0) {
    throw httpError(400, 'Choose at least one person');
  }
  const ids = [...new Set(body.assignedToIds.map((id) => parseId(id, 'assignedToIds')))];
  if (ids.length > MAX_PEOPLE) throw httpError(400, `A task can be given to at most ${MAX_PEOPLE} people at once`);
  return ids;
}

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
  res.json({ tasks: await present(req, tasks) });
};

// ---------- GET /api/tasks/:id ----------
exports.getOne = async (req, res) => {
  const task = await findVisibleTask(req, parseId(req.params.id));
  res.json({ task: await presentOne(req, task) });
};

// ---------- POST /api/tasks ----------
// Body: { title, description?, priority?, deadline, assignedToIds: [..] } (or assignedToId for one person)
// Returns `tasks` (one per person) and `task` (the first)
exports.create = async (req, res) => {
  const title = parseTitle(req.body.title);
  const description = parseDescription(req.body.description);
  const priority = parsePriority(req.body.priority || 'medium');
  const deadline = parseDeadline(req.body.deadline);
  const people = parseAssignees(req.body);
  await assertAllAssignable(req.user, people);

  // Save the task(s) and the "new task" notifications together (all or nothing)
  const common = { title, description, priority, deadline, assignedById: req.user.id };
  const others = people.length - 1;
  const created = await prisma.$transaction(async (tx) => {
    let tasks;
    if (others === 0) {
      tasks = [await tx.task.create({ data: { ...common, assignedToId: people[0] }, include: taskInclude })];
    } else {
      const groupId = randomUUID();
      await tx.task.createMany({ data: people.map((assignedToId) => ({ ...common, assignedToId, groupId })) });
      tasks = await tx.task.findMany({ where: { groupId }, include: taskInclude, orderBy: { id: 'asc' } });
    }
    const withOthers = others ? ` and ${others} other${others === 1 ? '' : 's'}` : '';
    await notifyEach(tasks.map((t) => ({
      recipientId: t.assignedToId,
      type: 'task_assigned',
      taskId: t.id,
      message: `${req.user.name} assigned you${withOthers} "${title}" (due ${formatIST(deadline)})`,
    })), tx);
    return tasks;
  });
  const tasks = await present(req, created);
  res.status(201).json({ task: tasks[0], tasks });
};

// ---------- PATCH /api/tasks/:id ----------
// Edit details: title, description, priority, deadline, assignedToId (admin or the assigner)
// applyToAll: true → also change the copies of everyone else who hasn't finished yet
exports.update = async (req, res) => {
  const task = await findVisibleTask(req, parseId(req.params.id));
  assertCanManage(req, task);

  const { applyToAll = false, ...body } = req.body || {};
  if (typeof applyToAll !== 'boolean') throw httpError(400, 'applyToAll must be true or false');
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
    const person = await assertAssignable(req.user, data.assignedToId);
    if (applyToAll) throw httpError(400, "Changing the person can't be applied to everyone");
    await assertNotInGroup(task, person);
  }

  const reassigned = data.assignedToId !== undefined && data.assignedToId !== task.assignedToId;
  if (reassigned) data.delegatedById = null; // the assigner chose a new person — any hand-over ends

  // What really changes on one copy (for that person's notification)
  const changesFor = (t) => {
    const changes = [];
    if (data.title !== undefined && data.title !== t.title) changes.push('title');
    if (data.description !== undefined && data.description !== t.description) changes.push('description');
    if (data.priority !== undefined && data.priority !== t.priority) changes.push(`priority → ${data.priority}`);
    if (data.deadline !== undefined && data.deadline.getTime() !== t.deadline.getTime()) {
      changes.push(`deadline → ${formatIST(data.deadline)}`);
    }
    return changes;
  };
  // Finished copies stay as they were: a new deadline would rewrite whether they were on time
  const copies = applyToAll
    ? (await groupCopies(task)).filter((t) => t.status !== 'completed' && canManage(req.user, t))
    : [];

  const updated = await prisma.$transaction(async (tx) => {
    if (reassigned) await tx.taskHandover.deleteMany({ where: { taskId: task.id } });
    const saved = await tx.task.update({ where: { id: task.id }, data, include: taskInclude });
    if (copies.length > 0) {
      await tx.task.updateMany({ where: { id: { in: copies.map((t) => t.id) }, status: { not: 'completed' } }, data });
    }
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
    } else {
      const changed = [task, ...copies].filter((t) => t.status !== 'completed' && changesFor(t).length > 0);
      await notifyEach(changed.map((t) => ({
        recipientId: t.assignedToId,
        type: 'task_updated',
        taskId: t.id,
        message: `${req.user.name} updated "${saved.title}": ${changesFor(t).join(', ')}`,
      })), tx);
    }
    return saved;
  });
  res.json({ task: await presentOne(req, updated) });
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
  res.json({ task: await presentOne(req, updated) });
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
  if (!takingBack) await assertNotInGroup(task, to);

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
  res.json({ task: await presentOne(req, updated) });
};

// ---------- DELETE /api/tasks/:id ----------
// ?all=true → for everyone it was given to, finished or not
exports.remove = async (req, res) => {
  const task = await findVisibleTask(req, parseId(req.params.id));
  assertCanManage(req, task);

  const copies = req.query.all === 'true' ? (await groupCopies(task)).filter((t) => canManage(req.user, t)) : [];
  const targets = [task, ...copies];

  await prisma.$transaction(async (tx) => {
    // Their notifications are deleted too (cascade)
    const { count } = await tx.task.deleteMany({ where: { id: { in: targets.map((t) => t.id) } } });
    if (count === 0) throw httpError(404, 'Task not found');
    // Tell the people it's gone (no taskId — the task no longer exists)
    await notifyEach(targets.filter((t) => t.status !== 'completed').map((t) => ({
      recipientId: t.assignedToId,
      type: 'task_unassigned',
      message: `${req.user.name} deleted the task "${t.title}"`,
    })), tx);
  });
  res.json({ message: 'Task deleted' });
};
