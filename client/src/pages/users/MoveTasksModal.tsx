import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { Alert, Button, EmptyState, PageLoader, SelectField } from '../../components/ui'
import { CheckIcon } from '../../components/icons'
import { api, errorMessage } from '../../lib/api'
import { ROLE_LABEL } from '../../lib/format'
import { useToast } from '../../lib/toast'
import { useApi } from '../../lib/useApi'
import type { DeactivationCheck, User } from '../../types'
import OpenTaskList from './OpenTaskList'

// Hand over some or all of a person's unfinished tasks (e.g. they're going on leave).
// Uses the deactivation-check endpoint: it already lists their open tasks + who can take them.
export default function MoveTasksModal({ user, onClose, onDone }: {
  user: User
  onClose: () => void
  onDone: () => void
}) {
  const toast = useToast()
  const check = useApi<DeactivationCheck>(`/users/${user.id}/deactivation-check`)
  const c = check.data
  const [unticked, setUnticked] = useState<Set<number>>(new Set()) // everything ticked by default
  const [moveTo, setMoveTo] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const tasks = c?.openTasks ?? []
  const selected = new Set(tasks.filter((t) => !unticked.has(t.id)).map((t) => t.id))
  const target = moveTo || (c?.reassignOptions[0] ? String(c.reassignOptions[0].id) : '')
  const toggle = (id: number) => setUnticked((s) => {
    const next = new Set(s)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const allTicked = selected.size === tasks.length

  async function move() {
    setSaving(true)
    setError(null)
    try {
      const body = { toUserId: Number(target), ...(!allTicked && { taskIds: [...selected] }) }
      const res = await api.post<{ message: string }>(`/users/${user.id}/reassign-tasks`, body)
      toast.show(res.message)
      onDone()
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      check.reload() // the list may have changed (a task completed or moved meanwhile)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      size="lg"
      title={`Move ${user.name}'s open tasks`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          {tasks.length > 0 && (
            <Button onClick={move} loading={saving} disabled={selected.size === 0 || !target}>
              Move {selected.size} task{selected.size === 1 ? '' : 's'}
            </Button>
          )}
        </>
      }
    >
      {check.error && !c ? (
        <Alert>{check.error}</Alert>
      ) : !c ? (
        <PageLoader label="Loading tasks…" />
      ) : tasks.length === 0 ? (
        <EmptyState icon={<CheckIcon />} title={`${user.name} has no unfinished tasks`} description="There's nothing to move." />
      ) : (
        <div className="space-y-4">
          {error && <Alert>{error}</Alert>}
          <div className="flex items-center justify-between text-sm">
            <p className="text-slate-600">Tick the tasks to hand over.</p>
            <button
              type="button" className="text-xs font-medium text-indigo-600 hover:text-indigo-500"
              onClick={() => setUnticked(allTicked ? new Set(tasks.map((t) => t.id)) : new Set())}
            >
              {allTicked ? 'Untick all' : 'Tick all'}
            </button>
          </div>
          <OpenTaskList tasks={tasks} selected={selected} onToggle={toggle} />
          {c.reassignOptions.length === 0 ? (
            <Alert tone="amber">There's nobody you can give these tasks to.</Alert>
          ) : (
            <SelectField id="move-target" label="Give them to" value={target} onChange={(e) => setMoveTo(e.target.value)}>
              {c.reassignOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}{p.position ? ` — ${p.position}` : ''}{p.role && p.role !== 'employee' ? ` (${ROLE_LABEL[p.role]})` : ''}
                </option>
              ))}
            </SelectField>
          )}
          <p className="text-xs text-slate-500">
            Each task keeps its deadline and who assigned it. The new person gets a notification for each task, and {user.name} is told which tasks were moved.
          </p>
        </div>
      )}
    </Modal>
  )
}
