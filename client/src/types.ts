// Shapes of the data the API sends back. Dates arrive as ISO strings (UTC).

export type Role = 'admin' | 'manager' | 'employee'
export type TaskStatus = 'pending' | 'in_progress' | 'completed'
export type Priority = 'low' | 'medium' | 'high'

export interface User {
  id: number
  name: string
  email: string
  role: Role
  position: string | null
  isActive: boolean
  reportsToId: number | null
  reportsTo?: { id: number; name: string } | null
  createdAt: string
  updatedAt: string
}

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
  isOverdue: boolean // deadline passed and not completed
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
  myAttendance: { todayMinutes: number; weekMinutes: number; daysPresentThisWeek: number }
  people?: {
    managers?: number
    employees?: number
    deactivated?: number
    teamSize?: number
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

export type NotificationType = 'task_assigned' | 'task_overdue' | 'task_completed' | 'task_updated' | 'task_unassigned' | 'employee_idle'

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

// ---------- Attendance ----------
export interface PersonRef { id: number; name: string; role: Role; position: string | null; isActive: boolean }

export interface OnlinePerson extends PersonRef {
  online: boolean
  onlineSince: string | null
  lastActiveAt: string | null // null = never logged in
}

export interface AttendanceDay {
  date: string // IST day "YYYY-MM-DD"
  firstLogin: string
  lastLogout: string | null // null = still working
  workedMinutes: number
  sessions: number
}

export interface AttendanceRow {
  user: PersonRef
  online: boolean
  daysPresent: number
  totalMinutes: number
  days: AttendanceDay[]
}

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
export type TaskResult = 'on_time' | 'late' | 'overdue' | 'open'
