import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../App'
import { tokenStore } from '../../lib/api'
import { makeUser, mockApi, renderApp } from '../../test/utils'
import type { Routes } from '../../test/utils'
import type { Role, Task } from '../../types'

const FUTURE = '2030-01-15T12:30:00.000Z' // 15 Jan 2030, 6:00 pm IST
const PAST = '2026-12-01T12:30:00.000Z'

const makeTask = (over: Partial<Task> = {}): Task => ({
  id: 10, title: 'Prepare sales report', description: 'December numbers', priority: 'high', status: 'pending',
  deadline: FUTURE, assignedToId: 3, assignedById: 2, startedAt: null, completedAt: null, overdueNotified: false,
  createdAt: '2026-12-20T05:00:00.000Z', updatedAt: '2026-12-20T05:00:00.000Z',
  assignedTo: { id: 3, name: 'Priya Sharma', position: 'Developer', reportsToId: 2 },
  assignedBy: { id: 2, name: 'Ravi Kumar' },
  isOverdue: false,
  ...over,
})

const ME: Record<Role, ReturnType<typeof makeUser>> = {
  admin: makeUser({ id: 1, role: 'admin', name: 'Admin' }),
  manager: makeUser({ id: 2, role: 'manager', name: 'Ravi Kumar' }),
  employee: makeUser({ id: 3, role: 'employee', name: 'Priya Sharma', reportsToId: 2 }),
}
const TEAM = [{ id: 3, name: 'Priya Sharma', role: 'employee', position: 'Developer' }, { id: 4, name: 'Arjun Rao', role: 'employee', position: 'Tester' }]

function setup(role: Role, tasks: Task[], extra: Routes = {}, route = '/tasks') {
  tokenStore.set('saved')
  const api = mockApi({
    'GET /auth/me': [200, { user: ME[role] }],
    'GET /tasks': [200, { tasks }],
    'GET /users': [200, { users: TEAM }],
    ...extra,
  })
  renderApp(<App />, { route })
  return api
}
const lastTasksQuery = (calls: { method: string; path: string }[]) =>
  calls.filter((c) => c.method === 'GET' && c.path.startsWith('/tasks')).at(-1)?.path

