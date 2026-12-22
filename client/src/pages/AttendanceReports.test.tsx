import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { tokenStore } from '../lib/api'
import { addDays, startOfMonth, startOfWeek, todayIST } from '../lib/dates'
import { downloadFile } from '../lib/download'
import { makeUser, mockApi, renderApp } from '../test/utils'
import type { Routes } from '../test/utils'
import type { Role } from '../types'

const TODAY = todayIST()
const person = (id: number, name: string, role: Role = 'employee') => ({ id, name, role, position: null, isActive: true })
const PRIYA = person(3, 'Priya Sharma')
const ARJUN = person(4, 'Arjun Rao')
const day = (date: string, workedMinutes: number, lastLogout: string | null = `${date}T12:30:00.000Z`) =>
  ({ date, firstLogin: `${date}T03:30:00.000Z`, lastLogout, workedMinutes, sessions: 1 }) // 9:00 am IST
const SUMMARY = {
  users: [
    { user: PRIYA, online: true, daysPresent: 2, totalMinutes: 900, days: [day(addDays(TODAY, -1), 480), day(TODAY, 420, null)] },
    { user: ARJUN, online: false, daysPresent: 0, totalMinutes: 0, days: [] },
  ],
}
const ONLINE = {
  onlineCount: 1,
  users: [
    { ...PRIYA, online: true, onlineSince: `${TODAY}T03:30:00.000Z`, lastActiveAt: null },
    { ...ARJUN, online: false, onlineSince: null, lastActiveAt: null },
  ],
}

function setup(role: Role, route: string, extra: Routes = {}) {
  tokenStore.set('saved')
  const me = role === 'employee' ? makeUser({ ...PRIYA, role }) : makeUser({ id: 2, role, name: 'Ravi Kumar' })
  const api = mockApi({
    'GET /auth/me': [200, { user: me }],
    'GET /notifications/unread-count': [200, { unreadCount: 0 }],
    'GET /attendance/summary': [200, SUMMARY],
    'GET /attendance/online': [200, ONLINE],
    ...extra,
  })
  renderApp(<App />, { route })
  return api
}
const lastPath = (calls: { path: string }[], prefix: string) => calls.filter((c) => c.path.startsWith(prefix)).at(-1)?.path

afterEach(() => vi.unstubAllGlobals())

describe('Attendance page', () => {
  it('manager: who is online now + everyone for today by default', async () => {
    const { calls } = setup('manager', '/attendance')
    expect(await screen.findByText(/Online now · 1 of 2/)).toBeInTheDocument()
    const table = await screen.findByRole('table')
    const priya = within(table).getByText('Priya Sharma').closest('tr')!
    expect(priya).toHaveTextContent('2 / 1') // 2 days in the mocked answer; range = 1 day
    expect(priya).toHaveTextContent('15h 0m')
    expect(within(table).getByText('Arjun Rao').closest('tr')).toHaveTextContent('Absent')
    expect(lastPath(calls, '/attendance/summary')).toBe(`/attendance/summary?from=${TODAY}&to=${TODAY}`)
  })

  it('clicking a person shows their days with first login / last logout', async () => {
    setup('manager', '/attendance')
    await userEvent.click(within(await screen.findByRole('table')).getByText('Priya Sharma'))
    expect(screen.getByText('9:00 am – 6:00 pm')).toBeInTheDocument()
    expect(screen.getByText('still working')).toBeInTheDocument()
  })

  it('quick ranges and the person filter go to the server', async () => {
    const { calls } = setup('admin', '/attendance')
    await screen.findByRole('table')
    await userEvent.click(screen.getByRole('button', { name: 'This week' }))
    await waitFor(() => expect(lastPath(calls, '/attendance/summary')).toBe(`/attendance/summary?from=${startOfWeek(TODAY)}&to=${TODAY}`))
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'Priya Sharma')
    await waitFor(() => expect(lastPath(calls, '/attendance/summary')).toContain('userId=3'))
    expect(await screen.findByText('Priya Sharma — day by day')).toBeInTheDocument()
  })

  it('a range over 92 days is explained, not sent', async () => {
    const { calls } = setup('manager', '/attendance')
    await screen.findByRole('table')
    const before = calls.filter((c) => c.path.startsWith('/attendance/summary')).length
    await userEvent.clear(screen.getByLabelText('From date'))
    await userEvent.type(screen.getByLabelText('From date'), addDays(TODAY, -120))
    expect(await screen.findByRole('alert')).toHaveTextContent('At most 92 days')
    expect(calls.filter((c) => c.path.startsWith('/attendance/summary')).length).toBe(before)
  })

  it('employee: only their own numbers, no "online now", no person filter', async () => {
    setup('employee', '/attendance', { 'GET /attendance/summary': [200, { users: [SUMMARY.users[0]] }] })
    expect(await screen.findByRole('heading', { name: 'My attendance' })).toBeInTheDocument()
    expect(await screen.findByText('Priya Sharma — day by day')).toBeInTheDocument()
    expect(screen.queryByText(/Online now/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Person')).not.toBeInTheDocument()
  })
})

describe('Reports page', () => {
  const STATS = { assigned: 4, completed: 3, completedOnTime: 2, completedLate: 1, onTimeRate: 67, avgCompletionHours: 30, openNow: 2, overdueNow: 1 }
  const task = (id: number, title: string, result: string) => ({
    id, title, result, priority: 'high', status: result === 'open' || result === 'overdue' ? 'pending' : 'completed',
    deadline: `${TODAY}T12:30:00.000Z`, completedAt: result === 'on_time' || result === 'late' ? `${TODAY}T10:00:00.000Z` : null,
    assignedTo: { id: 3, name: 'Priya Sharma' }, assignedBy: { id: 2, name: 'Ravi Kumar' },
  })
  const REPORT: Routes = {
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
