import { useState } from 'react'
import type { FormEvent } from 'react'
import { Modal } from '../../components/Modal'
import { Alert, Button } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { useToast } from '../../lib/toast'
import { checkPassword } from '../../lib/userRules'
import type { User } from '../../types'
import { PasswordField } from './UserBits'

// For when someone forgets their password. They're logged out everywhere afterwards.
export default function ResetPasswordModal({ user, onClose }: { user: User; onClose: () => void }) {
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [serverError, setServerError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function onSubmit(ev: FormEvent) {
    ev.preventDefault()
    setServerError(null)
    const problem = checkPassword(password)
    setError(problem)
    if (problem) return
    setSaving(true)
    try {
      const res = await api.post<{ message: string }>(`/users/${user.id}/reset-password`, { newPassword: password })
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
      open
      size="sm"
      title={`Reset password for ${user.name}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form="reset-form" loading={saving}>Reset password</Button>
        </>
      }
    >
      <form id="reset-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {serverError && <Alert>{serverError}</Alert>}
        <PasswordField
          id="new-password" label="New password" value={password}
          onChange={(v) => { setPassword(v); setError(undefined) }} error={error}
          hint="At least 8 characters. Tell them in person, not by email or chat."
        />
        <p className="text-xs text-slate-500">
          {user.name} will be logged out on every device and must use the new password next time.
        </p>
      </form>
    </Modal>
  )
}
