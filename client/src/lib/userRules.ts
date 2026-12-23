// What the logged-in person may do to someone on the Users page — the same rules the server
// enforces, used here only to decide which buttons to show.
import type { RoleAccess, User } from '../types'

export interface UserActions {
  edit: boolean
  editEmail: boolean // admin only — on any account, including their own
  editRoleManager: boolean // admin only — never on the admin account (it must stay admin)
  resetPassword: boolean
  moveTasks: boolean
  deactivate: boolean
  reactivate: boolean
  approve: boolean // admin only — someone a manager added, waiting for approval
}

// Add people, edit them, deactivate them, reset passwords: the admin, and managers whose
// "Can manage people" switch is on. (Without it a manager, e.g. a Team Lead, only handles tasks.)
export const canManagePeople = (me: User) =>
  me.role === 'admin' || (me.role === 'manager' && me.canManagePeople !== false)

// What a role may do, in plain words
export const ACCESS_INFO: Record<RoleAccess, { label: string; hint: string }> = {
  staff: { label: 'Does tasks', hint: 'Gets tasks, starts them and completes them.' },
  lead: { label: 'Leads a team', hint: 'Also gives tasks to the people under them and sees their reports.' },
  head: { label: 'Leads a team and manages people', hint: 'Also adds people, edits or deactivates them, and resets passwords.' },
}

export interface TreeNode { user: User; children: TreeNode[]; below: number }

// The organisation as a tree with `me` at the top. People whose boss isn't in the list
// (nobody, or someone we can't see) hang directly under the top.
export function buildTree(me: User, users: User[]): TreeNode {
  const people = users.filter((u) => u.id !== me.id)
  const known = new Set(people.map((u) => u.id))
  const childrenOf = (id: number, seen: Set<number>): TreeNode[] =>
    people
      .filter((u) => !seen.has(u.id) && (u.reportsToId !== null && known.has(u.reportsToId) ? u.reportsToId : me.id) === id)
      .map((u) => node(u, new Set([...seen, u.id])))
      // people with a team first, then by name
      .sort((a, b) => Number(b.below > 0) - Number(a.below > 0) || a.user.name.localeCompare(b.user.name))
  const node = (user: User, seen: Set<number>): TreeNode => {
    const children = childrenOf(user.id, seen)
    return { user, children, below: children.reduce((n, c) => n + 1 + c.below, 0) }
  }
  return node(me, new Set([me.id]))
}

// Everyone below a person — they can't be that person's boss (it would make a loop)
export function idsBelow(id: number, users: Pick<User, 'id' | 'reportsToId'>[]): Set<number> {
  const found = new Set<number>()
  const queue = [id]
  while (queue.length) {
    const boss = queue.shift()
    for (const u of users) {
      if (u.reportsToId === boss && !found.has(u.id) && u.id !== id) { found.add(u.id); queue.push(u.id) }
    }
  }
  return found
}

export function userActions(me: User, target: User): UserActions {
  const self = me.id === target.id
  const isAdmin = me.role === 'admin'
  // The server only shows managers the people below them (any level), so everyone else on the
  // page is in scope — never themselves
  const inScope = isAdmin || (me.role === 'manager' && !self)
  const people = inScope && canManagePeople(me)
  const protectedAccount = target.role === 'admin' || self
  const pending = target.isApproved === false // added by a manager, not approved yet

  return {
    edit: people,
    editEmail: isAdmin,
    editRoleManager: isAdmin && target.role !== 'admin',
    resetPassword: people && !self,
    moveTasks: inScope && !self, // task work, so no switch needed
    deactivate: people && !protectedAccount && target.isActive,
    reactivate: people && !protectedAccount && !target.isActive && !pending,
    approve: isAdmin && pending,
  }
}

export const initials = (name: string) =>
  name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()

// Same limits as the server (lib/validate.js)
export const LIMITS = { name: 100, email: 191, position: 100 } as const
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function checkEmail(email: string): string | undefined {
  const e = email.trim()
  if (!e) return 'Email is required'
  if (!EMAIL_RE.test(e)) return 'Enter a valid email, e.g. name@company.local'
  if (e.length > LIMITS.email) return 'Email is too long'
}

// bcrypt (the password scrambler) only reads the first 72 bytes — the server rejects longer ones
export function checkPassword(pw: string): string | undefined {
  if (pw.length < 8) return 'At least 8 characters'
  if (new TextEncoder().encode(pw).length > 72) return 'Too long (72 bytes max)'
}

// A strong password that's easy to read out loud or type: no 0/O, 1/l/I look-alikes
const CHARS = {
  lower: 'abcdefghijkmnpqrstuvwxyz',
  upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  digit: '23456789',
  symbol: '!@#$%&*?',
}
export function generatePassword(length = 12): string {
  const pick = (set: string) => set[crypto.getRandomValues(new Uint32Array(1))[0] % set.length]
  const all = Object.values(CHARS).join('')
  // one of each kind, the rest random, then shuffle
  const chars = [pick(CHARS.lower), pick(CHARS.upper), pick(CHARS.digit), pick(CHARS.symbol)]
  while (chars.length < length) chars.push(pick(all))
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}
