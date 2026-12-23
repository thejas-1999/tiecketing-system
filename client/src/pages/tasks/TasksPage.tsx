import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '../../auth/useAuth'
import { TasksIcon } from '../../components/icons'
import { ConfirmDialog } from '../../components/Modal'
import { Alert, Button, Card, EmptyState, PageHeader, PageLoader, SelectField } from '../../components/ui'
import { formatDateTime, relativeTime } from '../../lib/format'
import { cx } from '../../lib/styles'
import { canCreateTasks, nextStepFor, STEP_LABEL } from '../../lib/taskRules'
import { useToast } from '../../lib/toast'
import { useApi } from '../../lib/useApi'
import type { PersonBrief, Task, User } from '../../types'
import { OverdueBadge, PriorityBadge, StatusBadge } from './TaskBadges'
import TaskDetailModal from './TaskDetailModal'
import TaskFormModal from './TaskFormModal'
import { useTaskActions } from './useTaskActions'

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'completed', label: 'Completed' },
  { key: 'overdue', label: 'Overdue' },
] as const
type TabKey = (typeof TABS)[number]['key']

const SEARCH_DELAY_MS = 300

// Marks one copy of a task that was given to several people
const SharedTag = ({ people }: { people: number }) => (
  <span className="ml-2 whitespace-nowrap rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">{people} people</span>
)

