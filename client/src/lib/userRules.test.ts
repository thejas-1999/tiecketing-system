import { describe, expect, it } from 'vitest'
import { makeUser } from '../test/utils'
import { buildTree, checkEmail, checkPassword, generatePassword, idsBelow, initials, userActions } from './userRules'

const admin = makeUser({ id: 1, role: 'admin' })
const manager = makeUser({ id: 2, role: 'manager' })
const teamEmployee = makeUser({ id: 3, role: 'employee', reportsToId: 2 })
const deepEmployee = makeUser({ id: 4, role: 'employee', reportsToId: 9 }) // below a manager below me
const teamLead = makeUser({ id: 2, role: 'manager', canManagePeople: false })

describe('userActions (mirror of the server rules)', () => {
  it('admin can do everything to an active employee', () => {
    expect(userActions(admin, teamEmployee)).toEqual({
      edit: true, editEmail: true, editRoleManager: true, resetPassword: true, moveTasks: true, deactivate: true, reactivate: false, approve: false,
    })
  })

  it('nobody can deactivate the admin account or themselves', () => {
    expect(userActions(admin, admin).deactivate).toBe(false)
    expect(userActions(admin, admin).resetPassword).toBe(false) // own password: change-password instead
    expect(userActions(admin, admin).editRoleManager).toBe(false) // the admin stays admin
    expect(userActions(admin, admin).editEmail).toBe(true) // …but may change their own email
    expect(userActions(admin, admin).edit).toBe(true) // and name / job title
  })

  it('a deactivated person can be reactivated, not deactivated again', () => {
    const a = userActions(admin, { ...teamEmployee, isActive: false })
    expect(a.deactivate).toBe(false)
    expect(a.reactivate).toBe(true)
    expect(a.moveTasks).toBe(true) // e.g. tasks kept with them earlier
  })

  it('manager: people below them at any level, never themselves or the admin-only fields', () => {
    expect(userActions(manager, teamEmployee)).toMatchObject({ edit: true, editEmail: false, editRoleManager: false, deactivate: true })
    expect(userActions(manager, deepEmployee)).toMatchObject({ edit: true, deactivate: true, resetPassword: true })
    expect(Object.values(userActions(manager, manager)).some(Boolean)).toBe(false)
  })

  it('manager without "Can manage people" (Team Lead): may only move tasks', () => {
    expect(userActions(teamLead, teamEmployee)).toEqual({
      edit: false, editEmail: false, editRoleManager: false, resetPassword: false, moveTasks: true, deactivate: false, reactivate: false, approve: false,
    })
  })
})

describe('organisation tree', () => {
  const ravi = makeUser({ id: 10, name: 'Ravi', reportsToId: null })
  const anu = makeUser({ id: 11, name: 'Anu', reportsToId: 10 })
  const emp = makeUser({ id: 12, name: 'Emp', role: 'employee', reportsToId: 11 })
  const solo = makeUser({ id: 13, name: 'Solo', role: 'employee', reportsToId: null })

  it('nests every level under me and counts everyone below', () => {
    const root = buildTree(admin, [solo, emp, anu, ravi, admin])
    expect(root.below).toBe(4)
    expect(root.children.map((c) => c.user.name)).toEqual(['Ravi', 'Solo']) // people with a team first
    expect(root.children[0].children[0].children[0].user.name).toBe('Emp')
  })

  it("someone whose boss isn't in the list still shows", () => {
    expect(buildTree(admin, [emp]).children[0].user.name).toBe('Emp')
  })

  it('idsBelow finds every level', () => {
    expect([...idsBelow(10, [ravi, anu, emp, solo])]).toEqual([11, 12])
  })
})

describe('form checks', () => {
  it('email', () => {
    expect(checkEmail('')).toBe('Email is required')
    expect(checkEmail('priya@')).toMatch(/valid email/)
    expect(checkEmail(' priya@company.local ')).toBeUndefined()
  })

  it('password: 8+ characters, at most 72 bytes (emoji count as 4)', () => {
    expect(checkPassword('short')).toBe('At least 8 characters')
    expect(checkPassword('Good@Pass1')).toBeUndefined()
    expect(checkPassword('😀'.repeat(19))).toMatch(/Too long/) // 19 × 4 = 76 bytes
  })

  it('generated passwords are strong and differ each time', () => {
    const a = generatePassword()
    expect(a).toHaveLength(12)
    expect(a).toMatch(/[a-z]/)
    expect(a).toMatch(/[A-Z]/)
    expect(a).toMatch(/[2-9]/)
    expect(a).toMatch(/[!@#$%&*?]/)
    expect(a).not.toMatch(/[0O1lI]/)
    expect(generatePassword()).not.toBe(a)
  })

  it('initials', () => {
    expect(initials('Priya  Sharma')).toBe('PS')
    expect(initials('admin')).toBe('A')
  })
})
