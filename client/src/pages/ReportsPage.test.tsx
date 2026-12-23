import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { tokenStore } from '../lib/api'
import { startOfMonth, todayIST } from '../lib/dates'
import { downloadFile } from '../lib/download'
import { makeUser, mockApi, renderApp } from '../test/utils'
import type { Routes } from '../test/utils'
import type { Role } from '../types'

const TODAY = todayIST()
const person = (id: number, name: string, role: Role = 'employee') => ({ id, name, role, position: null, isActive: true })
const PRIYA = person(3, 'Priya Sharma')
const ARJUN = person(4, 'Arjun Rao')
const PEOPLE = { users: [PRIYA, ARJUN] }

function setup(role: Role, route: string, extra: Routes = {}) {
  tokenStore.set('saved')
  const me = role === 'employee' ? makeUser({ ...PRIYA, role }) : makeUser({ id: 2, role, name: 'Ravi Kumar' })
  const api = mockApi({
    'GET /auth/me': [200, { user: me }],
    'GET /notifications/unread-count': [200, { unreadCount: 0 }],
    'GET /users': [200, PEOPLE],
    ...extra,
  })
  renderApp(<App />, { route })
  return api
}
const lastPath = (calls: { path: string }[], prefix: string) => calls.filter((c) => c.path.startsWith(prefix)).at(-1)?.path

afterEach(() => vi.unstubAllGlobals())

