const bcrypt = require('bcryptjs');
const prisma = require('../lib/prisma');
const httpError = require('../lib/httpError');
const { assertAssignable, assignableWhere } = require('../lib/assignable');
const { notify, adminIds, formatIST } = require('../lib/notify');
const validate = require('../lib/validate');
const { findJobRole, userFields } = require('../lib/jobRoles');
const { idsBelow, teamIds } = require('../lib/hierarchy');

// Tasks still to do (not completed)
const OPEN = { status: { not: 'completed' } };
const openTaskSelect = { id: true, title: true, status: true, priority: true, deadline: true };

// Move a user's open tasks to someone else (inside a transaction `tx`).
// Each task keeps its original assigner; the new assignee gets a "task assigned" notification.
// notifyFrom: also tell the old assignee (not wanted when they are being deactivated)
async function reassignOpenTasks(tx, { from, to, by, taskIds, notifyFrom = false }) {
  const tasks = await tx.task.findMany({
    where: { assignedToId: from.id, ...OPEN, ...(taskIds && { id: { in: taskIds } }) },
    select: { id: true, title: true, deadline: true, handovers: { orderBy: { id: 'asc' } } },
  });
  if (taskIds && tasks.length !== taskIds.length) {
    throw httpError(400, `Some of those tasks are not open tasks of ${from.name}`);
  }
  if (tasks.length === 0) return 0;

  await tx.task.updateMany({
    where: { id: { in: tasks.map((t) => t.id) } },
    data: { assignedToId: to.id },
  });
  for (const t of tasks) {
    // Keep the "passed on by" chain right. Moved to someone who had passed it on themselves
    // → it's back with them, so their step and the later ones go.
    if (t.handovers.length > 0) {
      const step = t.handovers.findIndex((h) => h.fromId === to.id);
      if (step === -1) {
        await tx.taskHandover.update({ where: { id: t.handovers.at(-1).id }, data: { toId: to.id } });
      } else {
        await tx.taskHandover.deleteMany({ where: { taskId: t.id, id: { gte: t.handovers[step].id } } });
        await tx.task.update({ where: { id: t.id }, data: { delegatedById: t.handovers[step - 1]?.fromId ?? null } });
      }
    }
    await notify([to.id], {
      type: 'task_assigned',
      taskId: t.id,
      message: `${by.name} reassigned "${t.title}" from ${from.name} to you (due ${formatIST(t.deadline)})`,
    }, tx);
  }
  if (notifyFrom) {
    await notify([from.id], {
      type: 'task_unassigned',
      message: `${by.name} moved ${tasks.length} of your task(s) to ${to.name}: ${tasks.map((t) => `"${t.title}"`).join(', ')}`,
    }, tx);
  }
  return tasks.length;
}

// Fields we send back for a user — never the password hash
const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  position: true, // the name of their role
  jobRoleId: true,
  isActive: true,
  isApproved: true, // false = added by a manager, waiting for the admin
  canManagePeople: true, // managers only: may add / edit / deactivate people
  reportsToId: true,
  reportsTo: { select: { id: true, name: true } }, // manager's name, handy for the frontend
  createdById: true,
  createdAt: true,
  updatedAt: true,
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ['admin', 'manager', 'employee'];

// ---------- small helpers ----------

// "12" → 12; anything else → 400
function parseId(value, field = 'id') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, `Invalid ${field}`);
  return id;
}

// Load a user the logged-in person is allowed to see:
//   admin → anyone; manager → themselves or anyone below them.
// Others get 404 (we don't even admit the user exists).
async function findVisibleUser(req, id) {
  const user = await prisma.user.findUnique({ where: { id } });
  const canSee =
    user &&
    (req.user.role === 'admin' || user.id === req.user.id || (await teamIds(req.user)).includes(user.id));
  if (!canSee) throw httpError(404, 'User not found');
  return user;
}

// Changing people (add, edit, deactivate, reset password) needs the "Can manage people" switch.
// Without it (e.g. a Team Lead) a manager only handles tasks.
function assertManagesPeople(req) {
  if (req.user.role === 'manager' && !req.user.canManagePeople) {
    throw httpError(403, 'You can manage tasks, but not people. Ask the admin or your manager.');
  }
}

function parseSwitch(value) {
  if (typeof value !== 'boolean') throw httpError(400, 'canManagePeople must be true or false');
  return value;
}

