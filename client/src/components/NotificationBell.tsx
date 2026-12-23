import { useEffect, useRef, useState } from 'react'
import type { ComponentType, SVGProps } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api, errorMessage } from '../lib/api'
import { formatDateTime, relativeTime } from '../lib/format'
import { cx } from '../lib/styles'
import { useToast } from '../lib/toast'
import { useUnreadCount } from '../lib/useUnreadCount'
import type { AppNotification, NotificationType } from '../types'
import { AlertIcon, BellIcon, CheckIcon, ClockIcon, PencilIcon, TasksIcon, UserMinusIcon, UsersIcon } from './icons'
import { Spinner } from './ui'

const LIST_LIMIT = 20

// How each kind of notification looks
const KIND: Record<NotificationType, { icon: ComponentType<SVGProps<SVGSVGElement>>; tone: string; label: string }> = {
  task_assigned: { icon: TasksIcon, tone: 'bg-indigo-100 text-indigo-600', label: 'New task' },
  task_overdue: { icon: AlertIcon, tone: 'bg-rose-100 text-rose-600', label: 'Overdue' },
  task_completed: { icon: CheckIcon, tone: 'bg-emerald-100 text-emerald-600', label: 'Completed' },
  task_updated: { icon: PencilIcon, tone: 'bg-sky-100 text-sky-600', label: 'Updated' },
  task_unassigned: { icon: UserMinusIcon, tone: 'bg-slate-100 text-slate-500', label: 'Removed' },
  employee_idle: { icon: ClockIcon, tone: 'bg-amber-100 text-amber-600', label: 'No tasks' },
  user_approval: { icon: UsersIcon, tone: 'bg-violet-100 text-violet-600', label: 'Approval' },
}

// Where clicking a notification goes. After "task_unassigned" the task is someone else's → nowhere.
function linkFor(n: AppNotification): string | null {
  if (n.type === 'employee_idle') return '/users?show=free' // the "No tasks" list
  if (n.type === 'user_approval') return '/users?show=pending' // requests waiting for the admin
  if (n.taskId !== null && n.type !== 'task_unassigned') return `/tasks?task=${n.taskId}`
  return null
}

export default function NotificationBell() {
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const { count, setCount, refresh } = useUnreadCount()

  // Like the phone menu: the panel remembers the page it was opened on and closes on navigation
  const [openOn, setOpenOn] = useState<string | null>(null)
  const open = openOn === location.pathname + location.search
  const [items, setItems] = useState<AppNotification[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  async function load() {
    setError(null)
    try {
      const d = await api.get<{ notifications: AppNotification[]; unreadCount: number }>(`/notifications?limit=${LIST_LIMIT}`)
      setItems(d.notifications)
      setCount(d.unreadCount)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  function toggle() {
    if (open) { setOpenOn(null); return }
    setOpenOn(location.pathname + location.search)
    load() // fresh list every time it opens
  }

  // Close on Escape or a click outside
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenOn(null) }
    const onClick = (e: MouseEvent) => { if (!wrapRef.current?.contains(e.target as Node)) setOpenOn(null) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClick)
    }
  }, [open])

  async function markRead(n: AppNotification) {
    if (n.isRead) return
    // Update the screen straight away; the server catches up a moment later
    setItems((list) => list?.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)) ?? null)
    setCount((c) => Math.max(0, c - 1))
    try {
      await api.patch(`/notifications/${n.id}/read`)
    } catch {
      refresh() // e.g. it was cleaned up meanwhile — get the true number
    }
  }

  async function onItemClick(n: AppNotification) {
    markRead(n)
    const to = linkFor(n)
    if (to) {
      setOpenOn(null)
      navigate(to)
    }
  }

  async function markAllRead() {
    const before = items
    setItems((list) => list?.map((x) => ({ ...x, isRead: true })) ?? null)
    setCount(0)
    try {
      await api.patch('/notifications/read-all')
    } catch (err) {
      setItems(before)
      refresh()
      toast.show(errorMessage(err), 'error')
    }
  }

  const label = count > 0 ? `Notifications, ${count} unread` : 'Notifications'

  return (
    <div ref={wrapRef} className="relative">
      <button
        onClick={toggle}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="true"
        className={cx('relative rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900', open && 'bg-slate-100')}
      >
        <BellIcon />
        {count > 0 && (
          <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-rose-600 px-1 text-[11px] font-semibold leading-none text-white ring-2 ring-white">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <section
          aria-label="Notifications"
          className="fixed inset-x-2 top-16 z-40 flex max-h-[75vh] flex-col overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-slate-200 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
        >
          <header className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Notifications</h2>
            <button
              onClick={markAllRead}
              disabled={count === 0}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-500 disabled:cursor-default disabled:text-slate-300"
            >
              Mark all read
            </button>
          </header>

          <div className="overflow-y-auto">
            {error ? (
              <div className="p-6 text-center text-sm text-rose-600">
                {error}
                <button onClick={load} className="ml-2 font-semibold underline">Try again</button>
              </div>
            ) : items === null ? (
              <div className="flex justify-center p-8"><Spinner /></div>
            ) : items.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <span className="mx-auto mb-3 grid size-10 place-items-center rounded-full bg-slate-100 text-slate-400"><BellIcon /></span>
                <p className="text-sm font-medium text-slate-900">You're all caught up</p>
                <p className="mt-1 text-xs text-slate-500">New tasks, changes and overdue alerts will show up here.</p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {items.map((n) => {
                  const kind = KIND[n.type] ?? KIND.task_updated
                  const Icon = kind.icon
                  return (
                    <li key={n.id}>
                      <button
                        onClick={() => onItemClick(n)}
                        className={cx('flex w-full gap-3 px-4 py-3 text-left transition hover:bg-slate-50', !n.isRead && 'bg-indigo-50/60')}
                      >
                        <span className={cx('grid size-8 shrink-0 place-items-center rounded-full', kind.tone)}><Icon className="size-4" /></span>
                        <span className="min-w-0 flex-1">
                          <span className={cx('block text-sm', n.isRead ? 'text-slate-600' : 'font-medium text-slate-900')}>{n.message}</span>
                          <span className="mt-0.5 block text-xs text-slate-500" title={formatDateTime(n.createdAt)}>
                            {kind.label} · {relativeTime(n.createdAt)}
                          </span>
                        </span>
                        {!n.isRead && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-indigo-600" aria-label="Unread" />}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          {items && items.length >= LIST_LIMIT && (
            <p className="border-t border-slate-100 px-4 py-2 text-center text-xs text-slate-500">Showing the latest {LIST_LIMIT}. Read notifications are cleared after 90 days.</p>
          )}
        </section>
      )}
    </div>
  )
}
