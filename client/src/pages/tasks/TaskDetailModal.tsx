import { useState } from 'react'
import type { ReactNode } from 'react'
import { Modal } from '../../components/Modal'
import { Button, SelectField } from '../../components/ui'
import { formatDateTime, relativeTime, STATUS_LABEL } from '../../lib/format'
import { canManageTask, canPassOn, hasPassedOn, nextStepFor, STEP_LABEL } from '../../lib/taskRules'
import { useApi } from '../../lib/useApi'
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

export default function TaskDetailModal({ task, user, busy, onClose, onStatus, onEdit, onDelete, onPassOn, onOpen }: {
  task: Task
  user: User
  busy: boolean
  onClose: () => void
  onStatus: (status: TaskStatus) => void
  onEdit: () => void
  onDelete: () => void
  onPassOn?: (toUserId: number, toName: string) => void
  onOpen?: (taskId: number) => void // another person's copy
}) {
  const manage = canManageTask(user, task)
  const step = nextStepFor(user, task)
  const passOn = canPassOn(user, task) && !!onPassOn
  // Everyone active below me, other managers too — who I can pass the task to
  const team = useApi<{ users: User[] }>(passOn ? '/users?active=true' : null)
  const choices = (team.data?.users ?? []).filter((u) => u.id !== task.assignedToId && u.id !== user.id)
  const canTakeBack = hasPassedOn(user, task) && task.assignedToId !== user.id
  const [passTo, setPassTo] = useState('')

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
        {task.delegatedBy && <Detail label="Passed on by">{task.handovers?.length ? task.handovers.map((h) => h.from.name).join(' → ') : task.delegatedBy.name}</Detail>}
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

      {!!task.others?.length && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="text-sm font-medium text-slate-900">Also given to</p>
          <p className="mt-0.5 text-xs text-slate-500">Each person has their own copy and their own status.</p>
          <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
            {task.others.map((o, i) => (
              <li key={o.taskId ?? `p${i}`} className="flex items-center justify-between gap-3 text-sm text-slate-700">
                {o.taskId && onOpen
                  ? <button className="truncate text-indigo-600 hover:underline" onClick={() => onOpen(o.taskId!)}>{o.name}</button>
                  : <span className="truncate">{o.name}</span>}
                {o.status && <StatusBadge status={o.status} />}
              </li>
            ))}
          </ul>
        </div>
      )}

      {passOn && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <p className="text-sm font-medium text-slate-900">
            {task.assignedToId === user.id ? 'Pass this task to someone in your team' : 'Move this task or take it back'}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {task.assignedBy.name} stays as the person who gave it, and is told who is doing it.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <SelectField id="pass-to" aria-label="Pass to" value={passTo} disabled={busy} onChange={(e) => setPassTo(e.target.value)}>
                <option value="">{team.loading && !team.data ? 'Loading your team…' : choices.length || canTakeBack ? 'Choose a person…' : 'Nobody else in your team'}</option>
                {canTakeBack && <option value={user.id}>Take it back (I'll do it myself)</option>}
                {choices.map((u) => <option key={u.id} value={u.id}>{u.name}{u.position ? ` · ${u.position}` : ''}</option>)}
              </SelectField>
            </div>
            <Button
              variant="secondary" disabled={!passTo} loading={busy}
              onClick={() => {
                const id = Number(passTo)
                onPassOn?.(id, id === user.id ? 'you' : choices.find((u) => u.id === id)?.name ?? 'them')
                setPassTo('')
              }}
            >
              {Number(passTo) === user.id ? 'Take back' : 'Pass on'}
            </Button>
          </div>
        </div>
      )}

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
