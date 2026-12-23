import { useState } from 'react'
import type { FormEvent } from 'react'
import { Modal } from '../../components/Modal'
import { Alert, Button, Field, SelectField, TextAreaField } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { apiToIstInput, istInputToApi } from '../../lib/format'
import { useToast } from '../../lib/toast'
import type { PersonBrief, Priority, Task } from '../../types'
import PeoplePicker from './PeoplePicker'

interface FormState {
  title: string
  description: string
  priority: Priority
  deadline: string // "2026-12-31T18:00" in IST (from <input type="datetime-local">)
  assignedToId: string // editing: the one person whose copy this is
  people: number[] // new task: everyone it's for
}
type Errors = Partial<Record<keyof FormState, string>>

const nowInput = () => apiToIstInput(new Date().toISOString())

function initialState(task?: Task): FormState {
  return task
    ? {
      title: task.title,
      description: task.description ?? '',
      priority: task.priority,
      deadline: apiToIstInput(task.deadline),
      assignedToId: String(task.assignedToId),
      people: [],
    }
    : { title: '', description: '', priority: 'medium', deadline: '', assignedToId: '', people: [] }
}

// Create a task, or edit one (pass `task`). Render it only while it's open, so it starts fresh.
export default function TaskFormModal({ task, assignees, defaultAssigneeId, onClose, onSaved }: {
  task?: Task
  defaultAssigneeId?: number // e.g. "Give a task" from the Users page
  assignees: PersonBrief[]
  onClose: () => void
  onSaved: () => void
}) {
  const toast = useToast()
  const editing = !!task
  const original = initialState(task)
  if (!task && defaultAssigneeId) original.people = [defaultAssigneeId]
  const [form, setForm] = useState<FormState>(original)
  const [errors, setErrors] = useState<Errors>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Given to several people: the same change for everyone who hasn't finished (not when moving it to someone else)
  const unfinishedOthers = (task?.others ?? []).filter((o) => o.taskId && o.status !== 'completed')
  const [forEveryone, setForEveryone] = useState(true)
  const moving = editing && form.assignedToId !== original.assignedToId
  const applyToAll = unfinishedOthers.length > 0 && forEveryone && !moving

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }

  // When editing, the person it's assigned to may no longer be in the dropdown list
  // (e.g. moved to another team) — keep them as an option so the form shows the truth.
  const options = task && !assignees.some((a) => a.id === task.assignedToId)
    ? [...assignees, { id: task.assignedTo.id, name: `${task.assignedTo.name} (current)` }]
    : assignees

  function validate(): Errors {
    const e: Errors = {}
    if (!form.title.trim()) e.title = 'Title is required'
    else if (form.title.trim().length > 191) e.title = 'Title must be 191 characters or less'
    if (form.description.length > 5000) e.description = 'Description must be 5000 characters or less'
    const deadlineChanged = form.deadline !== original.deadline
    if (!form.deadline) e.deadline = 'Pick a deadline'
    else if (deadlineChanged && form.deadline <= nowInput()) e.deadline = 'The deadline must be in the future'
    if (editing ? !form.assignedToId : form.people.length === 0) e[editing ? 'assignedToId' : 'people'] = 'Choose who this task is for'
    return e
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    setServerError(null)
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length) return

    const values = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      priority: form.priority,
      deadline: istInputToApi(form.deadline),
    }

    // Editing: send ONLY what changed. (Re-sending an old deadline that has already passed
    // would be rejected — so fixing a typo in an overdue task's title must not send it.)
    let body: Partial<typeof values> & { assignedToId?: number; assignedToIds?: number[]; applyToAll?: boolean } = { ...values, assignedToIds: form.people }
    if (editing) {
      body = {}
      if (form.title.trim() !== original.title) body.title = values.title
      if (form.description.trim() !== original.description.trim()) body.description = values.description
      if (form.priority !== original.priority) body.priority = values.priority
      if (form.deadline !== original.deadline) body.deadline = values.deadline
      if (form.assignedToId !== original.assignedToId) body.assignedToId = Number(form.assignedToId)
      if (Object.keys(body).length === 0) {
        toast.show('No changes to save', 'info')
        onClose()
        return
      }
      if (applyToAll) body.applyToAll = true
    }

    setSaving(true)
    try {
      if (editing) await api.patch(`/tasks/${task.id}`, body)
      else await api.post('/tasks', body)
      toast.show(editing ? (applyToAll ? 'Task updated for everyone' : 'Task updated') : `Task "${values.title}" created${form.people.length > 1 ? ` for ${form.people.length} people` : ''}`)
      onSaved()
      onClose()
    } catch (err) {
      setServerError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={editing ? 'Edit task' : 'New task'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="task-form" loading={saving}>{editing ? 'Save changes' : 'Create task'}</Button>
        </>
      }
    >
      <form id="task-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {serverError && <Alert>{serverError}</Alert>}
        <Field
          id="task-title" label="Title" value={form.title} maxLength={191}
          onChange={(e) => set('title', e.target.value)} error={errors.title} placeholder="e.g. Prepare monthly sales report"
        />
        <TextAreaField
          id="task-description" label="Description (optional)" rows={4} value={form.description}
          onChange={(e) => set('description', e.target.value)} error={errors.description}
          hint={`${form.description.length}/5000`}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="task-deadline" label="Deadline (IST)" type="datetime-local" value={form.deadline}
            min={nowInput()} onChange={(e) => set('deadline', e.target.value)} error={errors.deadline}
          />
          <SelectField id="task-priority" label="Priority" value={form.priority} onChange={(e) => set('priority', e.target.value as Priority)}>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </SelectField>
        </div>
        {editing ? <SelectField
          id="task-assignee" label="Assign to" value={form.assignedToId}
          onChange={(e) => set('assignedToId', e.target.value)} error={errors.assignedToId}
        >
          <option value="">Choose a person…</option>
          {options.map((p) => (
            <option key={p.id} value={p.id}>{p.name}{p.position ? ` — ${p.position}` : ''}</option>
          ))}
        </SelectField> : (
          <PeoplePicker people={options} selected={form.people} onChange={(ids) => set('people', ids)} error={errors.people} />
        )}
        {unfinishedOthers.length > 0 && (
          <label className="flex items-start gap-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
            <input
              type="checkbox" className="mt-0.5 size-4 shrink-0 accent-indigo-600" disabled={moving}
              checked={applyToAll} onChange={(e) => setForEveryone(e.target.checked)}
            />
            <span>
              Change it for everyone who hasn't finished
              <span className="block text-xs text-slate-500">
                {moving ? 'Moving it to someone else changes only this copy.' : `Also: ${unfinishedOthers.map((o) => o.name).join(', ')}`}
              </span>
            </span>
          </label>
        )}
        {options.length === 0 && (
          <p className="text-xs text-amber-700">There is nobody you can assign tasks to yet. Add team members on the Users page first.</p>
        )}
      </form>
    </Modal>
  )
}