describe('Reports page', () => {
  const STATS = { assigned: 4, completed: 3, completedOnTime: 2, completedLate: 1, onTimeRate: 67, avgCompletionHours: 30, openNow: 2, overdueNow: 1 }
  const task = (id: number, title: string, result: string) => ({
    id, title, result, priority: 'high', status: result === 'open' || result === 'overdue' ? 'pending' : 'completed',
    deadline: `${TODAY}T12:30:00.000Z`, completedAt: result === 'on_time' || result === 'late' ? `${TODAY}T10:00:00.000Z` : null,
    assignedTo: { id: 3, name: 'Priya Sharma' }, assignedBy: { id: 2, name: 'Ravi Kumar' },
  })
  const row = (from: string, to: string, over = {}) => ({ from, to, total: 0, onTime: 0, late: 0, overdue: 0, open: 0, score: null, ...over })
  const TREND = [200, { period: 'month', rows: [
    row('2026-10-01', '2026-10-31'),
    row('2026-11-01', '2026-11-30', { total: 4, onTime: 2, late: 1, overdue: 1, score: 50 }),
    row('2026-12-01', '2026-12-31', { total: 6, onTime: 4, late: 1, open: 1, score: 80 }),
  ] }] as [number, unknown]
  const REPORT: Routes = {
    'GET /reports/trend': TREND,
    'GET /reports/tasks': [200, { users: [{ user: PRIYA, ...STATS }, { user: ARJUN, ...STATS, completed: 0, onTimeRate: null }], totals: STATS }],
    'GET /reports/task-list': [200, { tasks: [task(1, 'Sales report', 'on_time'), task(2, 'Fix printer', 'late'), task(3, 'Client list', 'overdue')] }],
  }

  it('totals, per-person table and the task list for this month by default', async () => {
    const { calls } = setup('manager', '/reports', REPORT)
    expect(await screen.findAllByText('67%')).toHaveLength(2) // the totals tile + Priya's row
    expect(screen.getByText('2 on time · 1 late')).toBeInTheDocument()
    expect(screen.getAllByText('1.3 days').length).toBeGreaterThan(0) // 30 h average → shown in days
    const table = screen.getByRole('table')
    expect(within(table).getByText('Priya Sharma').closest('tr')).toHaveTextContent('67%')
    expect(within(table).getByText('Arjun Rao').closest('tr')).toHaveTextContent('—')
    expect(lastPath(calls, '/reports/tasks')).toBe(`/reports/tasks?from=${startOfMonth(TODAY)}&to=${TODAY}`)
  })

  it('performance over time: this month against last month, and a table', async () => {
    setup('manager', '/reports', REPORT)
    expect(await screen.findByText('▲ Up 30 points from last month (50%)')).toBeInTheDocument()
    expect(screen.getByText('80%')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show table' }))
    const table = screen.getByRole('table', { name: 'Performance over time' })
    expect(within(table).getByText('November 2026').closest('tr')).toHaveTextContent('November 2026211050%')
    expect(within(table).getByText('October 2026').closest('tr')).toHaveTextContent('—')
  })

  it('Daily / Weekly / Monthly / Yearly asks for that period, for the chosen person', async () => {
    const { calls } = setup('manager', '/reports?userId=4', REPORT)
    await screen.findByText('Performance over time')
    expect(lastPath(calls, '/reports/trend')).toBe('/reports/trend?period=month&userId=4')
    for (const [label, key] of [['Daily', 'day'], ['Weekly', 'week'], ['Yearly', 'year']]) {
      await userEvent.click(screen.getByRole('button', { name: label }))
      await waitFor(() => expect(lastPath(calls, '/reports/trend')).toBe(`/reports/trend?period=${key}&userId=4`))
    }
  })

  it('clicking a column shows that period in the whole report', async () => {
    const { calls } = setup('manager', '/reports', REPORT)
    await userEvent.click(await screen.findByRole('button', { name: 'November 2026: 2 on time, 1 late, 1 overdue, 0 not due yet. Finished on time: 50%' }))
    await waitFor(() => expect(lastPath(calls, '/reports/task-list')).toBe('/reports/task-list?from=2026-11-01&to=2026-11-30'))
    expect(lastPath(calls, '/reports/tasks')).toBe('/reports/tasks?from=2026-11-01&to=2026-11-30')
  })

  it('result tabs filter the task list with counts', async () => {
    setup('manager', '/reports', REPORT)
    await screen.findByText('Sales report')
    expect(screen.getByRole('button', { name: /Late 1/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Overdue 1/ }))
    expect(screen.getByText('Client list')).toBeInTheDocument()
    expect(screen.queryByText('Sales report')).not.toBeInTheDocument()
  })

  it('clicking a person narrows the whole report to them', async () => {
    const { calls } = setup('admin', '/reports', REPORT)
    await userEvent.click(within(await screen.findByRole('table')).getByText('Arjun Rao'))
    await waitFor(() => expect(lastPath(calls, '/reports/task-list')).toContain('userId=4'))
    expect(screen.queryByText('By person')).not.toBeInTheDocument()
  })

  it('employee: "My report" without the per-person table', async () => {
    setup('employee', '/reports', REPORT)
    expect(await screen.findByRole('heading', { name: 'My report' })).toBeInTheDocument()
    await screen.findByText('Sales report')
    expect(screen.queryByText('By person')).not.toBeInTheDocument()
  })

  it('"Performance" download asks for the CSV of the same dates', async () => {
    const { calls } = setup('manager', '/reports', {
      ...REPORT,
      'GET /reports/tasks': (_b, path) => (path.includes('format=csv') ? [200, 'Name,Assigned\r\n'] : [200, { users: [], totals: STATS }]),
    })
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    await userEvent.click(await screen.findByRole('button', { name: 'Performance' }))
    await waitFor(() => expect(lastPath(calls, '/reports/tasks')).toBe(`/reports/tasks?from=${startOfMonth(TODAY)}&to=${TODAY}&format=csv`))
    expect(await screen.findByText(/^Downloaded /)).toBeInTheDocument()
  })
})

describe('downloadFile', () => {
  it('sends the login token and uses the server file name', async () => {
    tokenStore.set('tok')
    const fetchMock = vi.fn(async () => new Response('a,b', { status: 200, headers: { 'Content-Disposition': 'attachment; filename="tasks_2026-12-01_to_2026-12-22.csv"' } }))
    vi.stubGlobal('fetch', fetchMock)
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    expect(await downloadFile('/reports/task-list?format=csv')).toBe('tasks_2026-12-01_to_2026-12-22.csv')
    expect(fetchMock).toHaveBeenCalledWith('/api/reports/task-list?format=csv', { headers: { Authorization: 'Bearer tok' } })
    expect(clicked).toHaveBeenCalled()
  })

  it('a server error becomes a readable message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'Date range can be at most 366 days' }), { status: 400 })))
    await expect(downloadFile('/reports/tasks?format=csv')).rejects.toThrow('Date range can be at most 366 days')
  })
})

describe('Attendance is gone', () => {
  it('no Attendance link in the menu, and /attendance goes to the dashboard', async () => {
    setup('manager', '/attendance', { 'GET /dashboard': [404, { message: 'x' }] })
    await waitFor(() => expect(window.location.pathname).not.toBe('/attendance'))
    expect(screen.queryByRole('link', { name: /Attendance/ })).not.toBeInTheDocument()
  })
})
