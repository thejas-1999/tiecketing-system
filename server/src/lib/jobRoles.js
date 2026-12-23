// Roles the admin names freely ("System Head", "Team Lead", "Accountant"). Each has one of three
// kinds of access, and that decides the permission fields every other rule in the app uses:
//   staff → does tasks                         (role employee)
//   lead  → also gives tasks to people below   (role manager, can't manage people)
//   head  → also adds / edits people           (role manager, can manage people)
// users.position always holds the role's name, so lists and reports can show it directly.
const prisma = require('./prisma');
const httpError = require('./httpError');

const PERMISSIONS = {
  staff: { role: 'employee', canManagePeople: true }, // the switch means nothing for employees
  lead: { role: 'manager', canManagePeople: false },
  head: { role: 'manager', canManagePeople: true },
};

// What a user with this role gets
const userFields = (jobRole) => ({
  jobRoleId: jobRole.id,
  position: jobRole.name,
  ...PERMISSIONS[jobRole.access],
});

async function findJobRole(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'Choose a role');
  const jobRole = await prisma.jobRole.findUnique({ where: { id } });
  if (!jobRole) throw httpError(400, 'That role no longer exists. Choose another one.');
  return jobRole;
}

module.exports = { ACCESS: Object.keys(PERMISSIONS), userFields, findJobRole };
