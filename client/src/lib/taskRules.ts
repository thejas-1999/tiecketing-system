// The same permission rules the server enforces — used to decide which buttons to show.
// (The server still checks everything; this only keeps the screen honest.)
import type { Task, TaskStatus, User } from '../types'

// Create tasks: admin and managers
export const canCreateTasks = (user: User) => user.role !== 'employee'

// Edit / delete / set any status: the admin, or the manager who assigned it
export const canManageTask = (user: User, task: Task) =>
  user.role === 'admin' || (user.role === 'manager' && task.assignedById === user.id)

// A manager passes a task they were GIVEN (e.g. by the admin) to someone below them, moves it, or takes it back
export const hasPassedOn = (user: User, task: Task) =>
  task.delegatedById === user.id || !!task.handovers?.some((h) => h.fromId === user.id)

export const canPassOn = (user: User, task: Task) =>
  user.role === 'manager' && task.status !== 'completed' &&
  ((task.assignedToId === user.id && task.assignedById !== user.id) || hasPassedOn(user, task))

// The one step forward the assignee may take
const NEXT: Partial<Record<TaskStatus, TaskStatus>> = { pending: 'in_progress', in_progress: 'completed' }

export function nextStepFor(user: User, task: Task): TaskStatus | null {
  if (task.assignedToId !== user.id) return null
  return NEXT[task.status] ?? null
}

export const STEP_LABEL: Record<TaskStatus, string> = {
  pending: 'Move to pending',
  in_progress: 'Start',
  completed: 'Mark complete',
}