// jobRoleId in the body → fill in the fields it stands for, so all the checks below apply to them.
// Managers may only hand out roles that just do tasks.
async function applyJobRole(req) {
  const { body } = req;
  if (!body || body.jobRoleId === undefined) return null;
  if (['position', 'role', 'canManagePeople'].some((key) => key in body)) {
    throw httpError(400, 'Send either jobRoleId or position / role / canManagePeople, not both');
  }
  const jobRole = await findJobRole(body.jobRoleId);
  if (req.user.role === 'manager' && jobRole.access !== 'staff') {
    throw httpError(403, 'Only the admin can give someone a role that leads a team');
  }
  const { position, role, canManagePeople } = userFields(jobRole);
  body.position = position;
  if (req.user.role === 'admin') {
    body.role = role;
    if (role === 'manager') body.canManagePeople = canManagePeople;
  }
  return jobRole;
}

// Everyone can only report to an ACTIVE MANAGER
async function assertActiveManager(id) {
  const manager = await prisma.user.findUnique({ where: { id } });
  if (!manager || manager.role !== 'manager' || !manager.isActive) {
    throw httpError(400, 'reportsToId must be an active manager');
  }
}

function parseEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw httpError(400, 'A valid email is required');
  if (email.length > validate.LIMITS.email) throw httpError(400, 'Email is too long');
  return email;
}

async function assertEmailFree(email, exceptUserId) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && existing.id !== exceptUserId) throw httpError(409, 'That email is already in use');
}

// ---------- GET /api/users ----------
// Admin: everyone. Manager: everyone below them, at every level.
// Optional filters: ?role=employee  ?jobRoleId=3  ?active=true|false  ?pending=true  ?search=text  ?managerId=5 (admin)
// (active=false = deactivated people; people waiting for approval only appear with pending=true or no filter)
exports.list = async (req, res) => {
  const { role, jobRoleId, active, pending, search, managerId } = req.query;
  const where = {};

  if (req.user.role === 'manager') where.id = { in: await teamIds(req.user) };
  else if (managerId) where.reportsToId = parseId(managerId, 'managerId');

  if (role) {
    if (!ROLES.includes(role)) throw httpError(400, 'Invalid role filter');
    where.role = role;
  }
  if (jobRoleId) where.jobRoleId = parseId(jobRoleId, 'jobRoleId');
  if (active === 'true') where.isActive = true;
  if (active === 'false') Object.assign(where, { isActive: false, isApproved: true });
  if (pending === 'true') where.isApproved = false;
  if (search) {
    const text = String(search).trim();
    where.OR = [{ name: { contains: text } }, { email: { contains: text } }];
  }

  const users = await prisma.user.findMany({
    where,
    select: userSelect,
    orderBy: [{ role: 'asc' }, { name: 'asc' }],
  });
  res.json({ users });
};

// ---------- GET /api/users/:id ----------
exports.getOne = async (req, res) => {
  const target = await findVisibleUser(req, parseId(req.params.id));
  const user = await prisma.user.findUnique({ where: { id: target.id }, select: userSelect });
  res.json({ user });
};

// ---------- POST /api/users ----------
// Body: { name, email, password, jobRoleId, reportsToId? }
// (or, without a named role: position?, role?, canManagePeople?)
exports.create = async (req, res) => {
  assertManagesPeople(req);
  const jobRole = await applyJobRole(req);
  const name = validate.text(req.body.name, 'name', { required: true });
  const email = parseEmail(req.body.email);
  const password = validate.password(req.body.password);
  const position = validate.text(req.body.position, 'position');
  let role = req.body.role || 'employee';
  let reportsToId = req.body.reportsToId ?? null;

  let canManagePeople = true;

  const byManager = req.user.role === 'manager';
  if (byManager) {
    // Managers can only add employees, and they always join the manager's own team —
    // after the admin approves (until then the account can't log in)
    if (role !== 'employee') throw httpError(403, 'Managers can only add employees');
    reportsToId = req.user.id;
  } else {
    if (!['manager', 'employee'].includes(role)) {
      throw httpError(400, 'Role must be manager or employee');
    }
    if (req.body.canManagePeople !== undefined) {
      if (role !== 'manager') throw httpError(400, 'canManagePeople is only for managers');
      canManagePeople = parseSwitch(req.body.canManagePeople);
    }
    if (reportsToId !== null) { // null = directly under the admin
      reportsToId = parseId(reportsToId, 'reportsToId');
      await assertActiveManager(reportsToId);
    }
  }

  await assertEmailFree(email);

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        name,
        email,
        passwordHash,
        role,
        position,
        reportsToId,
        canManagePeople,
        jobRoleId: jobRole?.id ?? null,
        createdById: req.user.id,
        ...(byManager && { isApproved: false, isActive: false }),
      },
      select: userSelect,
    });
    if (byManager) {
      await notify(await adminIds(tx), {
        type: 'user_approval',
        message: `${req.user.name} asked to add ${name}${position ? ` (${position})` : ''} to their team. Approve or decline it in People.`,
      }, tx);
    }
    return created;
  });
  res.status(201).json({
    user,
    ...(byManager && { message: `${name} was sent to the admin for approval. They can log in once it's approved.` }),
  });
};

