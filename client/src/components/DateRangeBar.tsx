import { useState } from 'react'
import { daysBetween, PRESETS, todayIST } from '../lib/dates'
import { cx } from '../lib/styles'

// Quick ranges (Today / This week / This month / Last 30 days) + From/To date boxes.
// Dates are IST calendar days "YYYY-MM-DD". Invalid ranges are explained, not sent.
export default function DateRangeBar({ from, to, maxDays, onChange }: {
  from: string
  to: string
  maxDays: number
  onChange: (from: string, to: string) => void
}) {
  const [today] = useState(() => todayIST())
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null) // typed but not valid yet
  const shown = draft ?? { from, to }

  const problem = (f: string, t: string) =>
    !f || !t ? 'Pick both dates'
      : f > t ? '"From" must be on or before "To"'
        : daysBetween(f, t) + 1 > maxDays ? `At most ${maxDays} days at a time`
          : null
  const error = draft ? problem(draft.from, draft.to) : null

  function edit(next: { from: string; to: string }) {
    if (problem(next.from, next.to)) { setDraft(next); return }
    setDraft(null)
    onChange(next.from, next.to)
  }

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
      <div className="no-scrollbar -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div className="flex w-max gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Quick date range">
          {PRESETS.map((p) => {
            const [f, t] = p.range(today)
            const active = !draft && f === from && t === to
            return (
              <button
                key={p.key} type="button" aria-pressed={active} onClick={() => edit({ from: f, to: t })}
                className={cx('whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition', active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
              >
                {p.label}
              </button>
            )
          })}
        </div>
      </div>
      <div className="flex items-end gap-2">
        {(['from', 'to'] as const).map((key) => (
          <label key={key} className="block text-xs font-medium text-slate-600">
            {key === 'from' ? 'From' : 'To'}
            <input
              type="date" value={shown[key]} max={today} aria-label={key === 'from' ? 'From date' : 'To date'}
              onChange={(e) => edit({ ...shown, [key]: e.target.value })}
              className={cx('mt-1 block rounded-lg border-0 px-3 py-1.5 text-sm text-slate-900 shadow-sm ring-1 ring-inset focus:ring-2 focus:ring-indigo-600', error ? 'ring-rose-400' : 'ring-slate-300')}
            />
          </label>
        ))}
      </div>
      {error && <p className="text-xs text-rose-600 lg:pb-2" role="alert">{error}</p>}
    </div>
  )
}
