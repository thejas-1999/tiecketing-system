import { describe, expect, it } from 'vitest'
import { makeUser } from '../test/utils'
import { checkEmail, checkPassword, generatePassword, initials, userActions } from './userRules'

const admin = makeUser({ id: 1, role: 'admin' })
const manager = makeUser({ id: 2, role: 'manager' })
const teamEmployee = makeUser({ id: 3, role: 'employee', reportsToId: 2 })
const otherEmployee = makeUser({ id: 4, role: 'employee', reportsToId: 9 })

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

  it('manager: own team only, never the admin-only fields', () => {
    expect(userActions(manager, teamEmployee)).toMatchObject({ edit: true, editEmail: false, editRoleManager: false, deactivate: true })
    expect(Object.values(userActions(manager, otherEmployee)).some(Boolean)).toBe(false)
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