// ---------- POST /api/users/:id/approve  (admin) ----------
// A manager added this employee: let them in.
exports.approve = async (req, res) => {
  const target = await findPendingUser(req.params.id);
  const user = await prisma.$transaction(async (tx) => {
    const saved = await tx.user.update({ where: { id: target.id }, data: { isApproved: true, isActive: true }, select: userSelect });
    if (target.createdById) {
      await notify([target.createdById], {
        type: 'user_approval',
        message: `${req.user.name} approved ${target.name}. They can log in now.`,
      }, tx);
    }
    return saved;
  });
  res.json({ user, message: `${target.name} is approved and can log in now` });
};

// ---------- POST /api/users/:id/reject  (admin) ----------
// Decline the request: the account is removed (it was never used).
exports.reject = async (req, res) => {
  const target = await findPendingUser(req.params.id);
  await prisma.$transaction(async (tx) => {
    await tx.session.deleteMany({ where: { userId: target.id } });
    await tx.user.delete({ where: { id: target.id } });
    if (target.createdById) {
      await notify([target.createdById], {
        type: 'user_approval',
        message: `${req.user.name} declined adding ${target.name} to your team.`,
      }, tx);
    }
  });
  res.json({ message: `Request to add ${target.name} declined` });
};

async function findPendingUser(rawId) {
  const user = await prisma.user.findUnique({ where: { id: parseId(rawId) } });
  if (!user) throw httpError(404, 'User not found');
  if (user.isApproved) throw httpError(400, `${user.name} is already approved`);
  return user;
}

