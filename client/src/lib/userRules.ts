// What the logged-in person may do to someone on the Users page — the same rules the server
// enforces, used here only to decide which buttons to show.
import type { User } from '../types'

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

export function userActions(me: User, target: User): UserActions {
  const self = me.id === target.id
  const isAdmin = me.role === 'admin'
  // Managers only ever see their own team, but check anyway
  const inScope = isAdmin || target.reportsToId === me.id
  const protectedAccount = target.role === 'admin' || self
  const pending = target.isApproved === false // added by a manager, not approved yet

  return {
    edit: inScope,
    editEmail: isAdmin,
    editRoleManager: isAdmin && target.role !== 'admin',
    resetPassword: inScope && !self,
    moveTasks: inScope && !self,
    deactivate: inScope && !protectedAccount && target.isActive,
    reactivate: inScope && !protectedAccount && !target.isActive && !pending,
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
