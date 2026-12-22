import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, errorMessage } from '../lib/api'
import { useToast } from '../lib/toast'
import { checkPassword } from '../lib/userRules'
import { Modal } from './Modal'
import { Alert, Button, Field } from './ui'

// Change your own password. Other devices are logged out; this one stays logged in.
export default function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const [form, setForm] = useState({ current: '', next: '', confirm: '' })
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form, string>>>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const set = (k: keyof typeof form, v: string) => { setForm((f) => ({ ...f, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })) }

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    setServerError(null)
    const e: typeof errors = {}
    if (!form.current) e.current = 'Enter your current password'
    e.next = checkPassword(form.next)
    if (!e.next && form.next === form.current) e.next = 'Choose a different password'
    if (form.confirm !== form.next) e.confirm = "The two new passwords don't match"
    const found = Object.fromEntries(Object.entries(e).filter(([, v]) => v))
    setErrors(found)
    if (Object.keys(found).length) return
    setSaving(true)
    try {
      const res = await api.post<{ message: string }>('/auth/change-password', { currentPassword: form.current, newPassword: form.next })
      toast.show(res.message)
      onClose()
    } catch (err) {
      setServerError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open size="sm" title="Change your password" onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="change-password-form" loading={saving}>Change password</Button>
        </>
      }
    >
      <form id="change-password-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {serverError && <Alert>{serverError}</Alert>}
        <Field id="cp-current" label="Current password" type="password" autoComplete="current-password" value={form.current} onChange={(e) => set('current', e.target.value)} error={errors.current} />
        <Field id="cp-new" label="New password" type="password" autoComplete="new-password" value={form.next} onChange={(e) => set('next', e.target.value)} error={errors.next} hint="At least 8 characters." />
        <Field id="cp-confirm" label="New password again" type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => set('confirm', e.target.value)} error={errors.confirm} />
        <p className="text-xs text-slate-500">You'll stay logged in here; any other computer or tab using your account will be logged out.</p>
      </form>
    </Modal>
  )
}
