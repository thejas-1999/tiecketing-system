import { useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../../auth/useAuth'
import { Modal } from '../../components/Modal'
import { Alert, Button, Field, SelectField } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { useToast } from '../../lib/toast'
import { checkEmail, checkPassword, idsBelow, LIMITS, userActions } from '../../lib/userRules'
import type { User } from '../../types'
import { PasswordField } from './UserBits'

interface FormState {
  name: string
  email: string
  password: string
  position: string
  role: 'manager' | 'employee'
  reportsToId: string // '' = no manager
  canManagePeople: boolean // managers only
}
type Errors = Partial<Record<keyof FormState, string>>

// Add a person, or edit one (pass `user`). Render only while open so it starts fresh.
// `managers` = active managers, for the "Reports to" dropdown (admin only).
export default function UserFormModal({ me, user, managers, onClose, onSaved }: {
  me: User
  user?: User
  managers: User[]
  onClose: () => void
  onSaved: () => void
}) {
  const toast = useToast()
  const { refreshUser } = useAuth()
  const editing = !!user
  const isAdmin = me.role === 'admin'
  // Admin: everything (except on the admin account itself). Manager: name + position on edit.
  const can = editing ? userActions(me, user) : null
  const adminFields = editing ? can!.editRoleManager : isAdmin // role + "reports to"
  const canEditEmail = editing ? can!.editEmail : true

  const original: FormState = {
    name: user?.name ?? '',
    email: user?.email ?? '',
    password: '',
    position: user?.position ?? '',
    role: user?.role === 'manager' ? 'manager' : 'employee',
    reportsToId: user?.reportsToId ? String(user.reportsToId) : '',
    canManagePeople: user?.canManagePeople !== false,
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
    if (form.position.trim().length > LIMITS.position) e.position = `At most ${LIMITS.position} characters`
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
      position: form.position.trim() || null,
      role: form.role,
      reportsToId: form.reportsToId ? Number(form.reportsToId) : null,
    }

    let body: Record<string, unknown>
    if (!editing) {
      body = { name: values.name, email: values.email, password: form.password, position: values.position }
      if (isAdmin) Object.assign(body, { role: values.role, reportsToId: values.reportsToId })
      if (isAdmin && values.role === 'manager') body.canManagePeople = form.canManagePeople
    } else {
      // Only what changed — and only fields this person may change
      body = {}
      if (values.name !== original.name) body.name = values.name
      if ((values.position ?? '') !== original.position) body.position = values.position
      if (canEditEmail && values.email !== original.email.toLowerCase()) body.email = values.email
      if (adminFields) {
        if (values.role !== original.role) body.role = values.role
        const oldManager = original.reportsToId ? Number(original.reportsToId) : null
        if (values.reportsToId !== oldManager) body.reportsToId = values.reportsToId
        if (values.role === 'manager' && form.canManagePeople !== original.canManagePeople) body.canManagePeople = form.canManagePeople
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
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="user-name" label="Full name" value={form.name} maxLength={LIMITS.name} autoComplete="off"
            onChange={(e) => set('name', e.target.value)} error={errors.name} placeholder="e.g. Priya Sharma" />
          <Field id="user-position" label="Job title (optional)" value={form.position} maxLength={LIMITS.position}
            onChange={(e) => set('position', e.target.value)} error={errors.position} placeholder="e.g. Accountant" />
        </div>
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

        {adminFields && (
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField id="user-role" label="Role" value={form.role} onChange={(e) => set('role', e.target.value as FormState['role'])}>
              <option value="employee">Employee</option>
              <option value="manager">Manager</option>
            </SelectField>
            <SelectField id="user-manager" label="Reports to" value={form.reportsToId} onChange={(e) => set('reportsToId', e.target.value)}>
              <option value="">No manager (admin looks after them)</option>
              {managerOptions.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </SelectField>
          </div>
        )}
        {adminFields && form.role === 'manager' && (
          <label className="flex cursor-pointer items-start gap-3 rounded-lg p-3 ring-1 ring-inset ring-slate-200">
            <input
              type="checkbox" className="mt-0.5 size-4 accent-indigo-600" checked={form.canManagePeople}
              onChange={(e) => set('canManagePeople', e.target.checked)}
            />
            <span className="text-sm">
              <span className="font-medium text-slate-900">Can manage people</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                Add people to their team, edit or deactivate them, and reset passwords. Turn it off for a Team Lead who only gives out tasks.
              </span>
            </span>
          </label>
        )}
        {adminFields && editing && user.role === 'employee' && form.role === 'manager' && (
          <Alert tone="amber">{user.name} will become a manager, so other people can report to them. Their existing tasks stay with them.</Alert>
        )}
        {adminFields && editing && user.role === 'manager' && form.role === 'employee' && (
          <Alert tone="amber">A manager can only become an employee once their team has been moved to another manager.</Alert>
        )}
        {!isAdmin && !editing && (
          <p className="text-xs text-slate-500">They'll join your team as an employee.</p>
        )}
      </form>
    </Modal>
  )
}
