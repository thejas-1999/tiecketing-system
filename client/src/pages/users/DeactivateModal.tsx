import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { Alert, Button, PageLoader, SelectField } from '../../components/ui'
import { api, ApiError, errorMessage } from '../../lib/api'
import { ROLE_LABEL } from '../../lib/format'
import { useToast } from '../../lib/toast'
import { useApi } from '../../lib/useApi'
import type { DeactivationCheck, User } from '../../types'
import OpenTaskList from './OpenTaskList'

// The warning before deactivating someone. Asks the server first what's in the way:
//  - blockers (admin account, yourself, a manager who still has a team) → explain, can't continue
//  - unfinished tasks → choose: move them to someone (default) or keep them assigned
export default function DeactivateModal({ user, onClose, onDone }: {
  user: User
  onClose: () => void
  onDone: () => void
}) {
  const toast = useToast()
  const check = useApi<DeactivationCheck>(`/users/${user.id}/deactivation-check`)
  const c = check.data
  const [choice, setChoice] = useState<'move' | 'keep' | null>(null) // null = not touched → default
  const [moveTo, setMoveTo] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const hasTasks = !!c && c.openTasks.length > 0
  const canMove = !!c && c.reassignOptions.length > 0
  const mode = choice ?? (canMove ? 'move' : 'keep')
  const target = moveTo || (c?.reassignOptions[0] ? String(c.reassignOptions[0].id) : '')

  async function deactivate() {
    setSaving(true)
    setError(null)
    const body: Record<string, unknown> = { isActive: false }
    if (hasTasks) {
      if (mode === 'move') body.reassignTasksTo = Number(target)
      else body.keepTasks = true
    }
    try {
      const res = await api.patch<{ reassignedTasks?: number; reassignedTo?: string }>(`/users/${user.id}`, body)
      toast.show(res.reassignedTasks
        ? `${user.name} was deactivated. ${res.reassignedTasks} task(s) moved to ${res.reassignedTo}.`
        : `${user.name} was deactivated.`)
      onDone()
      onClose()
    } catch (err) {
      if (err instanceof ApiError && err.details.code === 'OPEN_TASKS') {
        // A task was assigned to them while this dialog was open — show the up-to-date list
        setError('New tasks were given to them a moment ago. Check the list below and confirm again.')
        check.reload()
      } else {
        setError(errorMessage(err))
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={`Deactivate ${user.name}?`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>{c && !c.canDeactivate ? 'Close' : 'Cancel'}</Button>
          {c?.canDeactivate && (
            <Button variant="danger" onClick={deactivate} loading={saving} disabled={hasTasks && mode === 'move' && !target}>
              {hasTasks && mode === 'move' ? `Move ${c.openTasks.length} task(s) & deactivate` : 'Deactivate'}
            </Button>
          )}
        </>
      }
    >
      {check.error && !c ? (
        <Alert>{check.error}</Alert>
      ) : !c ? (
        <PageLoader label="Checking…" />
      ) : !c.canDeactivate ? (
        <Alert tone="amber">
          <p className="font-medium">{user.name} can't be deactivated yet:</p>
          <ul className="mt-1 list-disc pl-5">{c.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
        </Alert>
      ) : (
        <div className="space-y-4 text-sm text-slate-600">
          {error && <Alert>{error}</Alert>}
          <p>
            They'll be <strong className="text-slate-900">logged out straight away</strong> and won't be able to log in.
            Their past tasks and attendance are kept, and you can reactivate them later.
          </p>

          {hasTasks ? (
            <>
              <Alert tone="amber">{c.warning}</Alert>
              <OpenTaskList tasks={c.openTasks} />
              <fieldset className="space-y-3">
                <legend className="sr-only">What should happen to these tasks?</legend>
                <label className="flex items-start gap-3">
                  <input type="radio" name="tasks" className="mt-0.5 size-4 text-indigo-600" checked={mode === 'move'} disabled={!canMove} onChange={() => setChoice('move')} />
                  <span className="flex-1">
                    <span className="font-medium text-slate-900">Move them to someone else</span>
                    <span className="block text-xs text-slate-500">They'll get a notification for each task. Recommended.</span>
                    {mode === 'move' && canMove && (
                      <SelectField id="move-to" aria-label="Move tasks to" className="mt-2" value={target} onChange={(e) => setMoveTo(e.target.value)}>
                        {c.reassignOptions.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}{p.position ? ` — ${p.position}` : ''}{p.role && p.role !== 'employee' ? ` (${ROLE_LABEL[p.role]})` : ''}
                          </option>
                        ))}
                      </SelectField>
                    )}
                    {!canMove && <span className="mt-1 block text-xs text-amber-700">There's nobody available to take them.</span>}
                  </span>
                </label>
                <label className="flex items-start gap-3">
                  <input type="radio" name="tasks" className="mt-0.5 size-4 text-indigo-600" checked={mode === 'keep'} onChange={() => setChoice('keep')} />
                  <span>
                    <span className="font-medium text-slate-900">Keep them assigned to {user.name}</span>
                    <span className="block text-xs text-slate-500">Nobody will work on them. Overdue alerts will remind you to reassign them.</span>
                  </span>
                </label>
              </fieldset>
            </>
          ) : (
            <p className="text-emerald-700">They have no unfinished tasks.</p>
          )}
        </div>
      )}
    </Modal>
  )
}
