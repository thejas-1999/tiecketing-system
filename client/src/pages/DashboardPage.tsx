import { Link } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { AlertIcon, CalendarIcon, CheckIcon, ClockIcon, TasksIcon } from '../components/icons'
import { Alert, Badge, Button, Card, EmptyState, PageHeader, PageLoader, StatCard } from '../components/ui'
import { PRIORITY_TONE, STATUS_TONE } from '../lib/styles'
import { formatDateTime, formatMinutes, relativeTime, STATUS_LABEL } from '../lib/format'
import { useApi } from '../lib/useApi'
import type { Dashboard, TaskBrief } from '../types'

function greeting() {
  const hour = Number(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }))
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}

function TaskRow({ task, showAssignee, overdue }: { task: TaskBrief; showAssignee: boolean; overdue?: boolean }) {
  return (
    <li className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-slate-900">{task.title}</p>
        <p className="text-xs text-slate-500">
          {showAssignee && <>{task.assignedTo.name} · </>}
          <span className={overdue ? 'font-medium text-rose-600' : undefined}>
            {overdue ? 'Was due' : 'Due'} {relativeTime(task.deadline)}
          </span>
          {' · '}{formatDateTime(task.deadline)}
        </p>
      </div>
      <div className="flex shrink-0 gap-1.5">
        <Badge tone={PRIORITY_TONE[task.priority]}>{task.priority}</Badge>
        <Badge tone={STATUS_TONE[task.status]}>{STATUS_LABEL[task.status]}</Badge>
      </div>
    </li>
  )
}

