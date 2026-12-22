// Shared building blocks — every page uses these, so the whole app looks consistent.
import type {
  ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes,
} from 'react'
import { cx } from '../lib/styles'

// ---------- Button ----------
type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-indigo-600 text-white hover:bg-indigo-700 focus-visible:outline-indigo-600 shadow-sm',
  secondary: 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 shadow-sm',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 focus-visible:outline-rose-600 shadow-sm',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
}

export function Button({
  variant = 'primary', loading = false, className, children, disabled, ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition',
        'focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
        VARIANTS[variant], className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  )
}

// ---------- Form field ----------
export function Field({
  label, error, id, className, hint, trailing, ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; id: string; hint?: ReactNode; trailing?: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700">{label}</label>
      <div className="flex gap-2">
        <input
          id={id}
          className={cx(
            'block w-full min-w-0 flex-1 rounded-lg border-0 px-3 py-2 text-sm text-slate-900 shadow-sm ring-1 ring-inset',
            'placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600 disabled:bg-slate-50 disabled:text-slate-500',
            error ? 'ring-rose-400' : 'ring-slate-300',
          )}
          aria-invalid={!!error}
          {...props}
        />
        {trailing}
      </div>
      {error ? <p className="mt-1 text-xs text-rose-600">{error}</p> : hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

// ---------- Select / TextArea (same look as Field) ----------
const controlClass = (error?: string) => cx(
  'block w-full rounded-lg border-0 px-3 py-2 text-sm text-slate-900 shadow-sm ring-1 ring-inset',
  'focus:ring-2 focus:ring-inset focus:ring-indigo-600 disabled:bg-slate-50 disabled:text-slate-500',
  error ? 'ring-rose-400' : 'ring-slate-300',
)

export function SelectField({
  label, error, id, className, children, ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label?: string; error?: string; id: string }) {
  return (
    <div className={className}>
      {label && <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700">{label}</label>}
      <select id={id} className={controlClass(error)} aria-invalid={!!error} {...props}>{children}</select>
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
    </div>
  )
}

export function TextAreaField({
  label, error, id, className, hint, ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: string; id: string; hint?: ReactNode }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-slate-700">{label}</label>
      <textarea id={id} className={controlClass(error)} aria-invalid={!!error} {...props} />
      {error ? <p className="mt-1 text-xs text-rose-600">{error}</p> : hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

// ---------- Card ----------
export function Card({ title, action, children, className }: {
  title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string
}) {
  return (
    <section className={cx('rounded-xl bg-white shadow-sm ring-1 ring-slate-200', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
          <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
          {action}
        </header>
      )}
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  )
}

// ---------- Badge ----------
type Tone = 'slate' | 'indigo' | 'amber' | 'emerald' | 'rose' | 'sky'
const TONES: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  rose: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  sky: 'bg-sky-50 text-sky-700 ring-sky-600/20',
}
export function Badge({ tone = 'slate', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[tone])}>
      {children}
    </span>
  )
}

// ---------- Stat tile ----------
export function StatCard({ label, value, hint, tone = 'slate', icon }: {
  label: string; value: ReactNode; hint?: ReactNode; tone?: 'slate' | 'rose' | 'emerald' | 'indigo' | 'amber'; icon?: ReactNode
}) {
  const accent = {
    slate: 'bg-slate-100 text-slate-600', rose: 'bg-rose-100 text-rose-600',
    emerald: 'bg-emerald-100 text-emerald-600', indigo: 'bg-indigo-100 text-indigo-600', amber: 'bg-amber-100 text-amber-700',
  }[tone]
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
        {icon && <span className={cx('rounded-lg p-1.5', accent)}>{icon}</span>}
      </div>
      <p className={cx('mt-2 text-2xl font-semibold tabular-nums sm:text-3xl', tone === 'rose' && value !== 0 ? 'text-rose-600' : 'text-slate-900')}>
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}

// ---------- Feedback ----------
export function Spinner({ className = 'size-5' }: { className?: string }) {
  return (
    <svg className={cx('animate-spin', className)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  )
}

export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-20 text-sm text-slate-500">
      <Spinner /> {label}
    </div>
  )
}

export function Alert({ tone = 'rose', children, onClose }: {
  tone?: 'rose' | 'amber' | 'emerald' | 'sky'; children: ReactNode; onClose?: () => void
}) {
  const styles = {
    rose: 'bg-rose-50 text-rose-800 ring-rose-200', amber: 'bg-amber-50 text-amber-900 ring-amber-200',
    emerald: 'bg-emerald-50 text-emerald-800 ring-emerald-200', sky: 'bg-sky-50 text-sky-800 ring-sky-200',
  }[tone]
  return (
    <div role="alert" className={cx('flex items-start gap-3 rounded-lg px-4 py-3 text-sm ring-1', styles)}>
      <div className="flex-1">{children}</div>
      {onClose && (
        <button onClick={onClose} className="-m-1 rounded p-1 opacity-70 hover:opacity-100" aria-label="Dismiss">✕</button>
      )}
    </div>
  )
}

export function EmptyState({ title, description, icon }: { title: string; description?: string; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
      {icon && <div className="mb-3 rounded-full bg-slate-100 p-3 text-slate-400">{icon}</div>}
      <p className="text-sm font-medium text-slate-900">{title}</p>
      {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
    </div>
  )
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
