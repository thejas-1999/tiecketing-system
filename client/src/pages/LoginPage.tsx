import { useState } from 'react'
import { APP_INITIAL, APP_NAME, PROJECT_CREDIT } from '../lib/credits'
import type { FormEvent } from 'react'
import { Navigate } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { Alert, Button, Field } from '../components/ui'
import { errorMessage } from '../lib/api'

export default function LoginPage() {
  const { user, login, notice, clearNotice } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (user) return <Navigate to="/" replace /> // already logged in

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    clearNotice()
    if (!email.trim() || !password) {
      setError('Enter your email and password.')
      return
    }
    setSubmitting(true)
    try {
      await login(email.trim(), password)
    } catch (err) {
      setError(errorMessage(err)) // e.g. "Invalid email or password", "Too many failed login attempts..."
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-full">
      {/* Left panel (large screens only) */}
      <div className="relative hidden flex-1 flex-col justify-between overflow-hidden bg-slate-900 p-12 text-white lg:flex">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-sky-500/10 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-lg bg-indigo-500 font-bold">{APP_INITIAL}</span>
          <span className="text-lg font-semibold">{APP_NAME}</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold leading-tight">Assign work, track deadlines, and see who's in — all in one place.</h2>
          <p className="mt-4 text-slate-400">Runs on your office network. Your data never leaves the building.</p>
        </div>
        <p className="relative text-xs text-slate-500">Times are shown in IST · {PROJECT_CREDIT}</p>
      </div>

      {/* Form */}
      <div className="flex flex-1 items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="grid size-9 place-items-center rounded-lg bg-indigo-600 font-bold text-white">{APP_INITIAL}</span>
            <span className="text-lg font-semibold text-slate-900">{APP_NAME}</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in</h1>
          <p className="mt-1 text-sm text-slate-500">Use the email and password your admin gave you.</p>

          <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
            {notice && <Alert tone="amber" onClose={clearNotice}>{notice}</Alert>}
            {error && <Alert>{error}</Alert>}
            <Field
              id="email" label="Email" type="email" autoComplete="username" autoFocus
              value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.local"
            />
            <Field
              id="password" label="Password" type="password" autoComplete="current-password"
              value={password} onChange={(e) => setPassword(e.target.value)}
            />
            <Button type="submit" loading={submitting} className="w-full py-2.5">
              {submitting ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
          <p className="mt-8 text-center text-xs text-slate-500">Forgot your password? Ask your manager or the admin to reset it.</p>
          <p className="mt-3 text-center text-[11px] text-slate-400 lg:hidden">{PROJECT_CREDIT}</p>
        </div>
      </div>
    </div>
  )
}