// ---------- PATCH /api/users/:id ----------
// Admin may change: name, email, jobRoleId (or position + role + canManagePeople), position, role, reportsToId, canManagePeople, isActive
// Manager may change (people below them): name, isActive, and jobRoleId for employees (to another role that only does tasks)
// When deactivating someone with open tasks, also send ONE of:
//   reassignTasksTo: <userId>  → move their open tasks to that person, then deactivate
//   keepTasks: true            → deactivate anyway, tasks stay with them
exports.update = async (req, res) => {
  const target = await findVisibleUser(req, parseId(req.params.id));
  const body = req.body || {};
  const isAdmin = req.user.role === 'admin';
  if (target.id !== req.user.id) assertManagesPeople(req);
  if (body.jobRoleId !== undefined && target.role === 'admin') throw httpError(400, "The admin's role can't be changed");
  if (body.jobRoleId !== undefined && !isAdmin && target.role !== 'employee') throw httpError(403, 'Only the admin can change the role of someone who leads a team');
  const jobRole = await applyJobRole(req);

  // 1. Only allowed fields
  const allowed = isAdmin
    ? ['name', 'email', 'jobRoleId', 'position', 'role', 'reportsToId', 'canManagePeople', 'isActive', 'reassignTasksTo', 'keepTasks']
    : ['name', 'jobRoleId', 'position', 'isActive', 'reassignTasksTo', 'keepTasks'];
  const notAllowed = Object.keys(body).filter((key) => !allowed.includes(key));
  if (notAllowed.length) {
    throw httpError(400, `You can't change: ${notAllowed.join(', ')}`);
  }
  if (Object.keys(body).length === 0) throw httpError(400, 'Nothing to update');

  // 2. Protect the admin account and yourself
  if (target.role === 'admin' && ('role' in body || 'isActive' in body)) {
    throw httpError(400, "The admin's role and active status can't be changed");
  }
  if (target.id === req.user.id && 'isActive' in body) {
    throw httpError(400, "You can't deactivate your own account");
  }
  if (!target.isApproved && ('isActive' in body || ('role' in body && body.role !== target.role))) {
    throw httpError(400, `${target.name} is waiting for the admin's approval. Approve or decline the request first.`);
  }

  // 3. Validate each field that was sent
  const data = {};
  if ('name' in body) data.name = validate.text(body.name, 'name', { required: true });
  if ('email' in body) {
    data.email = parseEmail(body.email);
    await assertEmailFree(data.email, target.id);
  }
  if ('position' in body) data.position = validate.text(body.position, 'position');
  // A title or permission set by hand no longer matches the named role
  if (jobRole) data.jobRoleId = jobRole.id;
  else if ('position' in body || 'role' in body || 'canManagePeople' in body) data.jobRoleId = null;
  if ('isActive' in body) {
    if (typeof body.isActive !== 'boolean') throw httpError(400, 'isActive must be true or false');
    data.isActive = body.isActive;
  }
  if ('role' in body) {
    if (!['manager', 'employee'].includes(body.role)) {
      throw httpError(400, 'Role must be manager or employee');
    }
    data.role = body.role;
  }

  // 4. Team rules (who reports to whom)
  const newRole = data.role || target.role;

  if ('canManagePeople' in body) {
    if (newRole !== 'manager') throw httpError(400, 'canManagePeople is only for managers');
    data.canManagePeople = parseSwitch(body.canManagePeople);
  } else if (newRole === 'employee' && target.role === 'manager') {
    data.canManagePeople = true; // back to the default, in case they become a manager again
  }

  if ('reportsToId' in body) {
    if (target.role === 'admin') throw httpError(400, "The admin doesn't report to anyone");
    if (body.reportsToId === null) {
      data.reportsToId = null; // directly under the admin
    } else {
      data.reportsToId = parseId(body.reportsToId, 'reportsToId');
      if (data.reportsToId === target.id) throw httpError(400, "A user can't report to themselves");
      await assertActiveManager(data.reportsToId);
      // No loops: your boss can't be someone below you
      if ((await idsBelow(target.id)).includes(data.reportsToId)) {
        throw httpError(400, `That person is below ${target.name}, so ${target.name} can't report to them`);
      }
    }
  }

  // A manager with a team can't be demoted or deactivated — move the team first
  const demoting = target.role === 'manager' && newRole !== 'manager';
  const deactivating = target.isActive && data.isActive === false;
  if (target.role === 'manager' && (demoting || deactivating)) {
    const teamSize = await prisma.user.count({
      where: { reportsToId: target.id, ...(demoting ? {} : { isActive: true }) },
    });
    if (teamSize > 0) {
      throw httpError(400, `Move this manager's ${teamSize} team member(s) to another manager first`);
    }
  }

  // 5. Open tasks warning: deactivating someone who still has work needs a decision
  const wantsReassign = body.reassignTasksTo !== undefined && body.reassignTasksTo !== null;
  if ((wantsReassign || 'keepTasks' in body) && !deactivating) {
    throw httpError(400, 'reassignTasksTo / keepTasks are only used when deactivating a user');
  }
  if (wantsReassign && body.keepTasks === true) {
    throw httpError(400, 'Choose either reassignTasksTo or keepTasks, not both');
  }
  let newAssignee = null;
  if (deactivating) {
    const openTasks = await prisma.task.findMany({
      where: { assignedToId: target.id, ...OPEN },
      select: openTaskSelect,
      orderBy: { deadline: 'asc' },
    });
    if (openTasks.length > 0 && !wantsReassign && body.keepTasks !== true) {
      throw httpError(409, `${target.name} still has ${openTasks.length} unfinished task(s). ` +
        'Reassign them (reassignTasksTo) or confirm keeping them (keepTasks: true).', {
        code: 'OPEN_TASKS',
        openTasks,
      });
    }
    if (wantsReassign) {
      const toId = parseId(body.reassignTasksTo, 'reassignTasksTo');
      if (toId === target.id) throw httpError(400, "Tasks can't be reassigned to the same person");
      newAssignee = await assertAssignable(req.user, toId);
    }
  }

  // 6. Save everything together. When deactivating: move tasks (if chosen) and end open sessions.
  let reassigned = 0;
  const user = await prisma.$transaction(async (tx) => {
    if (newAssignee) {
      reassigned = await reassignOpenTasks(tx, { from: target, to: newAssignee, by: req.user });
    }
    const saved = await tx.user.update({ where: { id: target.id }, data, select: userSelect });
    if (deactivating) {
      await tx.session.updateMany({
        where: { userId: target.id, logoutAt: null },
        data: { logoutAt: new Date(), logoutType: 'auto' },
      });
    }
    return saved;
  });
  res.json({ user, ...(newAssignee && { reassignedTasks: reassigned, reassignedTo: newAssignee.name }) });
};

