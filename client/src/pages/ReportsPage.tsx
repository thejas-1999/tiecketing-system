import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '../auth/useAuth'
import DateRangeBar from '../components/DateRangeBar'
import DownloadButton from '../components/DownloadButton'
import { ChartIcon } from '../components/icons'
import { Alert, Badge, Card, EmptyState, PageHeader, PageLoader, SelectField, StatCard } from '../components/ui'
import { startOfMonth, todayIST } from '../lib/dates'
import { formatDateTime } from '../lib/format'
import { cx } from '../lib/styles'
import { useApi } from '../lib/useApi'
import type { PersonRef, Task, TaskResult, TaskStats, TrendPeriod, User } from '../types'
import PerformanceTrend from './PerformanceTrend'
import { PriorityBadge } from './tasks/TaskBadges'
import { Avatar } from './users/UserBits'

const MAX_DAYS = 366 // the server's limit for reports

const RESULT: Record<TaskResult, { label: string; tone: 'emerald' | 'amber' | 'rose' | 'slate' }> = {
  on_time: { label: 'On time', tone: 'emerald' },
  late: { label: 'Late', tone: 'amber' },
  overdue: { label: 'Overdue', tone: 'rose' },
  open: { label: 'Open', tone: 'slate' },
}
const RESULT_TABS: (TaskResult | 'all')[] = ['all', 'on_time', 'late', 'overdue', 'open']

const hours = (h: number | null) => (h === null ? '—' : h < 24 ? `${h} h` : `${Math.round((h / 24) * 10) / 10} days`)
const pct = (p: number | null) => (p === null ? '—' : `${p}%`)

