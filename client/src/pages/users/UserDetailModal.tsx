import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui'
import { formatDate } from '../../lib/format'
import { useApi } from '../../lib/useApi'
import { userActions } from '../../lib/userRules'
import type { Task, User } from '../../types'
import { ActiveBadge, Avatar, RoleBadge } from './UserBits'

export type UserDialog = 'edit' | 'reset' | 'move' | 'deactivate' | 'reactivate' | 'approve' | 'reject'

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children}</dd>
    </div>
  )
}

export default function UserDetailModal({ me, user, onClose, onAction }: {
  me: User
  user: User
  onClose: () => void
  onAction: (dialog: UserDialog) => void
}) {
  const can = userActions(me, user)
  const self = me.id === user.id
  const pending = user.isApproved === false
  // Their workload at a glance (admin/managers can filter tasks by person)
  const tasks = useApi<{ tasks: Task[] }>(user.role === 'admin' ? null : `/tasks?assignedToId=${user.id}`)
  const open = tasks.data?.tasks.filter((t) => t.status !== 'completed') ?? []
  const overdue = open.filter((t) => t.isOverdue).length

  return (
    <Modal
      open
      title={user.name}
      onClose={onClose}
      footer={
        <>
          {can.approve && <Button variant="ghost" className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 sm:mr-auto" onClick={() => onAction('reject')}>Decline</Button>}
          {can.deactivate && <Button variant="ghost" className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 sm:mr-auto" onClick={() => onAction('deactivate')}>Deactivate</Button>}
          {can.reactivate && <Button variant="secondary" className="sm:mr-auto" onClick={() => onAction('reactivate')}>Reactivate</Button>}
          {can.moveTasks && open.length > 0 && <Button variant="secondary" onClick={() => onAction('move')}>Move open tasks</Button>}
          {can.resetPassword && <Button variant="secondary" onClick={() => onAction('reset')}>Reset password</Button>}
          {can.edit && <Button variant={can.approve ? 'secondary' : 'primary'} onClick={() => onAction('edit')}>Edit</Button>}
          {can.approve && <Button onClick={() => onAction('approve')}>Approve</Button>}
        </>
      }
    >
      <div className="flex items-center gap-4">
        <Avatar user={user} size="lg" />
        <div className="min-w-0">
          <p className="truncate text-sm text-slate-600">{user.email}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <RoleBadge role={user.role} />
            <ActiveBadge active={user.isActive} pending={pending} />
            {self && <span className="text-xs text-slate-500">(you)</span>}
          </div>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Detail label="Job title">{user.position || '—'}</Detail>
        {user.role !== 'admin' && <Detail label="Reports to">{user.reportsTo?.name ?? 'No manager (admin)'}</Detail>}
        {user.role === 'manager' && <Detail label="Can manage people">{user.canManagePeople === false ? 'No, tasks only' : 'Yes'}</Detail>}
        <Detail label="Added">{formatDate(user.createdAt)}</Detail>
        {user.role !== 'admin' && (
          <Detail label="Unfinished tasks">
            {tasks.data ? (
              <>
                {open.length}
                {overdue > 0 && <span className="ml-1 font-medium text-rose-600">({overdue} overdue)</span>}
                {tasks.data.tasks.length > 0 && (
                  <Link to={`/tasks?assignedToId=${user.id}`} className="ml-2 text-xs font-medium text-indigo-600 hover:text-indigo-500">View tasks →</Link>
                )}
              </>
            ) : '…'}
          </Detail>
        )}
      </dl>

      {pending && (
        <p className="mt-5 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          {can.approve
            ? 'A manager asked to add this person to their team. Approve to let them log in, or decline to remove the request.'
            : "Waiting for the admin's approval. They can log in once it's approved."}
        </p>
      )}
      {!user.isActive && !pending && (
        <p className="mt-5 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          Deactivated people can't log in and don't appear in "assign to" lists. Their history is kept.
        </p>
      )}
      {self && (
        <p className="mt-5 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">This is your own account. You can't deactivate yourself or reset your own password here.</p>
      )}
    </Modal>
  )
}