describe('Tasks page — list & filters', () => {
  it('lists tasks with priority, status and IST deadline', async () => {
    setup('manager', [makeTask()])
    const table = await screen.findByRole('table')
    const row = within(table).getAllByRole('row')[1]
    expect(row).toHaveTextContent('Prepare sales report')
    expect(row).toHaveTextContent('Priya Sharma')
    expect(row).toHaveTextContent('High')
    expect(row).toHaveTextContent('Pending')
    expect(row).toHaveTextContent('15 Jan 2030, 6:00 pm')
    expect(screen.getByText('1 task')).toBeInTheDocument()
  })

  it('shows the red "Deadline passed" badge on overdue tasks', async () => {
    setup('employee', [makeTask({ deadline: PAST, isOverdue: true })])
    const table = await screen.findByRole('table')
    expect(within(table).getByText('Deadline passed')).toBeInTheDocument()
  })

  it('status tabs ask the server for the right tasks', async () => {
    const { calls } = setup('manager', [makeTask()])
    await screen.findByRole('table')
    await userEvent.click(screen.getByRole('button', { name: 'In Progress' }))
    await waitFor(() => expect(lastTasksQuery(calls)).toBe('/tasks?status=in_progress'))
    await userEvent.click(screen.getByRole('button', { name: 'Overdue' }))
    await waitFor(() => expect(lastTasksQuery(calls)).toBe('/tasks?overdue=true'))
    expect(screen.getByRole('button', { name: 'Overdue' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('opening /tasks?overdue=true (dashboard link) starts on the Overdue tab', async () => {
    const { calls } = setup('manager', [], {}, '/tasks?overdue=true')
    await screen.findByText('No tasks match these filters')
    expect(screen.getByRole('button', { name: 'Overdue' })).toHaveAttribute('aria-pressed', 'true')
    expect(lastTasksQuery(calls)).toBe('/tasks?overdue=true')
  })

  it('search waits for typing to pause, then filters on the server', async () => {
    const { calls } = setup('manager', [makeTask()])
    await screen.findByRole('table')
    await userEvent.type(screen.getByLabelText('Search tasks'), 'report')
    await waitFor(() => expect(lastTasksQuery(calls)).toBe('/tasks?search=report'))
    // one request for the final text, not one per letter
    expect(calls.filter((c) => c.path.includes('search=')).length).toBe(1)
  })

  it('priority and assignee filters', async () => {
    const { calls } = setup('manager', [makeTask()])
    await screen.findByRole('table')
    await userEvent.selectOptions(screen.getByLabelText('Priority'), 'high')
    await userEvent.selectOptions(screen.getByLabelText('Assigned to'), 'Arjun Rao')
    await waitFor(() => expect(lastTasksQuery(calls)).toBe('/tasks?priority=high&assignedToId=4'))
  })

  it('employee: no assignee filter, no "New task" button, friendly empty state', async () => {
    setup('employee', [])
    expect(await screen.findByText('No tasks assigned to you yet')).toBeInTheDocument()
    expect(screen.queryByLabelText('Assigned to')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ New task' })).not.toBeInTheDocument()
  })
})

describe('Tasks page — status changes', () => {
  it('employee clicks "Start" → status sent to the server, list reloads', async () => {
    const { calls } = setup('employee', [makeTask()], {
      'PATCH /tasks/10/status': [200, { task: makeTask({ status: 'in_progress' }) }],
    })
    const table = await screen.findByRole('table')
    await userEvent.click(within(table).getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/tasks/10/status')).toBe(true))
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'in_progress' })
    expect(await screen.findByText('"Prepare sales report" → In Progress')).toBeInTheDocument() // toast
  })

  it('employee sees "Mark complete" for an in-progress task, nothing for a completed one', async () => {
    setup('employee', [makeTask({ status: 'in_progress' }), makeTask({ id: 11, title: 'Done one', status: 'completed', completedAt: PAST })])
    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(within(rows[1]).getByRole('button', { name: 'Mark complete' })).toBeInTheDocument()
    expect(within(rows[2]).queryByRole('button')).not.toBeInTheDocument()
  })

  it('someone changed it at the same moment (409) → error toast + fresh list', async () => {
    const { calls } = setup('employee', [makeTask()], {
      'PATCH /tasks/10/status': [409, { message: 'This task was just changed by someone else. Refresh and try again.' }],
    })
    const table = await screen.findByRole('table')
    const before = calls.filter((c) => c.path.startsWith('/tasks?')).length
    await userEvent.click(within(table).getByRole('button', { name: 'Start' }))
    expect(await screen.findByText(/just changed by someone else/)).toBeInTheDocument()
    await waitFor(() => expect(calls.filter((c) => c.path.startsWith('/tasks?')).length).toBe(before + 1))
  })

  it('assigner opens a task and can set any status (e.g. reopen)', async () => {
    const { calls } = setup('manager', [makeTask({ status: 'completed', completedAt: PAST })], {
      'PATCH /tasks/10/status': [200, {}],
    })
    await userEvent.click(within(await screen.findByRole('table')).getByText('Prepare sales report'))
    const dialog = screen.getByRole('dialog', { name: 'Prepare sales report' })
    await userEvent.selectOptions(within(dialog).getByLabelText(/Status/), 'in_progress')
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'in_progress' }))
  })

  it('a manager viewing an admin-assigned team task gets no Edit/Delete/status controls', async () => {
    setup('manager', [makeTask({ assignedById: 1, assignedBy: { id: 1, name: 'Admin' } })])
    await userEvent.click(within(await screen.findByRole('table')).getByText('Prepare sales report'))
    const dialog = screen.getByRole('dialog', { name: 'Prepare sales report' })
    expect(within(dialog).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    expect(within(dialog).queryByLabelText(/Status/)).not.toBeInTheDocument()
    expect(within(dialog).getByText('Admin')).toBeInTheDocument() // "Assigned by"
  })
})

describe('Tasks page — create, edit, delete', () => {
  it('manager creates a task: deadline sent as IST, assignee ids as numbers', async () => {
    const { calls } = setup('manager', [], { 'POST /tasks': [201, { task: makeTask() }] })
    await userEvent.click(await screen.findByRole('button', { name: '+ New task' }))
    const dialog = screen.getByRole('dialog', { name: 'New task' })
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Fix printer')
    fireEvent.change(within(dialog).getByLabelText('Deadline (IST)'), { target: { value: '2030-01-15T18:00' } })
    await userEvent.selectOptions(within(dialog).getByLabelText('Priority'), 'high')
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Arjun Rao/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create task' }))

    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path === '/tasks')?.body).toEqual({
      title: 'Fix printer', description: null, priority: 'high', deadline: '2030-01-15T18:00:00+05:30', assignedToIds: [4],
    }))
    expect(await screen.findByText('Task "Fix printer" created')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'New task' })).not.toBeInTheDocument()
  })

  it('form checks fields before sending', async () => {
    const { calls } = setup('manager', [])
    await userEvent.click(await screen.findByRole('button', { name: '+ New task' }))
    const dialog = screen.getByRole('dialog', { name: 'New task' })
    fireEvent.change(within(dialog).getByLabelText('Deadline (IST)'), { target: { value: '2020-01-01T10:00' } })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create task' }))
    expect(within(dialog).getByText('Title is required')).toBeInTheDocument()
    expect(within(dialog).getByText('The deadline must be in the future')).toBeInTheDocument()
    expect(within(dialog).getByText('Choose who this task is for')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('shows the server error inside the form', async () => {
    setup('manager', [], { 'POST /tasks': [403, { message: 'Managers can only assign tasks to their own team members' }] })
    await userEvent.click(await screen.findByRole('button', { name: '+ New task' }))
    const dialog = screen.getByRole('dialog', { name: 'New task' })
    await userEvent.type(within(dialog).getByLabelText('Title'), 'X')
    fireEvent.change(within(dialog).getByLabelText('Deadline (IST)'), { target: { value: '2030-01-15T18:00' } })
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Priya Sharma/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create task' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('own team members')
    expect(screen.getByRole('dialog', { name: 'New task' })).toBeInTheDocument() // stays open
  })

  it('editing an OVERDUE task sends only the changed title (not the old past deadline)', async () => {
    const { calls } = setup('manager', [makeTask({ deadline: PAST, isOverdue: true })], { 'PATCH /tasks/10': [200, {}] })
    await userEvent.click(within(await screen.findByRole('table')).getByText('Prepare sales report'))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Edit' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit task' })
    expect(within(dialog).getByLabelText('Deadline (IST)')).toHaveValue('2026-12-01T18:00')
    await userEvent.clear(within(dialog).getByLabelText('Title'))
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Prepare sales report v2')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH' && c.path === '/tasks/10')?.body).toEqual({ title: 'Prepare sales report v2' }))
  })

  it('saving without changes sends nothing', async () => {
    const { calls } = setup('manager', [makeTask()])
    await userEvent.click(within(await screen.findByRole('table')).getByText('Prepare sales report'))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Edit' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Edit task' })).getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('No changes to save')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false)
  })

  it('delete asks first, then deletes', async () => {
    const { calls } = setup('manager', [makeTask()], { 'DELETE /tasks/10': [200, { message: 'Task deleted' }] })
    await userEvent.click(within(await screen.findByRole('table')).getByText('Prepare sales report'))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }))
    const confirm = screen.getByRole('dialog', { name: 'Delete this task?' })
    expect(confirm).toHaveTextContent('Priya Sharma will be told it was deleted')
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false) // not yet
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete task' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/tasks/10')).toBe(true))
    expect(await screen.findByText('Deleted "Prepare sales report"')).toBeInTheDocument()
  })

  it('Escape closes a dialog', async () => {
    setup('manager', [makeTask()])
    await userEvent.click(within(await screen.findByRole('table')).getByText('Prepare sales report'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('Tasks page — one task for several people', () => {
  const SHARED = makeTask({ others: [{ name: 'Arjun Rao', taskId: 11, status: 'in_progress' }, { name: 'Sneha Iyer', taskId: 12, status: 'completed' }] })
  const openShared = async (button: string) => {
    await userEvent.click(within(await screen.findByRole('table')).getByText('Prepare sales report'))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: button }))
  }

  it('creates it for everyone ticked with "Select all"', async () => {
    const { calls } = setup('manager', [], { 'POST /tasks': [201, {}] })
    await userEvent.click(await screen.findByRole('button', { name: '+ New task' }))
    const dialog = screen.getByRole('dialog', { name: 'New task' })
    await userEvent.type(within(dialog).getByLabelText('Title'), 'Read the policy')
    fireEvent.change(within(dialog).getByLabelText('Deadline (IST)'), { target: { value: '2030-01-15T18:00' } })
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Select all' }))
    expect(within(dialog).getByText('2 people chosen')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create task' }))
    expect(await screen.findByText('Task "Read the policy" created for 2 people')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'POST' && c.path === '/tasks')?.body).toMatchObject({ assignedToIds: [3, 4] })
  })

  it('shows who else has it, with their status', async () => {
    setup('manager', [SHARED])
    const table = await screen.findByRole('table')
    expect(within(table).getByText('3 people')).toBeInTheDocument()
    await userEvent.click(within(table).getByText('Prepare sales report'))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Arjun Rao').closest('li')).toHaveTextContent('In Progress')
    expect(within(dialog).getByText('Sneha Iyer').closest('li')).toHaveTextContent('Completed')
  })

  it('an edit goes to everyone unless unticked', async () => {
    const { calls } = setup('manager', [SHARED], { 'PATCH /tasks/10': [200, {}] })
    await openShared('Edit')
    const dialog = screen.getByRole('dialog', { name: 'Edit task' })
    expect(within(dialog).getByText('Also: Arjun Rao')).toBeInTheDocument() // not Sneha, who finished
    await userEvent.selectOptions(within(dialog).getByLabelText('Priority'), 'low')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ priority: 'low', applyToAll: true }))
  })

  it('moving one copy to someone else never applies to everyone', async () => {
    const { calls } = setup('manager', [SHARED], { 'PATCH /tasks/10': [200, {}] })
    await openShared('Edit')
    const dialog = screen.getByRole('dialog', { name: 'Edit task' })
    await userEvent.selectOptions(within(dialog).getByLabelText('Assign to'), '4')
    expect(within(dialog).getByRole('checkbox')).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ assignedToId: 4 }))
  })

  it('deletes one copy by default, or everyone\'s when ticked', async () => {
    const { calls } = setup('manager', [SHARED], { 'DELETE /tasks/10': [200, {}], 'DELETE /tasks/10?all=true': [200, {}] })
    await openShared('Delete')
    const box = within(screen.getByRole('dialog')).getByRole('checkbox')
    expect(box).not.toBeChecked()
    await userEvent.click(box)
    await userEvent.click(screen.getByRole('button', { name: 'Delete task' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')?.path).toBe('/tasks/10?all=true'))
  })
})

describe('Tasks page — opening a task from a link (?task=ID)', () => {
  it('opens the task when it is in the list', async () => {
    setup('employee', [makeTask()], {}, '/tasks?task=10')
    expect(await screen.findByRole('dialog', { name: 'Prepare sales report' })).toBeInTheDocument()
  })

  it('fetches it separately when the list does not include it', async () => {
    const other = makeTask({ id: 77, title: 'Filtered-out task', status: 'completed', completedAt: PAST })
    const { calls } = setup('employee', [makeTask()], { 'GET /tasks/77': [200, { task: other }] }, '/tasks?status=pending&task=77')
    expect(await screen.findByRole('dialog', { name: 'Filtered-out task' })).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/tasks/77')).toBe(true)
  })

  it('a task you can no longer see → friendly message, no dialog', async () => {
    setup('employee', [makeTask()], { 'GET /tasks/99': [404, { message: 'Task not found' }] }, '/tasks?task=99')
    expect(await screen.findByText('That task is no longer available to you.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closing the dialog removes it from the address', async () => {
    const { calls } = setup('employee', [makeTask()], {}, '/tasks?task=10')
    await screen.findByRole('dialog', { name: 'Prepare sales report' })
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // no extra fetch of the single task happened, the list one was used
    expect(calls.some((c) => c.path === '/tasks/10')).toBe(false)
  })
})

describe('Tasks page — manager passes on a task the admin gave them', () => {
  const FROM_ADMIN = makeTask({ id: 30, title: 'Monthly report', assignedToId: 2, assignedById: 1, assignedTo: { id: 2, name: 'Ravi Kumar', position: null, reportsToId: null }, assignedBy: { id: 1, name: 'Admin' } })

  it('passes it to a team member', async () => {
    const { calls } = setup('manager', [FROM_ADMIN], { 'POST /tasks/30/delegate': [200, { task: { ...FROM_ADMIN, assignedToId: 3 } }] }, '/tasks?task=30')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Pass this task to someone in your team')).toBeInTheDocument()
    await waitFor(() => expect(within(dialog).getByRole('option', { name: /Arjun Rao/ })).toBeInTheDocument())
    await userEvent.selectOptions(within(dialog).getByLabelText('Pass to'), '4')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Pass on' }))
    expect(await screen.findByText('Passed "Monthly report" to Arjun Rao')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'POST' && c.path === '/tasks/30/delegate')?.body).toEqual({ assignedToId: 4 })
  })

  it('after passing it on: shows who passed it, and offers to take it back', async () => {
    const passed = { ...FROM_ADMIN, assignedToId: 3, assignedTo: { id: 3, name: 'Priya Sharma', position: 'Developer', reportsToId: 2 }, delegatedById: 2, delegatedBy: { id: 2, name: 'Ravi Kumar' } }
    setup('manager', [passed], {}, '/tasks?task=30')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Passed on by')).toBeInTheDocument()
    expect(within(dialog).getByRole('option', { name: /Take it back/ })).toBeInTheDocument()
    expect(within(dialog).queryByRole('option', { name: /Priya Sharma/ })).not.toBeInTheDocument() // already hers
  })

  it('passed on through several managers: shows the chain, and the first one can still take it back', async () => {
    const step = (id: number, fromId: number, toId: number, name: string) => ({ id, fromId, toId, from: { id: fromId, name } })
    const chain = {
      ...FROM_ADMIN, assignedToId: 3, assignedTo: { id: 3, name: 'Priya Sharma', position: null, reportsToId: 7 },
      delegatedById: 7, delegatedBy: { id: 7, name: 'Anu Nair' }, handovers: [step(1, 2, 7, 'Ravi Kumar'), step(2, 7, 3, 'Anu Nair')],
    }
    setup('manager', [chain], {}, '/tasks?task=30')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Ravi Kumar → Anu Nair')).toBeInTheDocument()
    expect(within(dialog).getByRole('option', { name: /Take it back/ })).toBeInTheDocument()
  })

  it("no pass-on for the manager's own tasks or for employees", async () => {
    setup('manager', [makeTask()], {}, '/tasks?task=10')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByLabelText('Pass to')).not.toBeInTheDocument()
  })
})
