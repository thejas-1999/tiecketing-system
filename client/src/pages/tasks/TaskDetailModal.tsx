import type { ReactNode } from 'react'
import { Modal } from '../../components/Modal'
import { Button, SelectField } from '../../components/ui'
import { formatDateTime, relativeTime, STATUS_LABEL } from '../../lib/format'
import { canManageTask, nextStepFor, STEP_LABEL } from '../../lib/taskRules'
import type { Task, TaskStatus, User } from '../../types'
import { OverdueBadge, PriorityBadge, StatusBadge } from './TaskBadges'

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children}</dd>
    </div>
  )
}

export default function TaskDetailModal({ task, user, busy, onClose, onStatus, onEdit, onDelete }: {
  task: Task
  user: User
  busy: boolean
  onClose: () => void
  onStatus: (status: TaskStatus) => void
  onEdit: () => void
  onDelete: () => void
}) {
  const manage = canManageTask(user, task)
  const step = nextStepFor(user, task)

  return (
    <Modal
      open
      size="lg"
      title={task.title}
      onClose={onClose}
      footer={
        <>
          {manage && <Button variant="ghost" className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 sm:mr-auto" onClick={onDelete}>Delete</Button>}
          {manage && <Button variant="secondary" onClick={onEdit}>Edit</Button>}
          {step && <Button onClick={() => onStatus(step)} loading={busy}>{STEP_LABEL[step]}</Button>}
          {!manage && !step && <Button variant="secondary" onClick={onClose}>Close</Button>}
        </>
      }
    >
      <div className="flex flex-wrap gap-1.5">
        <StatusBadge status={task.status} />
        <PriorityBadge priority={task.priority} />
        {task.isOverdue && <OverdueBadge />}
      </div>

      <div className="mt-4 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
        {task.description || <span className="text-slate-400">No description.</span>}
      </div>

      <dl className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Detail label="Deadline">
          <span className={task.isOverdue ? 'font-medium text-rose-600' : undefined}>{formatDateTime(task.deadline)}</span>
          {task.status !== 'completed' && <span className="ml-1 text-xs text-slate-500">({relativeTime(task.deadline)})</span>}
        </Detail>
        <Detail label="Assigned to">{task.assignedTo.name}{task.assignedTo.position && <span className="text-slate-500"> · {task.assignedTo.position}</span>}</Detail>
        <Detail label="Assigned by">{task.assignedBy.name}</Detail>
        <Detail label="Created">{formatDateTime(task.createdAt)}</Detail>
        <Detail label="Started">{formatDateTime(task.startedAt)}</Detail>
        <Detail label="Completed">
          {formatDateTime(task.completedAt)}
          {task.completedAt && (
            <span className={`ml-1 text-xs ${task.completedAt <= task.deadline ? 'text-emerald-600' : 'text-rose-600'}`}>
              ({task.completedAt <= task.deadline ? 'on time' : 'late'})
            </span>
          )}
        </Detail>
      </dl>

      {manage && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <SelectField
            id="task-status" label="Status (you assigned this task, so you can set any status)"
            value={task.status} disabled={busy}
            onChange={(e) => onStatus(e.target.value as TaskStatus)}
          >
            {(['pending', 'in_progress', 'completed'] as const).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </SelectField>
        </div>
      )}
    </Modal>
  )
}
