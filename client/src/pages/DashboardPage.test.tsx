import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from '../App'
import { tokenStore } from '../lib/api'
import { makeUser, mockApi, renderApp } from '../test/utils'
import type { Dashboard } from '../types'

const managerDashboard: Dashboard = {
  role: 'manager', today: '2026-12-22', weekStart: '2026-12-21',
  tasks: { total: 9, pending: 3, inProgress: 2, completed: 4, overdue: 2, dueToday: 1, dueThisWeek: 3, completedToday: 1, completedThisWeek: 4 },
  upcoming: [{ id: 5, title: 'Prepare sales report', priority: 'high', status: 'pending', deadline: '2030-01-15T12:30:00.000Z', assignedTo: { id: 3, name: 'Priya Sharma' } }],
  overdueTasks: [{ id: 6, title: 'Fix printer queue', priority: 'medium', status: 'in_progress', deadline: '2026-12-20T12:30:00.000Z', assignedTo: { id: 4, name: 'Arjun Rao' } }],
  unreadNotifications: 2,
  people: { teamSize: 2, onlineNow: 1 },
  workload: [
    { user: { id: 4, name: 'Arjun Rao', position: 'Tester' }, online: false, open: 3, inProgress: 1, overdue: 2, completedThisWeek: 0 },
    { user: { id: 3, name: 'Priya Sharma', position: 'Developer' }, online: true, open: 2, inProgress: 1, overdue: 0, completedThisWeek: 4 },
  ],
}

function setup(dashboard: Dashboard, role = dashboard.role) {
  tokenStore.set('saved')
  mockApi({
    'GET /auth/me': [200, { user: makeUser({ role }) }],
    'GET /dashboard': [200, dashboard],
  })
  renderApp(<App />)
}

describe('Dashboard', () => {
  it('shows the stat tiles from the API', async () => {
    setup(managerDashboard)
    await screen.findByRole('heading', { name: /Ravi/ })
    const tile = (label: string) => screen.getByText(label, { selector: 'p' }).closest('div.rounded-xl') as HTMLElement
    expect(within(tile('Open tasks')).getByText('5')).toBeInTheDocument() // 3 pending + 2 in progress
    expect(within(tile('Overdue')).getByText('2')).toBeInTheDocument()
    expect(within(tile('Due today')).getByText('1')).toBeInTheDocument()
    expect(within(tile('Completed')).getByText('4')).toBeInTheDocument()
  })

  it('warns about overdue tasks and lists them with the assignee', async () => {
    setup(managerDashboard)
    expect(await screen.findByText(/2 tasks are past the deadline/)).toBeInTheDocument()
    expect(screen.getByText('Fix printer queue')).toBeInTheDocument()
    expect(screen.getAllByText(/Arjun Rao/).length).toBeGreaterThan(0)
    expect(screen.getByText('Prepare sales report')).toBeInTheDocument()
  })

  it('shows the team card, without attendance hours', async () => {
    setup(managerDashboard)
    expect(await screen.findByText('My team')).toBeInTheDocument()
    expect(screen.queryByText('My hours')).not.toBeInTheDocument()
  })

  it('admin: a link to people waiting for approval', async () => {
    setup({ ...managerDashboard, role: 'admin', people: { managers: 2, employees: 5, deactivated: 0, onlineNow: 1, pendingApproval: 2 } })
    const link = await screen.findByRole('link', { name: /2 waiting for your approval/ })
    expect(link).toHaveAttribute('href', '/users?show=pending')
  })

  it('shows the workload table (person with overdue work first)', async () => {
    setup(managerDashboard)
    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(rows[1]).toHaveTextContent('Arjun Rao')
    expect(rows[2]).toHaveTextContent('Priya Sharma')
  })

  it('employee view: no workload or team card, no overdue banner when nothing is late', async () => {
    const { people: _people, workload: _workload, ...rest } = managerDashboard
    setup({ ...rest, role: 'employee', overdueTasks: [], tasks: { ...rest.tasks, overdue: 0 } }, 'employee')
    await screen.findByRole('heading', { name: /Ravi/ })
    expect(screen.queryByText('Workload')).not.toBeInTheDocument()
    expect(screen.queryByText('My team')).not.toBeInTheDocument()
    expect(screen.queryByText(/tasks? (is|are) past the deadline/)).not.toBeInTheDocument() // the red banner
    expect(screen.getByText('Nothing overdue')).toBeInTheDocument()
  })

  it('shows an error with a retry button if the dashboard fails to load', async () => {
    tokenStore.set('saved')
    mockApi({
      'GET /auth/me': [200, { user: makeUser() }],
      'GET /dashboard': [500, { message: 'Server error' }],
    })
    renderApp(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Server error')
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
})
