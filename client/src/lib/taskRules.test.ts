import { describe, expect, it } from 'vitest'
import { makeUser } from '../test/utils'
import type { Task } from '../types'
import { canCreateTasks, canManageTask, nextStepFor } from './taskRules'

const task = (over: Partial<Task> = {}) =>
  ({ id: 1, assignedToId: 3, assignedById: 2, status: 'pending', ...over }) as Task

const admin = makeUser({ id: 1, role: 'admin' })
const manager = makeUser({ id: 2, role: 'manager' })
const otherManager = makeUser({ id: 9, role: 'manager' })
const employee = makeUser({ id: 3, role: 'employee' })

describe('task rules (mirror the server)', () => {
  it('only admin and managers create tasks', () => {
    expect(canCreateTasks(admin)).toBe(true)
    expect(canCreateTasks(manager)).toBe(true)
    expect(canCreateTasks(employee)).toBe(false)
  })

  it('admin manages any task; a manager only the ones they assigned', () => {
    expect(canManageTask(admin, task())).toBe(true)
    expect(canManageTask(manager, task())).toBe(true)
    expect(canManageTask(otherManager, task())).toBe(false)
    expect(canManageTask(employee, task())).toBe(false)
  })

  it('a former manager (now employee) cannot manage tasks they assigned', () => {
    expect(canManageTask(makeUser({ id: 2, role: 'employee' }), task())).toBe(false)
  })

  it('assignee moves one step forward only', () => {
    expect(nextStepFor(employee, task({ status: 'pending' }))).toBe('in_progress')
    expect(nextStepFor(employee, task({ status: 'in_progress' }))).toBe('completed')
    expect(nextStepFor(employee, task({ status: 'completed' }))).toBeNull()
  })

  it('nobody but the assignee gets the step button', () => {
    expect(nextStepFor(manager, task())).toBeNull()
  })
})
