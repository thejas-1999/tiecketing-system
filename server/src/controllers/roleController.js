const prisma = require('../lib/prisma');
const httpError = require('../lib/httpError');
const validate = require('../lib/validate');
const { ACCESS, userFields } = require('../lib/jobRoles');

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'Invalid id');
  return id;
}
const parseName = (value) => validate.text(value, 'name', { required: true });
function parseAccess(value) {
  if (!ACCESS.includes(value)) throw httpError(400, `access must be one of: ${ACCESS.join(', ')}`);
  return value;
}
async function assertNameFree(name, exceptId) {
  const existing = await prisma.jobRole.findUnique({ where: { name } });
  if (existing && existing.id !== exceptId) throw httpError(409, `There is already a role called "${existing.name}"`);
}
async function findRole(rawId) {
  const role = await prisma.jobRole.findUnique({ where: { id: parseId(rawId) } });
  if (!role) throw httpError(404, 'Role not found');
  return role;
}

// ---------- GET /api/roles ----------  admin + managers (managers choose one when adding someone)
exports.list = async (req, res) => {
  const roles = await prisma.jobRole.findMany({
    include: { _count: { select: { users: true } } },
    orderBy: { name: 'asc' },
  });
  res.json({
    roles: roles.map(({ id, name, access, _count }) => ({
      id, name, access, ...(req.user.role === 'admin' && { people: _count.users }),
    })),
  });
};

// ---------- POST /api/roles ----------  { name, access }
exports.create = async (req, res) => {
  const name = parseName(req.body.name);
  const access = parseAccess(req.body.access);
  await assertNameFree(name);
  const role = await prisma.jobRole.create({ data: { name, access } });
  res.status(201).json({ role });
};

// ---------- PATCH /api/roles/:id ----------  { name?, access? } — applies to everyone who has the role
exports.update = async (req, res) => {
  const current = await findRole(req.params.id);
  const data = {};
  if (req.body.name !== undefined) data.name = parseName(req.body.name);
  if (req.body.access !== undefined) data.access = parseAccess(req.body.access);
  if (Object.keys(data).length === 0) throw httpError(400, 'Nothing to update');
  if (data.name) await assertNameFree(data.name, current.id);

  const role = await prisma.$transaction(async (tx) => {
    // People with a team can't become "does tasks" — the team would have nobody above it
    if (data.access === 'staff' && current.access !== 'staff') {
      const leaders = await tx.user.findMany({
        where: { jobRoleId: current.id, teamMembers: { some: {} } }, select: { name: true }, orderBy: { name: 'asc' },
      });
      if (leaders.length > 0) {
        throw httpError(400, `${leaders.map((u) => u.name).join(', ')} still ${leaders.length === 1 ? 'has' : 'have'} people reporting to them. Move those people first.`);
      }
    }
    const saved = await tx.jobRole.update({ where: { id: current.id }, data });
    await tx.user.updateMany({ where: { jobRoleId: saved.id }, data: userFields(saved) });
    return saved;
  });
  res.json({ role });
};

// ---------- DELETE /api/roles/:id ----------  only when nobody has it
exports.remove = async (req, res) => {
  const role = await findRole(req.params.id);
  const people = await prisma.user.count({ where: { jobRoleId: role.id } });
  if (people > 0) throw httpError(400, `${people} ${people === 1 ? 'person has' : 'people have'} the role "${role.name}". Give them another role first.`);
  await prisma.jobRole.delete({ where: { id: role.id } });
  res.json({ message: `Role "${role.name}" deleted` });
};
