// Who is below whom. Everyone has one direct boss (reports_to), with any number of levels:
//   Admin → Senior Manager → Manager → Team Lead → Employee
// "Team" of a manager = everyone below them, at every level.
const prisma = require('./prisma');

// Ids of everyone below this user (not including the user). An office has few enough people
// to read the whole tree at once. `seen` makes it safe even if the data ever contained a loop.
async function idsBelow(userId, db = prisma) {
  const people = await db.user.findMany({
    where: { reportsToId: { not: null } },
    select: { id: true, reportsToId: true },
  });
  const childrenOf = new Map();
  for (const p of people) {
    if (!childrenOf.has(p.reportsToId)) childrenOf.set(p.reportsToId, []);
    childrenOf.get(p.reportsToId).push(p.id);
  }
  const seen = new Set([userId]);
  const queue = [userId];
  while (queue.length) {
    for (const id of childrenOf.get(queue.shift()) || []) {
      if (!seen.has(id)) { seen.add(id); queue.push(id); }
    }
  }
  seen.delete(userId);
  return [...seen];
}

// The same for the logged-in person (req.user), worked out once per request
function teamIds(user) {
  user.teamIdsPromise ??= idsBelow(user.id);
  return user.teamIdsPromise;
}

module.exports = { idsBelow, teamIds };
