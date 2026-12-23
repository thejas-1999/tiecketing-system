import { useState } from 'react'
import type { FormEvent } from 'react'
import { Modal } from '../../components/Modal'
import { Alert, Button, Field } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { cx } from '../../lib/styles'
import { useToast } from '../../lib/toast'
import { ACCESS_INFO } from '../../lib/userRules'
import type { JobRole, RoleAccess } from '../../types'

// The admin's own role names, each with one of three things it may do.
export default function RolesModal({ roles, onClose, onChanged }: {
  roles: JobRole[]
  onClose: () => void
  onChanged: () => void
}) {
  const toast = useToast()
  const [editing, setEditing] = useState<JobRole | 'new' | null>(null)
  const [name, setName] = useState('')
  const [access, setAccess] = useState<RoleAccess>('staff')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  function open(role: JobRole | 'new') {
    setEditing(role)
    setName(role === 'new' ? '' : role.name)
    setAccess(role === 'new' ? 'staff' : role.access)
    setError(null)
  }

  async function run(action: () => Promise<unknown>, done: string) {
    setSaving(true)
    setError(null)
    try {
      await action()
      toast.show(done)
      onChanged()
      setEditing(null)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  function save(ev: FormEvent) {
    ev.preventDefault()
    const text = name.trim()
    if (!text) { setError('Type a name for the role'); return }
    if (editing === 'new') run(() => api.post('/roles', { name: text, access }), `Role "${text}" added`)
    else if (editing) run(() => api.patch(`/roles/${editing.id}`, { name: text, access }), `Role "${text}" saved`)
  }

  if (editing) {
    const count = editing === 'new' ? 0 : editing.people ?? 0
    return (
      <Modal
        open title={editing === 'new' ? 'New role' : `Edit role: ${editing.name}`} onClose={onClose}
        footer={
          <>
            {editing !== 'new' && count === 0 && (
              <Button variant="ghost" className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 sm:mr-auto" disabled={saving}
                onClick={() => run(() => api.delete(`/roles/${editing.id}`), `Role "${editing.name}" deleted`)}>Delete</Button>
            )}
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={saving}>Back</Button>
            <Button type="submit" form="role-form" loading={saving}>Save role</Button>
          </>
        }
      >
        <form id="role-form" onSubmit={save} className="space-y-4" noValidate>
          {error && <Alert>{error}</Alert>}
          <Field id="role-name" label="Role name" value={name} maxLength={100} autoComplete="off"
            onChange={(e) => setName(e.target.value)} placeholder="e.g. System Head" />
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-slate-700">What can they do?</legend>
            <div className="space-y-2">
              {(Object.keys(ACCESS_INFO) as RoleAccess[]).map((key) => (
                <label key={key} className={cx('flex cursor-pointer items-start gap-3 rounded-lg p-3 ring-1 ring-inset', access === key ? 'bg-indigo-50 ring-indigo-600' : 'ring-slate-200 hover:bg-slate-50')}>
                  <input type="radio" name="role-access" className="mt-0.5 size-4 accent-indigo-600" checked={access === key} onChange={() => setAccess(key)} />
                  <span className="text-sm">
                    <span className="font-medium text-slate-900">{ACCESS_INFO[key].label}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">{ACCESS_INFO[key].hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {count > 0 && <p className="text-xs text-slate-500">This changes the {count === 1 ? '1 person who has' : `${count} people who have`} this role.</p>}
        </form>
      </Modal>
    )
  }

  return (
    <Modal
      open title="Roles" onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Close</Button><Button onClick={() => open('new')}>+ New role</Button></>}
    >
      <p className="mb-3 text-sm text-slate-600">Use the names your office uses, such as System Head, Team Lead or Accountant.</p>
      <ul className="divide-y divide-slate-100">
        {roles.map((r) => (
          <li key={r.id} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-900">{r.name}</p>
              <p className="text-xs text-slate-500">{ACCESS_INFO[r.access].label} · {r.people === 1 ? '1 person' : `${r.people ?? 0} people`}</p>
            </div>
            <Button variant="secondary" className="py-1.5" aria-label={`Edit role ${r.name}`} onClick={() => open(r)}>Edit</Button>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