export default function TasksPage() {
  const { user } = useAuth() as { user: User }
  const [params, setParams] = useSearchParams()

  // ---- Filters live in the URL (?status=pending&search=report) so links and Back work ----
  const tab: TabKey = params.get('overdue') === 'true' ? 'overdue' : ((params.get('status') as TabKey) || 'all')
  const priority = params.get('priority') || ''
  const assignee = params.get('assignedToId') || ''
  const search = params.get('search') || ''

  function updateParams(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    setParams(next, { replace: true })
  }
  const selectTab = (key: TabKey) =>
    updateParams({ status: key === 'all' || key === 'overdue' ? null : key, overdue: key === 'overdue' ? 'true' : null })

  // Search box: wait until typing pauses before asking the server
  const [searchInput, setSearchInput] = useState(search)
  const searchTimer = useRef<number | undefined>(undefined)
  function onSearchChange(value: string) {
    setSearchInput(value)
    window.clearTimeout(searchTimer.current)
    searchTimer.current = window.setTimeout(() => updateParams({ search: value.trim() || null }), SEARCH_DELAY_MS)
  }

  const query = new URLSearchParams()
  if (tab === 'overdue') query.set('overdue', 'true')
  else if (tab !== 'all') query.set('status', tab)
  if (priority) query.set('priority', priority)
  if (assignee) query.set('assignedToId', assignee)
  if (search) query.set('search', search)
  const { data, error, loading, reload } = useApi<{ tasks: Task[] }>(`/tasks?${query}`)

  // People the user can assign to (admin: managers + employees · manager: own team)
  const canCreate = canCreateTasks(user)
  const people = useApi<{ users: PersonBrief[] }>(canCreate ? '/users?active=true' : null)
  const assignees = (people.data?.users ?? []).filter((u) => u.role !== 'admin' && u.id !== user.id)

  // ---- Dialogs ----
  const [form, setForm] = useState<{ task?: Task } | null>(null) // null = closed
  // "Give a task" on the Users page links here with ?new=1&assignTo=ID
  const newFromLink = canCreate && params.get('new') === '1'
  const assignTo = Number(params.get('assignTo')) || undefined
  const closeForm = () => { setForm(null); if (newFromLink) updateParams({ new: null, assignTo: null }) }
  const [toDelete, setToDelete] = useState<Task | null>(null)
  const [deleteForAll, setDeleteForAll] = useState(false)
  const toast = useToast()

  // The open task is in the URL too (?task=12) — that's how a notification opens its task.
  // If it isn't in the current list (other tab, or filtered out), fetch it on its own.
  const tasks = data?.tasks ?? []
  const taskParam = Number(params.get('task')) || null
  const inList = tasks.find((t) => t.id === taskParam) ?? null
  const single = useApi<{ task: Task }>(taskParam && data && !inList ? `/tasks/${taskParam}` : null)
  const selected = inList ?? (single.data?.task.id === taskParam ? single.data.task : null) // always the latest version
  const openTask = (id: number) => updateParams({ task: String(id) })
  const closeTask = () => updateParams({ task: null })

  // Opened a link to a task you can't see (deleted, or now someone else's) → explain, don't break
  const singleError = single.error
  useEffect(() => {
    if (!singleError) return
    toast.show('That task is no longer available to you.', 'info')
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      next.delete('task')
      return next
    }, { replace: true })
  }, [singleError, toast, setParams])

  const reloadAll = () => { reload(); if (taskParam && !inList) single.reload() }
  const { changeStatus, remove, passOn, busyId } = useTaskActions(reloadAll)
  const showAssignee = user.role !== 'employee'
  const filtersActive = tab !== 'all' || priority || assignee || search

  return (
    <>
      <PageHeader
        title={user.role === 'employee' ? 'My tasks' : 'Tasks'}
        description={user.role === 'employee' ? 'Tasks assigned to you. Start them, then mark them complete.' : user.role === 'manager' ? 'Tasks of your team and tasks assigned to you.' : 'Every task in the office.'}
        actions={canCreate && <Button onClick={() => setForm({})}>+ New task</Button>}
      />

      {/* Status tabs — scroll sideways on small phones */}
      <div className="no-scrollbar -mx-4 mb-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <nav className="flex w-max gap-1 rounded-lg bg-slate-100 p-1" aria-label="Filter by status">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => selectTab(t.key)}
              aria-pressed={tab === t.key}
              className={cx(
                'whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition',
                tab === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900',
                t.key === 'overdue' && tab === t.key && 'text-rose-600',
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Search + dropdown filters */}
      <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div>
          <label htmlFor="task-search" className="sr-only">Search tasks</label>
          <input
            id="task-search" type="search" value={searchInput} onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search by title…"
            className="block w-full rounded-lg border-0 px-3 py-2 text-sm shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600"
          />
        </div>
        <SelectField id="filter-priority" aria-label="Priority" value={priority} onChange={(e) => updateParams({ priority: e.target.value || null })}>
          <option value="">Any priority</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </SelectField>
        {showAssignee && (
          <SelectField id="filter-assignee" aria-label="Assigned to" value={assignee} onChange={(e) => updateParams({ assignedToId: e.target.value || null })}>
            <option value="">Anyone</option>
            {user.role === 'manager' && <option value={user.id}>Me</option>}
            {assignees.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </SelectField>
        )}
      </div>

      {error && <div className="mb-4"><Alert>{error} <button className="ml-2 font-semibold underline" onClick={reload}>Try again</button></Alert></div>}

      {loading && !data ? (
        <PageLoader label="Loading tasks…" />
      ) : tasks.length === 0 ? (
        <Card>
          <EmptyState
            icon={<TasksIcon />}
            title={filtersActive ? 'No tasks match these filters' : user.role === 'employee' ? 'No tasks assigned to you yet' : 'No tasks yet'}
            description={filtersActive ? 'Try another tab or clear the search.' : canCreate ? 'Create the first one with “New task”.' : undefined}
          />
        </Card>
      ) : (
        <>
          <p className="mb-2 text-xs text-slate-500" aria-live="polite">{tasks.length} task{tasks.length === 1 ? '' : 's'}{loading && ' · updating…'}</p>

          {/* Phones: cards */}
          <ul className="space-y-3 md:hidden">
            {tasks.map((t) => {
              const step = nextStepFor(user, t)
              return (
                <li key={t.id} className={cx('rounded-xl bg-white p-4 shadow-sm ring-1', t.isOverdue ? 'ring-rose-200' : 'ring-slate-200')}>
                  <button className="block w-full text-left" onClick={() => openTask(t.id)}>
                    <p className="font-medium text-slate-900">{t.title}{!!t.others?.length && <SharedTag people={t.others.length + 1} />}</p>
                    <p className={cx('mt-1 text-xs', t.isOverdue ? 'font-medium text-rose-600' : 'text-slate-500')}>
                      Due {formatDateTime(t.deadline)}{showAssignee && ` · ${t.assignedTo.name}`}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <StatusBadge status={t.status} /><PriorityBadge priority={t.priority} />{t.isOverdue && <OverdueBadge />}
                    </div>
                  </button>
                  {step && (
                    <Button className="mt-3 w-full" variant={step === 'completed' ? 'primary' : 'secondary'} loading={busyId === t.id} onClick={() => changeStatus(t, step)}>
                      {STEP_LABEL[step]}
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>

          {/* Tablet / desktop: table */}
          <div className="hidden overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200 md:block">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Task</th>
                  {showAssignee && <th className="px-4 py-3">Assigned to</th>}
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Deadline</th>
                  <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tasks.map((t) => {
                  const step = nextStepFor(user, t)
                  return (
                    <tr key={t.id} className={cx('cursor-pointer hover:bg-slate-50', t.isOverdue && 'bg-rose-50/40')} onClick={() => openTask(t.id)}>
                      <td className="max-w-xs px-4 py-3">
                        <div className="flex items-center"><p className="truncate font-medium text-slate-900">{t.title}</p>{!!t.others?.length && <SharedTag people={t.others.length + 1} />}</div>
                        {t.description && <p className="truncate text-xs text-slate-500">{t.description}</p>}
                      </td>
                      {showAssignee && <td className="whitespace-nowrap px-4 py-3 text-slate-700">{t.assignedTo.name}</td>}
                      <td className="px-4 py-3"><PriorityBadge priority={t.priority} /></td>
                      <td className="px-4 py-3"><StatusBadge status={t.status} /></td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <p className={t.isOverdue ? 'font-medium text-rose-600' : 'text-slate-700'}>{formatDateTime(t.deadline)}</p>
                        {t.isOverdue ? <OverdueBadge /> : t.status !== 'completed' && <p className="text-xs text-slate-500">{relativeTime(t.deadline)}</p>}
                      </td>
                      <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        {step && (
                          <Button variant={step === 'completed' ? 'primary' : 'secondary'} className="py-1.5" loading={busyId === t.id} onClick={() => changeStatus(t, step)}>
                            {STEP_LABEL[step]}
                          </Button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {selected && (
        <TaskDetailModal
          key={selected.id}
          task={selected}
          user={user}
          busy={busyId === selected.id}
          onClose={closeTask}
          onStatus={(status) => changeStatus(selected, status)}
          onEdit={() => { setForm({ task: selected }); closeTask() }}
          onDelete={() => { setToDelete(selected); setDeleteForAll(false); closeTask() }}
          onOpen={openTask}
          onPassOn={async (toId, toName) => { if (await passOn(selected, toId, toName)) closeTask() }}
        />
      )}

      {(form || newFromLink) && (
        <TaskFormModal
          task={form?.task} assignees={assignees} defaultAssigneeId={form ? undefined : assignTo}
          onClose={closeForm} onSaved={reloadAll}
        />
      )}

      <ConfirmDialog
        open={!!toDelete}
        title="Delete this task?"
        message={<>“{toDelete?.title}” will be removed for good. {toDelete && toDelete.status !== 'completed' && `${toDelete.assignedTo.name} will be told it was deleted.`}
          {!!toDelete?.others?.length && (
            <label className="mt-3 flex items-start gap-3 rounded-lg bg-slate-50 p-3 text-slate-700">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-indigo-600" checked={deleteForAll} onChange={(e) => setDeleteForAll(e.target.checked)} />
              <span>Delete it for everyone, also finished copies ({toDelete.others.map((o) => o.name).join(', ')})</span>
            </label>
          )}
        </>}
        confirmLabel="Delete task"
        loading={!!toDelete && busyId === toDelete.id}
        onCancel={() => setToDelete(null)}
        onConfirm={async () => { if (toDelete && (await remove(toDelete, deleteForAll))) setToDelete(null) }}
      />
    </>
  )
}
