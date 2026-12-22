import { Fragment, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '../auth/useAuth'
import DateRangeBar from '../components/DateRangeBar'
import DownloadButton from '../components/DownloadButton'
import { ClockIcon } from '../components/icons'
import { Alert, Card, EmptyState, PageHeader, PageLoader, SelectField, StatCard } from '../components/ui'
import { daysBetween, formatDay, todayIST } from '../lib/dates'
import { formatMinutes, formatTime, relativeTime } from '../lib/format'
import { cx } from '../lib/styles'
import { useApi } from '../lib/useApi'
import type { AttendanceDay, AttendanceRow, OnlinePerson, User } from '../types'
import { Avatar } from './users/UserBits'

const MAX_DAYS = 92 // the server's limit for attendance
const REFRESH_MS = 60_000

export default function AttendancePage() {
  const { user: me } = useAuth() as { user: User }
  const isEmployee = me.role === 'employee'
  const [params, setParams] = useSearchParams()
  const [today] = useState(() => todayIST())
  const from = params.get('from') || today
  const to = params.get('to') || today
  const userId = params.get('userId') || ''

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
  const summary = useApi<{ users: AttendanceRow[] }>(`/attendance/summary?${query}`, { refreshMs: REFRESH_MS })
  const online = useApi<{ onlineCount: number; users: OnlinePerson[] }>(isEmployee ? null : '/attendance/online', { refreshMs: REFRESH_MS })

  const rows = summary.data?.users ?? []
  const rangeDays = daysBetween(from, to) + 1
  const csv = (path: string) => `${path}?${new URLSearchParams({ ...Object.fromEntries(query), format: 'csv' })}`

  return (
    <>
      <PageHeader
        title={isEmployee ? 'My attendance' : 'Attendance'}
        description="Logged-in time from the app. Times are in IST; overlapping tabs are counted once."
        actions={
          <div className="flex flex-wrap gap-2">
            <DownloadButton path={csv('/attendance/summary')} label="Daily report" disabled={!rows.length} />
            <DownloadButton path={csv('/attendance/sessions')} label="Login sessions" disabled={!rows.length} />
          </div>
        }
      />

      {!isEmployee && <OnlineNow data={online.data} error={online.error} />}

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <DateRangeBar from={from} to={to} maxDays={MAX_DAYS} onChange={(f, t) => update({ from: f, to: t })} />
        {!isEmployee && (
          <SelectField id="att-person" aria-label="Person" value={userId} onChange={(e) => update({ userId: e.target.value || null })}>
            <option value="">Everyone</option>
            {(online.data?.users ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}{u.id === me.id ? ' (me)' : ''}</option>)}
          </SelectField>
        )}
      </div>

      {summary.error && <div className="mb-4"><Alert>{summary.error}</Alert></div>}
      {summary.loading && !summary.data ? (
        <PageLoader label="Loading attendance…" />
      ) : isEmployee || userId ? (
        <PersonDetail row={rows[0]} rangeDays={rangeDays} />
      ) : rows.length === 0 ? (
        <Card><EmptyState icon={<ClockIcon />} title="No attendance in this range" /></Card>
      ) : (
        <TeamTable rows={rows} rangeDays={rangeDays} />
      )}
    </>
  )
}