export default function DashboardPage() {
  const { user } = useAuth()
  const { data, error, loading, reload } = useApi<Dashboard>('/dashboard', { refreshMs: 60_000 })

  if (loading && !data) return <PageLoader label="Loading dashboard…" />
  if (error && !data) {
    return <Alert>{error} <button className="ml-2 font-semibold underline" onClick={reload}>Try again</button></Alert>
  }
  if (!data || !user) return null

  const { tasks, people, workload, myAttendance } = data
  const isEmployee = data.role === 'employee'
  const firstName = user.name.split(' ')[0]

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        description={isEmployee ? 'Here is your work at a glance.' : data.role === 'admin' ? 'Here is the whole office at a glance.' : 'Here is your team at a glance.'}
        actions={<Link to="/tasks"><Button variant="secondary">{isEmployee ? 'View my tasks' : 'View tasks'}</Button></Link>}
      />

      {tasks.overdue > 0 && (
        <div className="mb-6">
          <Alert tone="rose">
            <strong>{tasks.overdue} task{tasks.overdue > 1 ? 's are' : ' is'} past the deadline.</strong>{' '}
            {isEmployee ? 'Please finish or update them.' : 'Follow up or reassign them.'}
          </Alert>
        </div>
      )}

      {/* Stat tiles: 2 per row on phones, 4 on desktop */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Open tasks" value={tasks.pending + tasks.inProgress} hint={`${tasks.inProgress} in progress`} tone="indigo" icon={<TasksIcon className="size-4" />} />
        <StatCard label="Overdue" value={tasks.overdue} hint="past the deadline" tone="rose" icon={<AlertIcon className="size-4" />} />
        <StatCard label="Due today" value={tasks.dueToday} hint={`${tasks.dueThisWeek} due this week`} tone="amber" icon={<CalendarIcon className="size-4" />} />
        <StatCard label="Completed" value={tasks.completedThisWeek} hint={`this week · ${tasks.completedToday} today`} tone="emerald" icon={<CheckIcon className="size-4" />} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Overdue" action={tasks.overdue > 5 ? <Link to="/tasks?overdue=true" className="text-xs font-medium text-indigo-600 hover:underline">See all {tasks.overdue}</Link> : undefined}>
            {data.overdueTasks.length
              ? <ul className="divide-y divide-slate-100">{data.overdueTasks.map((t) => <TaskRow key={t.id} task={t} showAssignee={!isEmployee} overdue />)}</ul>
              : <EmptyState title="Nothing overdue" description="All deadlines are on track." icon={<CheckIcon />} />}
          </Card>
          <Card title="Coming up">
            {data.upcoming.length
              ? <ul className="divide-y divide-slate-100">{data.upcoming.map((t) => <TaskRow key={t.id} task={t} showAssignee={!isEmployee} />)}</ul>
              : <EmptyState title="No upcoming deadlines" icon={<CalendarIcon />} />}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="My hours">
            <dl className="grid grid-cols-2 gap-4">
              <div>
                <dt className="text-xs text-slate-500">Today</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{formatMinutes(myAttendance.todayMinutes)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">This week</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-900">{formatMinutes(myAttendance.weekMinutes)}</dd>
              </div>
            </dl>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500">
              <ClockIcon className="size-3.5" /> {myAttendance.daysPresentThisWeek} day(s) present this week
            </p>
          </Card>

          {people && (
            <Card title={data.role === 'admin' ? 'People' : 'My team'}>
              <dl className="grid grid-cols-2 gap-4 text-sm">
                {data.role === 'admin' ? (
                  <>
                    <div><dt className="text-xs text-slate-500">Managers</dt><dd className="mt-1 text-xl font-semibold">{people.managers}</dd></div>
                    <div><dt className="text-xs text-slate-500">Employees</dt><dd className="mt-1 text-xl font-semibold">{people.employees}</dd></div>
                  </>
                ) : (
                  <div><dt className="text-xs text-slate-500">Team members</dt><dd className="mt-1 text-xl font-semibold">{people.teamSize}</dd></div>
                )}
                <div>
                  <dt className="text-xs text-slate-500">Online now</dt>
                  <dd className="mt-1 flex items-center gap-2 text-xl font-semibold">
                    <span className="size-2 rounded-full bg-emerald-500" />{people.onlineNow}
                  </dd>
                </div>
              </dl>
            </Card>
          )}
        </div>
      </div>

      {workload && (
        <Card title="Workload" className="mt-6">
          {workload.length === 0 ? (
            <EmptyState title="No team members yet" description="Add people on the Users page." />
          ) : (
            <>
              {/* Phones: stacked cards */}
              <ul className="space-y-3 md:hidden">
                {workload.map((w) => (
                  <li key={w.user.id} className="rounded-lg border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <p className="flex items-center gap-2 text-sm font-medium text-slate-900">
                        <span className={`size-2 rounded-full ${w.online ? 'bg-emerald-500' : 'bg-slate-300'}`} />{w.user.name}
                      </p>
                      {w.overdue > 0 && <Badge tone="rose">{w.overdue} overdue</Badge>}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{w.open} open · {w.inProgress} in progress · {w.completedThisWeek} done this week</p>
                  </li>
                ))}
              </ul>
              {/* Tablet / desktop: table */}
              <div className="-mx-5 -mb-5 hidden overflow-x-auto md:block">
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5">Person</th>
                      <th className="px-5 py-2.5 text-right">Open</th>
                      <th className="px-5 py-2.5 text-right">In progress</th>
                      <th className="px-5 py-2.5 text-right">Overdue</th>
                      <th className="px-5 py-2.5 text-right">Done this week</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workload.map((w) => (
                      <tr key={w.user.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2.5">
                            <span className={`size-2 rounded-full ${w.online ? 'bg-emerald-500' : 'bg-slate-300'}`} title={w.online ? 'Online' : 'Offline'} />
                            <span className="font-medium text-slate-900">{w.user.name}</span>
                            <span className="text-xs text-slate-500">{w.user.position}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">{w.open}</td>
                        <td className="px-5 py-3 text-right tabular-nums">{w.inProgress}</td>
                        <td className={`px-5 py-3 text-right tabular-nums ${w.overdue ? 'font-semibold text-rose-600' : ''}`}>{w.overdue}</td>
                        <td className="px-5 py-3 text-right tabular-nums">{w.completedThisWeek}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}
    </>
  )
}
