import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { tokenStore } from '../lib/api'
import { UNREAD_POLL_MS } from '../lib/useUnreadCount'
import { makeUser, mockApi, renderApp } from '../test/utils'
import type { Routes } from '../test/utils'
import type { AppNotification } from '../types'

const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString()
const note = (over: Partial<AppNotification>): AppNotification => ({
  id: 1, type: 'task_assigned', message: 'Ravi assigned you "Prepare report"', isRead: false,
  createdAt: ago(5), taskId: 10, task: { id: 10, title: 'Prepare report', status: 'pending', deadline: ago(-600) },
  ...over,
})
const NOTES = [
  note({ id: 3 }),
  note({ id: 2, type: 'task_overdue', message: 'Overdue: "Fix printer"', taskId: 11, createdAt: ago(120) }),
  note({ id: 1, type: 'task_unassigned', message: '"Old task" was reassigned to someone else', isRead: true, taskId: 12, createdAt: ago(3000) }),
]

function setup(extra: Routes = {}, unread = 2) {
  tokenStore.set('saved')
  const api = mockApi({
    'GET /auth/me': [200, { user: makeUser({ role: 'employee' }) }],
    'GET /dashboard': [500, { message: 'not needed here' }],
    'GET /notifications/unread-count': [200, { unreadCount: unread }],
    'GET /notifications': [200, { notifications: NOTES, unreadCount: unread }],
    ...extra,
  })
  renderApp(<App />)
  return api
}
const countCalls = (calls: { path: string }[]) => calls.filter((c) => c.path === '/notifications/unread-count').length

afterEach(() => {
  vi.useRealTimers()
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
})

describe('Notification bell', () => {
  it('shows the unread count on the bell', async () => {
    setup()
    expect(await screen.findByRole('button', { name: 'Notifications, 2 unread' })).toHaveTextContent('2')
  })

  it('no badge when everything is read', async () => {
    setup({}, 0)
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument()
  })

  it('shows 99+ for more than 99', async () => {
    setup({}, 150)
    expect(await screen.findByRole('button', { name: 'Notifications, 150 unread' })).toHaveTextContent('99+')
  })

  it('opens the list: newest first, unread marked, kind + time shown', async () => {
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 2 unread/ }))
    const panel = await screen.findByRole('region', { name: 'Notifications' })
    const items = await within(panel).findAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent('Ravi assigned you "Prepare report"')
    expect(items[0]).toHaveTextContent('New task · 5 minutes ago')
    expect(items[1]).toHaveTextContent('Overdue · 2 hours ago')
    expect(within(panel).getAllByLabelText('Unread')).toHaveLength(2)
  })

  it('clicking a notification marks it read and opens its task', async () => {
    const { calls } = setup({
      'PATCH /notifications/3/read': [200, {}],
      'GET /tasks': [200, { tasks: [] }],
      'GET /tasks/10': [200, { task: { id: 10, title: 'Prepare report', description: null, priority: 'high', status: 'pending', deadline: ago(-600), assignedToId: 1, assignedById: 2, startedAt: null, completedAt: null, createdAt: ago(10), assignedTo: { id: 1, name: 'Test User', position: null, reportsToId: 2 }, assignedBy: { id: 2, name: 'Ravi' }, isOverdue: false } }],
    })
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 2 unread/ }))
    const panel = await screen.findByRole('region', { name: 'Notifications' })
    await userEvent.click((await within(panel).findAllByRole('button', { name: /Prepare report/ }))[0])

    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/notifications/3/read')).toBe(true))
    expect(await screen.findByRole('dialog', { name: 'Prepare report' })).toBeInTheDocument() // the task opened
    expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument() // panel closed
    expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument()
  })

  it('a "removed from task" notification does not try to open the task', async () => {
    const { calls } = setup()
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }))
    const panel = await screen.findByRole('region', { name: 'Notifications' })
    await userEvent.click(await within(panel).findByRole('button', { name: /reassigned to someone else/ }))
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeInTheDocument() // still open
    expect(calls.some((c) => c.path.startsWith('/tasks'))).toBe(false)
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false) // already read
  })

  it('"Mark all read" clears the badge', async () => {
    const { calls } = setup({ 'PATCH /notifications/read-all': [200, { message: 'ok' }] })
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 2 unread/ }))
    const panel = await screen.findByRole('region', { name: 'Notifications' })
    await within(panel).findAllByRole('listitem')
    await userEvent.click(within(panel).getByRole('button', { name: 'Mark all read' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/notifications/read-all')).toBe(true))
    expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument()
    expect(within(panel).queryAllByLabelText('Unread')).toHaveLength(0)
    expect(within(panel).getByRole('button', { name: 'Mark all read' })).toBeDisabled()
  })

  it('"Mark all read" failing puts things back and says why', async () => {
    setup({ 'PATCH /notifications/read-all': [500, { message: 'Server error' }] })
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 2 unread/ }))
    const panel = await screen.findByRole('region', { name: 'Notifications' })
    await within(panel).findAllByRole('listitem')
    await userEvent.click(within(panel).getByRole('button', { name: 'Mark all read' }))
    expect(await screen.findByText('Server error')).toBeInTheDocument()
    expect(within(panel).getAllByLabelText('Unread')).toHaveLength(2)
  })

  it('empty list → "You\'re all caught up"', async () => {
    setup({ 'GET /notifications': [200, { notifications: [], unreadCount: 0 }] }, 0)
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications' }))
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument()
  })

  it('Escape and outside clicks close the panel', async () => {
    setup()
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }))
    await screen.findByRole('region', { name: 'Notifications' })
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Notifications/ }))
    await screen.findByRole('region', { name: 'Notifications' })
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument()
  })

  it('checks again every 30 s — but not while the tab is hidden', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { calls } = setup()
    await screen.findByRole('button', { name: /Notifications, 2 unread/ })
    const start = countCalls(calls)

    await act(() => vi.advanceTimersByTimeAsync(UNREAD_POLL_MS))
    expect(countCalls(calls)).toBe(start + 1)

    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    await act(() => vi.advanceTimersByTimeAsync(UNREAD_POLL_MS * 3))
    expect(countCalls(calls)).toBe(start + 1) // nothing while hidden

    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(countCalls(calls)).toBe(start + 2)) // refreshed on return
  })
})

describe('Notification bell — "no tasks" alerts', () => {
  it('shows the alert and opens the "No tasks" list', async () => {
    setup({
      'GET /notifications': [200, { notifications: [note({ id: 7, type: 'employee_idle', message: 'Priya Sharma has no tasks — logged in for 2h 10m without work.', taskId: null, task: null })], unreadCount: 1 }],
      'PATCH /notifications/7/read': [200, {}],
      'GET /users/availability': [200, { people: [], summary: { total: 0, free: 0, busy: 0 }, lookbackDays: 92 }],
      'GET /auth/me': [200, { user: makeUser({ role: 'manager' }) }], // managers get these alerts
      'GET /users': [200, { users: [] }],
    }, 1)
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 1 unread/ }))
    const panel = await screen.findByRole('region', { name: 'Notifications' })
    const item = await within(panel).findByRole('button', { name: /has no tasks/ })
    expect(item).toHaveTextContent('No tasks · 5 minutes ago')
    await userEvent.click(item)
    // lands on Users → "No tasks" tab
    expect(await screen.findByText('Everyone has work')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'No tasks' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('region', { name: 'Notifications' })).not.toBeInTheDocument()
  })
})