// ---------- "Who's online now" ----------
function OnlineNow({ data, error }: { data?: { onlineCount: number; users: OnlinePerson[] } | null; error: string | null }) {
  if (error && !data) return <div className="mb-4"><Alert>{error}</Alert></div>
  if (!data) return null
  const on = data.users.filter((u) => u.online)
  const off = data.users.filter((u) => !u.online)
  return (
    <Card className="mb-6" title={<span className="flex items-center gap-2"><span className="size-2 rounded-full bg-emerald-500" />Online now · {data.onlineCount} of {data.users.length}</span>}>
      {on.length === 0 ? (
        <p className="text-sm text-slate-500">Nobody is logged in right now.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {on.map((u) => (
            <li key={u.id} className="flex items-center gap-2 rounded-full bg-emerald-50 py-1 pl-1 pr-3 ring-1 ring-emerald-200">
              <Avatar user={u} />
              <span className="text-sm">
                <span className="font-medium text-slate-900">{u.name}</span>
                {u.onlineSince && <span className="block text-xs text-emerald-700">since {formatTime(u.onlineSince)}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {off.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-700">Not logged in ({off.length})</summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {off.map((u) => (
              <li key={u.id} className="flex justify-between gap-2 rounded-lg px-2 py-1 hover:bg-slate-50">
                <span className="truncate text-slate-700">{u.name}</span>
                <span className="shrink-0 text-xs text-slate-400">{u.lastActiveAt ? `active ${relativeTime(u.lastActiveAt)}` : 'never logged in'}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  )
}

const avg = (r: AttendanceRow) => (r.daysPresent ? Math.round(r.totalMinutes / r.daysPresent) : 0)

// ---------- Everyone: one row per person, click to see their days ----------
function TeamTable({ rows, rangeDays }: { rows: AttendanceRow[]; rangeDays: number }) {
  const [open, setOpen] = useState<number | null>(null)
  const present = rows.filter((r) => r.daysPresent > 0).length
  const total = rows.reduce((s, r) => s + r.totalMinutes, 0)
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label="People present" value={`${present} / ${rows.length}`} hint={rangeDays === 1 ? 'today' : `at least one day of ${rangeDays}`} />
        <StatCard label="Total time" value={formatMinutes(total)} hint="everyone together" />
        <StatCard label="Average per person" value={formatMinutes(present ? Math.round(total / present) : 0)} hint="of those present" />
      </div>
      <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Person</th>
              <th className="px-4 py-3">Days</th>
              <th className="px-4 py-3">Total</th>
              <th className="hidden px-4 py-3 sm:table-cell">Avg / day</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <Fragment key={r.user.id}>
                <tr className="cursor-pointer hover:bg-slate-50" onClick={() => setOpen(open === r.user.id ? null : r.user.id)} aria-expanded={open === r.user.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar user={r.user} />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900">
                          {r.user.name}
                          {r.online && <span className="ml-2 inline-block size-2 rounded-full bg-emerald-500" title="online now" aria-label="online now" />}
                        </p>
                        <p className="truncate text-xs text-slate-500">{r.user.position || r.user.role}{!r.user.isActive && ' · deactivated'}</p>
                      </div>
                    </div>
                  </td>
                  <td className={cx('px-4 py-3', r.daysPresent ? 'text-slate-900' : 'text-slate-400')}>{r.daysPresent ? `${r.daysPresent} / ${rangeDays}` : 'Absent'}</td>
                  <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">{formatMinutes(r.totalMinutes)}</td>
                  <td className="hidden whitespace-nowrap px-4 py-3 text-slate-600 sm:table-cell">{r.daysPresent ? formatMinutes(avg(r)) : '—'}</td>
                </tr>
                {open === r.user.id && (
                  <tr>
                    <td colSpan={4} className="bg-slate-50 px-4 py-3">
                      {r.days.length ? <DayList days={r.days} /> : <p className="text-sm text-slate-500">No logins in this range.</p>}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">Click a person to see each day.</p>
    </>
  )
}

// ---------- One person (an employee's own page, or a chosen person) ----------
function PersonDetail({ row, rangeDays }: { row?: AttendanceRow; rangeDays: number }) {
  if (!row) return <Card><EmptyState icon={<ClockIcon />} title="No attendance in this range" /></Card>
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Days present" value={`${row.daysPresent} / ${rangeDays}`} />
        <StatCard label="Total time" value={formatMinutes(row.totalMinutes)} />
        <StatCard label="Average per day" value={row.daysPresent ? formatMinutes(avg(row)) : '—'} />
        <StatCard label="Right now" value={row.online ? 'Online' : 'Offline'} tone={row.online ? 'emerald' : 'slate'} />
      </div>
      <Card title={`${row.user.name} — day by day`}>
        {row.days.length ? <DayList days={row.days} /> : <EmptyState icon={<ClockIcon />} title="No logins in this range" />}
      </Card>
    </>
  )
}

function DayList({ days }: { days: AttendanceDay[] }) {
  const longest = Math.max(...days.map((d) => d.workedMinutes), 1)
  return (
    <ul className="divide-y divide-slate-100">
      {[...days].reverse().map((d) => (
        <li key={d.date} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-3 py-2 text-sm">
          <span className="font-medium text-slate-900">{formatDay(d.date)}</span>
          <span className="min-w-0">
            <span className="block text-xs text-slate-500">
              {formatTime(d.firstLogin)} – {d.lastLogout ? formatTime(d.lastLogout) : <span className="text-emerald-600">still working</span>}
              {d.sessions > 1 && ` · ${d.sessions} logins`}
            </span>
            <span className="mt-1 block h-1.5 rounded-full bg-slate-100">
              <span className="block h-1.5 rounded-full bg-indigo-500" style={{ width: `${(d.workedMinutes / longest) * 100}%` }} />
            </span>
          </span>
          <span className="whitespace-nowrap font-medium text-slate-900">{formatMinutes(d.workedMinutes)}</span>
        </li>
      ))}
    </ul>
  )
}