// ---------- GET /api/users/:id/deactivation-check ----------
// For the frontend's warning dialog BEFORE deactivating: open tasks, blockers, who can take the tasks
exports.deactivationCheck = async (req, res) => {
  const target = await findVisibleUser(req, parseId(req.params.id));

  const blockers = [];
  if (target.role === 'admin') blockers.push("The admin account can't be deactivated");
  if (target.id === req.user.id) blockers.push("You can't deactivate your own account");
  if (!target.isApproved) blockers.push("This user is still waiting for the admin's approval");
  else if (!target.isActive) blockers.push('This user is already deactivated');
  if (target.role === 'manager') {
    const team = await prisma.user.count({ where: { reportsToId: target.id, isActive: true } });
    if (team > 0) blockers.push(`Move this manager's ${team} team member(s) to another manager first`);
  }

  const [openTasks, reassignOptions] = await Promise.all([
    prisma.task.findMany({
      where: { assignedToId: target.id, ...OPEN },
      select: openTaskSelect,
      orderBy: { deadline: 'asc' },
    }),
    prisma.user.findMany({
      where: await assignableWhere(req.user, target.id),
      select: { id: true, name: true, role: true, position: true, reportsToId: true },
      orderBy: { name: 'asc' },
    }),
  ]);

  // Same-team people first in the dropdown — the most likely choice
  const teamId = target.reportsToId;
  reassignOptions.sort((a, b) => (b.reportsToId === teamId && teamId !== null) - (a.reportsToId === teamId && teamId !== null));

  res.json({
    user: { id: target.id, name: target.name, role: target.role },
    canDeactivate: blockers.length === 0,
    blockers,
    openTasks,
    warning: openTasks.length
      ? `${target.name} has ${openTasks.length} unfinished task(s). Reassign them or keep them assigned.`
      : null,
    reassignOptions,
  });
};

// ---------- POST /api/users/:id/reassign-tasks ----------
// Move a user's open tasks to someone else at any time (e.g. going on leave).
// Body: { toUserId, taskIds? }  — without taskIds, ALL their open tasks are moved.
exports.reassignTasks = async (req, res) => {
  const from = await findVisibleUser(req, parseId(req.params.id));
  if (from.id === req.user.id) throw httpError(400, "You can't reassign your own tasks here");
  if (req.body.toUserId == null) throw httpError(400, 'toUserId is required');
  const toId = parseId(req.body.toUserId, 'toUserId');
  if (toId === from.id) throw httpError(400, "Tasks can't be reassigned to the same person");

  let taskIds;
  if (req.body.taskIds !== undefined) {
    if (!Array.isArray(req.body.taskIds) || req.body.taskIds.length === 0) {
      throw httpError(400, 'taskIds must be a non-empty list of task ids');
    }
    taskIds = [...new Set(req.body.taskIds.map((id) => parseId(id, 'task id')))];
  }
  const to = await assertAssignable(req.user, toId);

  const count = await prisma.$transaction((tx) =>
    reassignOpenTasks(tx, { from, to, by: req.user, taskIds, notifyFrom: true }));
  if (count === 0) throw httpError(400, `${from.name} has no unfinished tasks to reassign`);
  res.json({ message: `Moved ${count} task(s) from ${from.name} to ${to.name}`, reassignedTasks: count });
};

// ---------- POST /api/users/:id/reset-password ----------
// For when someone forgets their password. Body: { newPassword }
exports.resetPassword = async (req, res) => {
  assertManagesPeople(req);
  const target = await findVisibleUser(req, parseId(req.params.id));
  if (target.id === req.user.id) {
    throw httpError(400, 'Use /api/auth/change-password for your own account');
  }

  const newPassword = validate.password(req.body.newPassword, 'New password');

  // New password + log them out everywhere (whoever knew the old password is locked out)
  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.$transaction([
    prisma.user.update({ where: { id: target.id }, data: { passwordHash } }),
    prisma.session.updateMany({
      where: { userId: target.id, logoutAt: null },
      data: { logoutAt: new Date(), logoutType: 'auto' },
    }),
  ]);
  res.json({ message: `Password reset for ${target.name}. They were logged out everywhere.` });
};
