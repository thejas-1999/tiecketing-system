import { useState } from 'react'
import type { InputHTMLAttributes } from 'react'
import { Badge, Field } from '../../components/ui'
import { ROLE_LABEL } from '../../lib/format'
import { cx } from '../../lib/styles'
import { generatePassword, initials } from '../../lib/userRules'
import type { Role, User } from '../../types'

const AVATAR_TONE: Record<Role, string> = {
  admin: 'bg-slate-800 text-white',
  manager: 'bg-indigo-100 text-indigo-700',
  employee: 'bg-sky-100 text-sky-700',
}

export function Avatar({ user, size = 'md' }: { user: Pick<User, 'name' | 'role' | 'isActive'>; size?: 'md' | 'lg' }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'grid shrink-0 place-items-center rounded-full font-semibold',
        size === 'lg' ? 'size-12 text-base' : 'size-9 text-sm',
        user.isActive ? AVATAR_TONE[user.role] : 'bg-slate-100 text-slate-400',
      )}
    >
      {initials(user.name)}
    </span>
  )
}

// The role's own name ("System Head"); the colour shows whether they lead a team
export function RoleBadge({ user: { role, position } }: { user: { role: Role; position?: string | null } }) {
  return <Badge tone={role === 'admin' ? 'slate' : role === 'manager' ? 'indigo' : 'sky'}>{role === 'admin' ? ROLE_LABEL.admin : position || ROLE_LABEL[role]}</Badge>
}

export function ActiveBadge({ active, pending = false }: { active: boolean; pending?: boolean }) {
  if (pending) return <Badge tone="amber">Waiting for approval</Badge>
  return active ? <Badge tone="emerald">Active</Badge> : <Badge tone="rose">Deactivated</Badge>
}

// Password box with Show/Hide and Generate (a strong random password, shown so it can be copied)
export function PasswordField({ id, label, value, onChange, error, hint, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  id: string; label: string; value: string; onChange: (v: string) => void; error?: string; hint?: string
}) {
  const [visible, setVisible] = useState(false)
  const small = 'shrink-0 rounded-lg px-3 text-xs font-semibold ring-1 ring-inset ring-slate-300 hover:bg-slate-50'
  return (
    <Field
      id={id} label={label} value={value} error={error} hint={hint}
      type={visible ? 'text' : 'password'} autoComplete="new-password"
      onChange={(e) => onChange(e.target.value)}
      trailing={
        <>
          <button type="button" className={cx(small, 'text-slate-600')} onClick={() => setVisible((v) => !v)} aria-pressed={visible}>
            {visible ? 'Hide' : 'Show'}
          </button>
          <button type="button" className={cx(small, 'text-indigo-600')} onClick={() => { onChange(generatePassword()); setVisible(true) }}>
            Generate
          </button>
        </>
      }
      {...props}
    />
  )
}