export default function ReportsPage() {
  const { user: me } = useAuth() as { user: User }
  const isEmployee = me.role === 'employee'
  const [params, setParams] = useSearchParams()
  const [today] = useState(() => todayIST())
  const from = params.get('from') || startOfMonth(today)
  const to = params.get('to') || today
  const userId = params.get('userId') || ''
  const period = (['day', 'week', 'month', 'year'] as const).find((p) => p === params.get('period')) ?? 'month' as TrendPeriod
  const [result, setResult] = useState<TaskResult | 'all'>('all')

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true })
  }

  const query = new URLSearchParams({ from, to })
  if (userId) query.set('userId', userId)
  const perf = useApi<{ users: (TaskStats & { user: PersonRef })[]; totals: TaskStats }>(`/reports/tasks?${query}`)
  const list = useApi<{ tasks: (Task & { result: TaskResult })[] }>(`/reports/task-list?${query}`)
  // People for the filter: admin → everyone; manager → their team (+ themselves, added below)
  const people = useApi<{ users: User[] }>(isEmployee ? null : '/users')
  const peopleList = [...(me.role === 'manager' ? [me] : []), ...(people.data?.users ?? []).filter((u) => u.isApproved !== false)]

  const totals = perf.data?.totals
  const tasks = list.data?.tasks ?? []
  const counts = Object.fromEntries(RESULT_TABS.map((k) => [k, k === 'all' ? tasks.length : tasks.filter((t) => t.result === k).length]))
  const shown = result === 'all' ? tasks : tasks.filter((t) => t.result === result)
  const csv = (path: string) => `${path}?${new URLSearchParams({ ...Object.fromEntries(query), format: 'csv' })}`
  const showPeople = !isEmployee && !userId

  return (
    <>
      <PageHeader
        title={isEmployee ? 'My report' : 'Reports'}
        description="How tasks went in the chosen dates: finished on time or late, and what is still open."
        actions={
          <div className="flex flex-wrap gap-2">
            <DownloadButton path={csv('/reports/tasks')} label="Performance" disabled={!perf.data} />
            <DownloadButton path={csv('/reports/task-list')} label="Task list" disabled={!list.data} />
          </div>
        }
      />

      <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <DateRangeBar from={from} to={to} maxDays={MAX_DAYS} onChange={(f, t) => update({ from: f, to: t })} />
        {!isEmployee && (
          <SelectField id="rep-person" aria-label="Person" value={userId} onChange={(e) => update({ userId: e.target.value || null })}>
            <option value="">Everyone</option>
            {peopleList.filter((u) => u.role !== 'admin').map((u) => <option key={u.id} value={u.id}>{u.name}{u.id === me.id ? ' (me)' : ''}</option>)}
          </SelectField>
        )}
      </div>

      <PerformanceTrend period={period} userId={userId} from={from} to={to}
        onPeriod={(p) => update({ period: p })} onPick={(f, t) => update({ from: f, to: t })} />

      {(perf.error || list.error) && <div className="mb-4"><Alert>{perf.error || list.error}</Alert></div>}

      {perf.loading && !perf.data ? <PageLoader label="Building the report…" /> : totals && (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <StatCard label="Assigned" value={totals.assigned} hint="new tasks in these dates" />
          <StatCard label="Completed" value={totals.completed} hint={`${totals.completedOnTime} on time · ${totals.completedLate} late`} tone="emerald" />
          <StatCard label="On-time rate" value={pct(totals.onTimeRate)} hint="of completed tasks" tone={totals.onTimeRate !== null && totals.onTimeRate < 70 ? 'amber' : 'indigo'} />
          <StatCard label="Avg. time to finish" value={hours(totals.avgCompletionHours)} hint="from created to completed" />
          <StatCard label="Overdue now" value={totals.overdueNow} hint={`${totals.openNow} open now`} tone={totals.overdueNow ? 'rose' : 'slate'} />
        </div>
      )}

      {showPeople && perf.data && (
        <Card className="mb-6" title="By person">
          {perf.data.users.length === 0 ? (
            <EmptyState icon={<ChartIcon />} title="Nobody to report on yet" />
          ) : (
            <div className="-mx-5 -my-4 overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Person</th>
                    <th className="px-4 py-3 text-right">Assigned</th>
                    <th className="px-4 py-3 text-right">Completed</th>
                    <th className="px-4 py-3">On time</th>
                    <th className="hidden px-4 py-3 text-right md:table-cell">Avg. to finish</th>
                    <th className="px-4 py-3 text-right">Open / overdue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[...perf.data.users].sort((a, b) => b.completed - a.completed || a.user.name.localeCompare(b.user.name)).map((r) => (
                    <tr key={r.user.id} className="cursor-pointer hover:bg-slate-50" onClick={() => update({ userId: String(r.user.id) })}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar user={r.user} />
                          <span className="whitespace-nowrap font-medium text-slate-900">{r.user.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">{r.assigned}</td>
                      <td className="px-4 py-3 text-right">{r.completed}</td>
                      <td className="px-4 py-3"><RateBar rate={r.onTimeRate} /></td>
                      <td className="hidden whitespace-nowrap px-4 py-3 text-right text-slate-600 md:table-cell">{hours(r.avgCompletionHours)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {r.openNow}{r.overdueNow > 0 && <span className="ml-1 font-medium text-rose-600">/ {r.overdueNow}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <Card title="Tasks due in these dates">
        <div className="no-scrollbar -mx-5 mb-3 overflow-x-auto px-5">
          <div className="flex w-max gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Filter by result">
            {RESULT_TABS.map((k) => (
              <button
                key={k} type="button" aria-pressed={result === k} onClick={() => setResult(k)}
                className={cx('whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition', result === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
              >
                {k === 'all' ? 'All' : RESULT[k].label} <span className="text-xs text-slate-400">{counts[k]}</span>
              </button>
            ))}
          </div>
        </div>
        {list.loading && !list.data ? <PageLoader /> : shown.length === 0 ? (
          <EmptyState icon={<ChartIcon />} title={tasks.length ? 'No tasks with this result' : 'No tasks were due in these dates'} />
        ) : (
          <ul className="-mx-5 -mb-4 divide-y divide-slate-100">
            {shown.map((t) => (
              <li key={t.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">{t.title}</p>
                  <p className="text-xs text-slate-500">
                    {!isEmployee && `${t.assignedTo.name} · `}due {formatDateTime(t.deadline)}
                    {t.completedAt && ` · done ${formatDateTime(t.completedAt)}`}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <PriorityBadge priority={t.priority} />
                  <Badge tone={RESULT[t.result].tone}>{RESULT[t.result].label}</Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}

function RateBar({ rate }: { rate: number | null }) {
  if (rate === null) return <span className="text-slate-400">—</span>
  const tone = rate >= 80 ? 'bg-emerald-500' : rate >= 50 ? 'bg-amber-500' : 'bg-rose-500'
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-16 rounded-full bg-slate-100"><span className={cx('block h-1.5 rounded-full', tone)} style={{ width: `${rate}%` }} /></span>
      <span className="text-xs font-medium text-slate-700">{rate}%</span>
    </span>
  )
}
