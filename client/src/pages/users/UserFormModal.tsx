import { useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../../auth/useAuth'
import { Modal } from '../../components/Modal'
import { Alert, Button, Field, SelectField } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { useToast } from '../../lib/toast'
import { ACCESS_INFO, checkEmail, checkPassword, idsBelow, LIMITS, userActions } from '../../lib/userRules'
import type { JobRole, User } from '../../types'
import { PasswordField } from './UserBits'

interface FormState {
  name: string
  email: string
  password: string
  jobRoleId: string // '' = not chosen
  reportsToId: string // '' = directly under the admin
}
type Errors = Partial<Record<keyof FormState, string>>

// Add a person, or edit one (pass `user`). Render only while open so it starts fresh.
// `managers` = active managers, for the "Reports to" dropdown (admin only).
export default function UserFormModal({ me, user, managers, roles, onClose, onSaved }: {
  me: User
  user?: User
  managers: User[]
  roles: JobRole[]
  onClose: () => void
  onSaved: () => void
}) {
  const toast = useToast()
  const { refreshUser } = useAuth()
  const editing = !!user
  const isAdmin = me.role === 'admin'
  // Admin: everything (except on the admin account itself). Manager: name + position on edit.
  const can = editing ? userActions(me, user) : null
  const adminFields = editing ? can!.editRoleManager : isAdmin // any role + "reports to"
  // Managers may only give roles that do tasks, and not change people who lead a team
  const canPickRole = adminFields || (!isAdmin && (!editing || user.role === 'employee'))
  const roleOptions = isAdmin ? roles : roles.filter((r) => r.access === 'staff')
  const canEditEmail = editing ? can!.editEmail : true

  const original: FormState = {
    name: user?.name ?? '',
    email: user?.email ?? '',
    password: '',
    jobRoleId: user?.jobRoleId ? String(user.jobRoleId) : '',
    reportsToId: user?.reportsToId ? String(user.reportsToId) : '',
  }
  const [form, setForm] = useState<FormState>(original)
  const [errors, setErrors] = useState<Errors>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }

  // Keep the current manager listed even if they're not in the active list any more
  // (and leave out people below them: that would be a loop)
  const below = user ? idsBelow(user.id, managers) : new Set<number>()
  const possible = managers.filter((m) => m.id !== user?.id && !below.has(m.id))
  const managerOptions: Pick<User, 'id' | 'name'>[] = user?.reportsTo && !managers.some((m) => m.id === user.reportsToId)
    ? [...possible, { id: user.reportsTo.id, name: `${user.reportsTo.name} (inactive)` }]
    : possible

  function validate(): Errors {
    const e: Errors = {}
    if (!form.name.trim()) e.name = 'Name is required'
    else if (form.name.trim().length > LIMITS.name) e.name = `At most ${LIMITS.name} characters`
    if (canEditEmail) e.email = checkEmail(form.email)
    if (!editing) e.password = checkPassword(form.password)
    if (!editing && !form.jobRoleId) e.jobRoleId = 'Choose a role'
    return Object.fromEntries(Object.entries(e).filter(([, v]) => v)) as Errors
  }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    setServerError(null)
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length) return

    const values = {
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      reportsToId: form.reportsToId ? Number(form.reportsToId) : null,
    }

    let body: Record<string, unknown>
    if (!editing) {
      body = { name: values.name, email: values.email, password: form.password, jobRoleId: Number(form.jobRoleId) }
      if (isAdmin) body.reportsToId = values.reportsToId
    } else {
      // Only what changed — and only fields this person may change
      body = {}
      if (values.name !== original.name) body.name = values.name
      if (canPickRole && form.jobRoleId && form.jobRoleId !== original.jobRoleId) body.jobRoleId = Number(form.jobRoleId)
      if (canEditEmail && values.email !== original.email.toLowerCase()) body.email = values.email
      if (adminFields) {
        const oldManager = original.reportsToId ? Number(original.reportsToId) : null
        if (values.reportsToId !== oldManager) body.reportsToId = values.reportsToId
      }
      if (Object.keys(body).length === 0) {
        toast.show('No changes to save', 'info')
        onClose()
        return
      }
    }

    setSaving(true)
    try {
      let message = editing ? `Saved changes to ${values.name}` : `${values.name} was added. Give them their password in person.`
      if (editing) await api.patch(`/users/${user.id}`, body)
      else {
        const res = await api.post<{ message?: string }>('/users', body)
        if (res?.message) message = res.message // manager: "sent to the admin for approval"
      }
      toast.show(message)
      if (editing && user.id === me.id) refreshUser().catch(() => {}) // my own name/email in the menu
      onSaved()
      onClose()
    } catch (err) {
      setServerError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const chosen = roles.find((r) => String(r.id) === form.jobRoleId)
  const title = editing ? `Edit ${user.name}` : me.role === 'manager' ? 'Add a team member' : 'Add a person'

  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="user-form" loading={saving}>{editing ? 'Save changes' : 'Add person'}</Button>
        </>
      }
    >
      <form id="user-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {serverError && <Alert>{serverError}</Alert>}
        <Field id="user-name" label="Full name" value={form.name} maxLength={LIMITS.name} autoComplete="off"
          onChange={(e) => set('name', e.target.value)} error={errors.name} placeholder="e.g. Priya Sharma" />
        <Field
          id="user-email" label="Email (used to log in)" type="email" value={form.email} autoComplete="off"
          disabled={!canEditEmail} onChange={(e) => set('email', e.target.value)} error={errors.email}
          hint={!canEditEmail ? 'Only the admin can change email addresses.' : undefined}
          placeholder="name@company.local"
        />
        {!editing && (
          <PasswordField
            id="user-password" label="Starting password" value={form.password} onChange={(v) => set('password', v)}
            error={errors.password} hint="At least 8 characters. They can change it after logging in."
          />
        )}

        {canPickRole && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <SelectField id="user-role" label="Role" value={form.jobRoleId} error={errors.jobRoleId} onChange={(e) => set('jobRoleId', e.target.value)}>
                <option value="">Choose a role…</option>
                {roleOptions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </SelectField>
              {chosen && isAdmin && <p className="mt-1 text-xs text-slate-500">{ACCESS_INFO[chosen.access].label}</p>}
            </div>
            {adminFields && (
              <SelectField id="user-manager" label="Reports to" value={form.reportsToId} onChange={(e) => set('reportsToId', e.target.value)}>
                <option value="">Admin</option>
                {managerOptions.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </SelectField>
            )}
          </div>
        )}
        {adminFields && editing && user.role === 'manager' && chosen?.access === 'staff' && (
          <Alert tone="amber">This role doesn't lead a team. Anyone reporting to {user.name} must be moved to someone else first.</Alert>
        )}
        {!isAdmin && !editing && (
          <p className="text-xs text-slate-500">They'll join your team once the admin approves.</p>
        )}
      </form>
    </Modal>
  )
}
