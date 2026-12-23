import { useState } from 'react'
import { Alert, Card, PageLoader } from '../components/ui'
import { formatDay } from '../lib/dates'
import { cx } from '../lib/styles'
import { useApi } from '../lib/useApi'
import type { TrendPeriod, TrendRow } from '../types'

const PERIODS: { key: TrendPeriod; label: string; now: string; before: string }[] = [
  { key: 'day', label: 'Daily', now: 'Today', before: 'yesterday' },
  { key: 'week', label: 'Weekly', now: 'This week', before: 'last week' },
  { key: 'month', label: 'Monthly', now: 'This month', before: 'last month' },
  { key: 'year', label: 'Yearly', now: 'This year', before: 'last year' },
]
// Bottom → top of each column. Colours checked for colour-blind readers; the names are always shown too
const PARTS = [
  { key: 'onTime', label: 'On time', color: 'bg-emerald-600' },
  { key: 'late', label: 'Late', color: 'bg-amber-500' },
  { key: 'overdue', label: 'Overdue', color: 'bg-rose-600' },
  { key: 'open', label: 'Not due yet', color: 'bg-slate-300' },
] as const

const monthName = (day: string, month: 'short' | 'long') => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', month })
// Two short lines under each column, so they also fit on a phone
function axisLabel(period: TrendPeriod, from: string): [string, string] {
  if (period === 'year') return [from.slice(0, 4), '']
  if (period === 'month') return [monthName(from, 'short'), from.slice(0, 4)]
  return [String(Number(from.slice(8))), monthName(from, 'short')]
}
function fullLabel(period: TrendPeriod, r: TrendRow) {
  if (period === 'year') return r.from.slice(0, 4)
  if (period === 'month') return `${monthName(r.from, 'long')} ${r.from.slice(0, 4)}`
  return period === 'day' ? formatDay(r.from, true) : `${formatDay(r.from)} – ${formatDay(r.to, true)}`
}
const pct = (n: number | null) => (n === null ? '—' : `${n}%`)

// Round number at or above the tallest column, that splits into whole-number halves
function axisTop(max: number) {
  let step = 2
  for (let unit = 1; ; unit *= 10) {
    for (const n of [2, 4, 10]) { step = n * unit; if (step >= max) return step }
  }
}

