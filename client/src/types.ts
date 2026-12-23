// Shapes of the data the API sends back. Dates arrive as ISO strings (UTC).

export type Role = 'admin' | 'manager' | 'employee'
export type TaskStatus = 'pending' | 'in_progress' | 'completed'
export type Priority = 'low' | 'medium' | 'high'

export interface User {
  id: number
  name: string
  email: string
  role: Role
  position: string | null // the name of their role, e.g. "System Head"
  jobRoleId?: number | null
  isActive: boolean
  isApproved?: boolean // false = added by a manager, waiting for the admin's approval
  canManagePeople?: boolean // managers: may add / edit / deactivate people (false = tasks only, e.g. a Team Lead)
  reportsToId: number | null
  reportsTo?: { id: number; name: string } | null
  createdAt: string
  updatedAt: string
}

// A role the admin named, and what it may do: staff = does tasks · lead = leads a team ·
// head = leads a team and manages people
export type RoleAccess = 'staff' | 'lead' | 'head'
export interface JobRole { id: number; name: string; access: RoleAccess; people?: number }

export interface PersonBrief {
  id: number
  name: string
  role?: Role
  position?: string | null
  isActive?: boolean
}

export interface TaskBrief {
  id: number
  title: string
  priority: Priority
  status: TaskStatus
  deadline: string
  assignedTo: { id: number; name: string }
}

export interface Task {
  id: number
  title: string
  description: string | null
  priority: Priority
  status: TaskStatus
  deadline: string
  assignedToId: number
  assignedById: number
  startedAt: string | null
  completedAt: string | null
  overdueNotified: boolean
  createdAt: string
  updatedAt: string
  assignedTo: { id: number; name: string; position: string | null; reportsToId: number | null }
  assignedBy: { id: number; name: string }
  delegatedById?: number | null
  delegatedBy?: { id: number; name: string } | null // the last manager who passed it on
  handovers?: { id: number; fromId: number; toId: number; from: { id: number; name: string } }[] // everyone who passed it on, in order
  isOverdue: boolean // deadline passed and not completed
  // Given to several people: everyone else's copy. taskId and status only where you may open that copy.
  others?: { name: string; taskId: number | null; status: TaskStatus | null }[]
}

export interface Dashboard {
  role: Role
  today: string
  weekStart: string
  tasks: {
    total: number
    pending: number
    inProgress: number
    completed: number
    overdue: number
    dueToday: number
    dueThisWeek: number
    completedToday: number
    completedThisWeek: number
  }
  upcoming: TaskBrief[]
  overdueTasks: TaskBrief[]
  unreadNotifications: number
  people?: {
    managers?: number
    employees?: number
    deactivated?: number
    teamSize?: number
    pendingApproval?: number
    onlineNow: number
  }
  workload?: {
    user: PersonBrief
    online: boolean
    open: number
    inProgress: number
    overdue: number
    completedThisWeek: number
  }[]
}

export type NotificationType = 'task_assigned' | 'task_overdue' | 'task_completed' | 'task_updated' | 'task_unassigned' | 'employee_idle' | 'user_approval'

export interface AppNotification {
  id: number
  type: NotificationType
  message: string
  isRead: boolean
  createdAt: string
  taskId: number | null
  task: { id: number; title: string; status: TaskStatus; deadline: string } | null
}

export interface OpenTask {
  id: number
  title: string
  status: TaskStatus
  priority: Priority
  deadline: string
}

// GET /users/:id/deactivation-check — powers the warning dialog and "Move open tasks"
export interface DeactivationCheck {
  user: { id: number; name: string; role: Role }
  canDeactivate: boolean
  blockers: string[]
  openTasks: OpenTask[]
  warning: string | null
  reassignOptions: (PersonBrief & { reportsToId: number | null })[]
}

// GET /users/availability — who has no unfinished tasks
export interface Availability {
  id: number
  name: string
  role: Role
  position: string | null
  reportsTo: { id: number; name: string } | null
  free: boolean
  openTasks: number
  overdueTasks: number
  nextDeadline: string | null
  freeSince: string | null
  freeMinutes: number | null
  onlineMinutesWhileFree: number | null
  onlineCountedFrom: string | null
  online: boolean
  lastCompletedTask: { id: number; title: string; completedAt: string } | null
}

// ---------- People in reports ----------
export interface PersonRef { id: number; name: string; role: Role; position: string | null; isActive: boolean }

// ---------- Reports ----------
export interface TaskStats {
  assigned: number
  completed: number
  completedOnTime: number
  completedLate: number
  onTimeRate: number | null
  avgCompletionHours: number | null
  openNow: number
  overdueNow: number
}
// How tasks due in one day / week / month / year turned out. score = % finished on time (null = no results yet)
export type TrendPeriod = 'day' | 'week' | 'month' | 'year'
export interface TrendRow { from: string; to: string; total: number; onTime: number; late: number; overdue: number; open: number; score: number | null }

export type TaskResult = 'on_time' | 'late' | 'overdue' | 'open'
