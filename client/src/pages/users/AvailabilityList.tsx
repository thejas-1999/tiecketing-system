import { Link } from 'react-router'
import { CheckIcon, ClockIcon } from '../../components/icons'
import { Alert, Button, Card, EmptyState, PageLoader } from '../../components/ui'
import { formatDate, formatDateTime, formatDuration, formatMinutes } from '../../lib/format'
import { cx } from '../../lib/styles'
import { useApi } from '../../lib/useApi'
import type { Availability, User } from '../../types'
import { Avatar, RoleBadge } from './UserBits'

// Refresh the "free for …" numbers every minute while the tab is open
const REFRESH_MS = 60_000

// The "No tasks" tab: people with no unfinished tasks, since when, and how long they were
// logged in meanwhile. Admin: managers + employees · Manager: everyone below them.
export default function AvailabilityList({ me, role, managerId, search }: {
  me: User
  role: string
  managerId: string
  search: string
}) {
  const query = new URLSearchParams({ free: 'true' })
  if (role && role !== 'admin') query.set('role', role)
  if (managerId) query.set('managerId', managerId)
  const { data, error, loading, reload } = useApi<{ people: Availability[]; summary: { total: number; free: number }; lookbackDays: number }>(
    role === 'admin' ? null : `/users/availability?${query}`,
    { refreshMs: REFRESH_MS },
  )

  const text = search.toLowerCase()
  const people = (data?.people ?? []).filter((p) => !text || p.name.toLowerCase().includes(text))
  const isAdmin = me.role === 'admin'
  const giveTask = (p: Availability) => `/tasks?new=1&assignTo=${p.id}`

  if (role === 'admin') {
    return <Card><EmptyState title="The admin doesn't take tasks" description="Choose another role filter." /></Card>
  }
  if (error && !data) return <Alert>{error} <button className="ml-2 font-semibold underline" onClick={reload}>Try again</button></Alert>
  if (loading && !data) return <PageLoader label="Checking who is free…" />
  if (!data) return null

  return (
    <>
      <div className="mb-4 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:flex sm:items-center sm:justify-between">
        <p className="text-sm text-slate-700">
          <span className="text-2xl font-semibold text-slate-900">{data.summary.free}</span>
          <span className="ml-1">of {data.summary.total} {isAdmin ? 'people' : 'team members'} have no unfinished tasks.</span>
        </p>
        <p className="mt-1 text-xs text-slate-500 sm:mt-0">
          Managers are alerted every hour when an employee has been logged in with no tasks for over 2 hours.
        </p>
      </div>

      {people.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CheckIcon />}
            title={search ? 'Nobody matches this search' : 'Everyone has work'}
            description={search ? 'Try another name.' : 'Nobody is without tasks right now.'}
          />
        </Card>
      ) : (
        <>
          {/* Phones: cards */}
          <ul className="space-y-3 md:hidden">
            {people.map((p) => (
              <li key={p.id} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
                <div className="flex items-center gap-3">
                  <Avatar user={{ ...p, isActive: true }} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{p.name}</p>
                    <p className="truncate text-xs text-slate-500">{p.position || (p.reportsTo && p.reportsTo.id !== me.id ? `Team: ${p.reportsTo.name}` : '')}</p>
                  </div>
                  <RoleBadge role={p.role} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="text-xs text-slate-500">Free for</dt><dd className="font-medium text-slate-900">{formatDuration(p.freeMinutes ?? 0)}</dd></div>
                  <div><dt className="text-xs text-slate-500">Logged in meanwhile</dt><dd className="font-medium text-slate-900"><OnlineTime p={p} /></dd></div>
                </dl>
                <p className="mt-2 truncate text-xs text-slate-500">{lastTaskText(p)}</p>
                <Link to={giveTask(p)} className="mt-3 block"><Button className="w-full" variant="secondary">Give a task</Button></Link>
              </li>
            ))}
          </ul>

          {/* Tablet / desktop: table */}
          <div className="hidden overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200 md:block">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Person</th>
                  <th className="px-4 py-3">Free since</th>
                  <th className="px-4 py-3">Logged in meanwhile</th>
                  <th className="px-4 py-3">Last task finished</th>
                  <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {people.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar user={{ ...p, isActive: true }} />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900">{p.name}</p>
                          <p className="truncate text-xs text-slate-500">
                            {[p.role === 'manager' ? 'Manager' : p.position, p.reportsTo && p.reportsTo.id !== me.id && `${p.reportsTo.name}'s team`].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <p className="font-medium text-slate-900">{formatDuration(p.freeMinutes ?? 0)}</p>
                      <p className="text-xs text-slate-500">since {p.freeSince && formatDateTime(p.freeSince)}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3"><OnlineTime p={p} /></td>
                    <td className="max-w-xs truncate px-4 py-3 text-slate-600">{lastTaskText(p)}</td>
                    <td className="px-4 py-3 text-right">
                      <Link to={giveTask(p)}><Button variant="secondary" className="py-1.5">Give a task</Button></Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            "Logged in meanwhile" counts time with the app open since they became free (at most the last {data.lookbackDays} days).
          </p>
        </>
      )}
    </>
  )
}

function OnlineTime({ p }: { p: Availability }) {
  const mins = p.onlineMinutesWhileFree ?? 0
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cx(mins >= 120 ? 'font-medium text-amber-700' : 'text-slate-900')}>{formatMinutes(mins)}</span>
      {p.online && (
        <span className="inline-flex items-center gap-1 text-xs text-emerald-600">
          <span className="size-1.5 rounded-full bg-emerald-500" /> online now
        </span>
      )}
      {!p.online && mins === 0 && <ClockIcon className="size-3.5 text-slate-300" aria-label="not logged in" />}
    </span>
  )
}

const lastTaskText = (p: Availability) =>
  p.lastCompletedTask
    ? `“${p.lastCompletedTask.title}” · ${formatDate(p.lastCompletedTask.completedAt)}`
    : 'Has never had a task'