// How tasks turned out per day / week / month / year. Clicking a column shows that period in the whole report.
export default function PerformanceTrend({ period, userId, from, to, onPeriod, onPick }: {
  period: TrendPeriod
  userId: string
  from: string
  to: string
  onPeriod: (period: TrendPeriod) => void
  onPick: (from: string, to: string) => void
}) {
  const [hover, setHover] = useState<number | null>(null)
  const [asTable, setAsTable] = useState(false)
  const query = new URLSearchParams({ period })
  if (userId) query.set('userId', userId)
  const { data, error } = useApi<{ period: TrendPeriod; rows: TrendRow[] }>(`/reports/trend?${query}`)

  const rows = data?.rows ?? []
  const shownPeriod = data?.period ?? period // the old chart stays until the new one has loaded
  const text = PERIODS.find((p) => p.key === shownPeriod)!
  const current = rows.at(-1)
  const previous = rows.at(-2)
  const change = current && previous && current.score !== null && previous.score !== null ? current.score - previous.score : null
  const top = axisTop(Math.max(0, ...rows.map((r) => r.total)))
  const tip = hover === null ? undefined : rows[hover]

  return (
    <Card
      className="mb-6" title="Performance over time"
      action={data && <button type="button" className="text-xs font-medium text-indigo-600 hover:text-indigo-800" onClick={() => setAsTable(!asTable)}>{asTable ? 'Show chart' : 'Show table'}</button>}
    >
      <div className="flex w-full gap-1 rounded-lg bg-slate-100 p-1 sm:w-max" role="group" aria-label="Performance per">
        {PERIODS.map((p) => (
          <button
            key={p.key} type="button" aria-pressed={period === p.key} onClick={() => { setHover(null); onPeriod(p.key) }}
            className={cx('flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition', period === p.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
          >
            {p.label}
          </button>
        ))}
      </div>

      {error && <div className="mt-4"><Alert>{error}</Alert></div>}
      {!data && !error && <PageLoader />}
      {data && current && (
        <>
          <div className="mt-4">
            <p className="text-xs font-medium text-slate-500">{text.now}: finished on time</p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
              <span className="text-3xl font-semibold text-slate-900">{pct(current.score)}</span>
              <span className="text-sm text-slate-600">
                {current.score === null ? 'No results yet'
                  : change === null ? `No results ${text.before} to compare with`
                    : change === 0 ? `Same as ${text.before}`
                      : `${change > 0 ? '▲ Up' : '▼ Down'} ${Math.abs(change)} points from ${text.before} (${previous!.score}%)`}
              </span>
            </p>
          </div>

          {asTable ? (
            <div className="mt-4 overflow-x-auto">
              <table className="min-w-full text-sm" aria-label="Performance over time">
                <thead className="text-left text-xs text-slate-500">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Period</th>
                    {PARTS.map((p) => <th key={p.key} className="px-2 py-2 text-right font-medium">{p.label}</th>)}
                    <th className="py-2 pl-2 text-right font-medium">Finished on time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {[...rows].reverse().map((r) => (
                    <tr key={r.from}>
                      <td className="whitespace-nowrap py-2 pr-4 text-slate-900">{fullLabel(shownPeriod, r)}</td>
                      {PARTS.map((p) => <td key={p.key} className="px-2 py-2 text-right">{r[p.key]}</td>)}
                      <td className="py-2 pl-2 text-right font-medium">{pct(r.score)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600" aria-label="Colours">
                {PARTS.map((p) => <li key={p.key} className="flex items-center gap-1.5"><span className={cx('size-2.5 rounded-sm', p.color)} />{p.label}</li>)}
              </ul>
              <div className="mt-3 flex gap-2">
                <div className="relative h-44 w-6 shrink-0 text-right text-[11px] tabular-nums text-slate-500" aria-hidden="true">
                  {[top, top / 2, 0].map((n) => <span key={n} className="absolute right-0 -translate-y-1/2" style={{ top: `${100 - (n / top) * 100}%` }}>{n}</span>)}
                </div>
                <div className="relative min-w-0 flex-1" onMouseLeave={() => setHover(null)}>
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-44" aria-hidden="true">
                    <div className="absolute inset-x-0 top-0 border-t border-slate-200" />
                    <div className="absolute inset-x-0 top-1/2 border-t border-slate-200" />
                    <div className="absolute inset-x-0 bottom-0 border-t border-slate-300" />
                  </div>
                  <div className="relative flex">
                    {rows.map((r, i) => {
                      const [line1, line2] = axisLabel(shownPeriod, r.from)
                      const parts = PARTS.filter((p) => r[p.key] > 0)
                      return (
                        <button
                          key={r.from} type="button" onClick={() => onPick(r.from, r.to)} aria-pressed={r.from === from && r.to === to}
                          onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                          aria-label={`${fullLabel(shownPeriod, r)}: ${PARTS.map((p) => `${r[p.key]} ${p.label.toLowerCase()}`).join(', ')}. Finished on time: ${r.score === null ? 'no results' : pct(r.score)}`}
                          className={cx('min-w-0 flex-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-indigo-600', r.from === from && r.to === to ? 'bg-indigo-50' : 'hover:bg-slate-50/80')}
                        >
                          <span className="mx-auto flex h-44 w-3/5 max-w-6 flex-col-reverse gap-0.5">
                            {parts.map((p, n) => <span key={p.key} className={cx('block min-h-0.5', p.color, n === parts.length - 1 && 'rounded-t')} style={{ height: `${(r[p.key] / top) * 100}%` }} />)}
                          </span>
                          <span className="block pt-1.5 text-[11px] leading-tight text-slate-500">{line1}<span className="block">{line2}</span></span>
                        </button>
                      )
                    })}
                  </div>
                  {tip && hover !== null && (
                    <div
                      className={cx('pointer-events-none absolute top-0 z-10 w-44 rounded-lg bg-white p-3 text-xs shadow-lg ring-1 ring-slate-200')}
                      style={hover < rows.length / 2 ? { left: `${((hover + 1) / rows.length) * 100}%` } : { right: `${(1 - hover / rows.length) * 100}%` }}
                    >
                      <p className="font-medium text-slate-900">{fullLabel(shownPeriod, tip)}</p>
                      {[...PARTS].reverse().map((p) => (
                        <p key={p.key} className="mt-1 flex items-center gap-1.5 text-slate-600">
                          <span className={cx('size-2 rounded-sm', p.color)} />{p.label}<span className="ml-auto font-medium tabular-nums text-slate-900">{tip[p.key]}</span>
                        </p>
                      ))}
                      <p className="mt-2 flex justify-between border-t border-slate-100 pt-2 text-slate-600">Finished on time<span className="font-medium text-slate-900">{pct(tip.score)}</span></p>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
          <p className="mt-3 text-xs text-slate-500">
            Tasks are counted by due date. "Finished on time" compares them with late and overdue tasks.{!asTable && ' Click a column to see that period below.'}
          </p>
        </>
      )}
    </Card>
  )
}
