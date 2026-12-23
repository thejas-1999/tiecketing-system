import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../../App'
import { tokenStore } from '../../lib/api'
import { makeUser, mockApi, renderApp } from '../../test/utils'
import type { Routes } from '../../test/utils'
import type { DeactivationCheck, Role, User } from '../../types'

const ADMIN = makeUser({ id: 1, role: 'admin', name: 'Admin', email: 'admin@company.local' })
const RAVI = makeUser({ id: 2, role: 'manager', name: 'Ravi Kumar', email: 'ravi@company.local', position: 'System Head', jobRoleId: 11 })
const MEERA = makeUser({ id: 5, role: 'manager', name: 'Meera Iyer', email: 'meera@company.local', position: 'System Head', jobRoleId: 11 })
const PRIYA = makeUser({ id: 3, role: 'employee', name: 'Priya Sharma', email: 'priya@company.local', position: 'Developer', jobRoleId: 13, reportsToId: 2, reportsTo: { id: 2, name: 'Ravi Kumar' } })
const ARJUN = makeUser({ id: 4, role: 'employee', name: 'Arjun Rao', email: 'arjun@company.local', reportsToId: 2, reportsTo: { id: 2, name: 'Ravi Kumar' } })
const ROLES = [
  { id: 13, name: 'Developer', access: 'staff', people: 1 }, { id: 11, name: 'System Head', access: 'head', people: 2 },
  { id: 12, name: 'Team Lead', access: 'lead', people: 0 }, { id: 14, name: 'Tester', access: 'staff', people: 0 },
]
const EVERYONE = [ADMIN, RAVI, MEERA, PRIYA, ARJUN]

const check = (over: Partial<DeactivationCheck> = {}): DeactivationCheck => ({
  user: { id: 3, name: 'Priya Sharma', role: 'employee' },
  canDeactivate: true, blockers: [], openTasks: [], warning: null,
  reassignOptions: [{ id: 4, name: 'Arjun Rao', role: 'employee', position: null, reportsToId: 2 }, { id: 2, name: 'Ravi Kumar', role: 'manager', position: 'Team Lead', reportsToId: null }],
  ...over,
})
const TWO_TASKS = [
  { id: 21, title: 'Fix printer', status: 'pending' as const, priority: 'high' as const, deadline: '2030-01-01T06:30:00.000Z' },
  { id: 22, title: 'Sales report', status: 'in_progress' as const, priority: 'low' as const, deadline: '2030-01-05T06:30:00.000Z' },
]

function setup(meRole: Role, extra: Routes = {}, users: User[] = EVERYONE, meOver: Partial<User> = {}) {
  tokenStore.set('saved')
  const me = { ...(meRole === 'admin' ? ADMIN : RAVI), ...meOver }
  const api = mockApi({
    'GET /auth/me': [200, { user: me }],
    'GET /notifications/unread-count': [200, { unreadCount: 0 }],
    'GET /tasks': [200, { tasks: [] }],
    'GET /roles': [200, { roles: ROLES }],
    'GET /users': (_b, path) => {
      const q = new URLSearchParams(path.split('?')[1])
      let list = meRole === 'manager' ? users.filter((u) => u.reportsToId === me.id) : users
      if (q.get('role')) list = list.filter((u) => u.role === q.get('role'))
      if (q.get('pending')) list = list.filter((u) => u.isApproved === false)
      return [200, { users: list }]
    },
    ...extra,
  })
  renderApp(<App />, { route: '/users' })
  return api
}
const usersQuery = (calls: { method: string; path: string }[]) =>
  calls.filter((c) => c.method === 'GET' && c.path.startsWith('/users?') && !c.path.includes('role=manager') && c.path !== '/users?pending=true').at(-1)?.path
const sent = (calls: { method: string; path: string; body: unknown }[], method: string, path: string) =>
  calls.find((c) => c.method === method && c.path === path)?.body

async function openPerson(name: string) {
  // the name cell comes first (the same text can also be a role badge or a "Reports to" cell)
  await userEvent.click(within(await screen.findByRole('table')).getAllByText(name)[0])
  return screen.getByRole('dialog', { name })
}

describe('Users page — list & filters', () => {
  it('admin sees everyone with role, manager and status', async () => {
    const { calls } = setup('admin')
    const table = await screen.findByRole('table')
    const priya = within(table).getByText('Priya Sharma').closest('tr')!
    expect(priya).toHaveTextContent('priya@company.local')
    expect(priya).toHaveTextContent('Developer') // the admin's own role name
    expect(within(table).getByText('Ravi Kumar', { selector: 'p' }).closest('tr')).toHaveTextContent('System Head')
    expect(priya).toHaveTextContent('Ravi Kumar') // reports to
    expect(priya).toHaveTextContent('Active')
    expect(within(table).getAllByText('Admin')[0].closest('tr')).toHaveTextContent('(you)')
    expect(usersQuery(calls)).toBe('/users?active=true') // "Active" tab is the default
  })

  it('tabs, search and filters go to the server', async () => {
    const { calls } = setup('admin')
    await screen.findByRole('table')
    await userEvent.click(screen.getByRole('button', { name: 'Deactivated' }))
    await waitFor(() => expect(usersQuery(calls)).toBe('/users?active=false'))
    await userEvent.click(screen.getByRole('button', { name: 'All' }))
    await userEvent.selectOptions(await screen.findByLabelText('Role'), 'Developer')
    await userEvent.selectOptions(screen.getByLabelText('Team'), "Ravi Kumar's team")
    await userEvent.type(screen.getByLabelText('Search people'), 'pri')
    await waitFor(() => expect(usersQuery(calls)).toBe('/users?jobRoleId=13&managerId=2&search=pri'))
  })

  it('manager sees "My team", without the admin-only filters', async () => {
    setup('manager')
    expect(await screen.findByRole('heading', { name: 'My team' })).toBeInTheDocument()
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('row')).toHaveLength(3) // header + Priya + Arjun
    expect(screen.queryByLabelText('Role')).not.toBeInTheDocument()
    expect(within(table).getByText('Reports to')).toBeInTheDocument() // there can be levels in between
  })

  it('empty team → friendly message', async () => {
    setup('manager', {}, [ADMIN, RAVI])
    expect(await screen.findByText('Nobody is in your team yet')).toBeInTheDocument()
  })
})

describe('Users page — add & edit', () => {
  it('admin adds an employee under a manager', async () => {
    const { calls } = setup('admin', { 'POST /users': [201, { user: PRIYA }] })
    await userEvent.click(await screen.findByRole('button', { name: '+ Add person' }))
    const dialog = screen.getByRole('dialog', { name: 'Add a person' })
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Kiran Das')
    await userEvent.type(within(dialog).getByLabelText('Email (used to log in)'), 'Kiran@Company.local')
    await userEvent.type(within(dialog).getByLabelText('Starting password'), 'Welcome@123')
    await userEvent.selectOptions(within(dialog).getByLabelText('Role'), 'Developer')
    await userEvent.selectOptions(within(dialog).getByLabelText('Reports to'), 'Meera Iyer')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add person' }))
    await waitFor(() => expect(sent(calls, 'POST', '/users')).toEqual({
      name: 'Kiran Das', email: 'kiran@company.local', password: 'Welcome@123', jobRoleId: 13, reportsToId: 5,
    }))
    expect(await screen.findByText(/Kiran Das was added/)).toBeInTheDocument()
  })

  it('a new Team Lead can report to a System Head', async () => {
    const { calls } = setup('admin', { 'POST /users': [201, { user: MEERA }] })
    await userEvent.click(await screen.findByRole('button', { name: '+ Add person' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.selectOptions(within(dialog).getByLabelText('Role'), 'Team Lead')
    expect(within(dialog).getByText('Leads a team')).toBeInTheDocument() // says what the role may do
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Anu')
    await userEvent.type(within(dialog).getByLabelText('Email (used to log in)'), 'anu@company.local')
    await userEvent.type(within(dialog).getByLabelText('Starting password'), 'Welcome@123')
    await userEvent.selectOptions(within(dialog).getByLabelText('Reports to'), 'Ravi Kumar')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add person' }))
    await waitFor(() => expect(sent(calls, 'POST', '/users')).toMatchObject({ jobRoleId: 12, reportsToId: 2 }))
  })

  it("editing a manager: people below them can't be their boss", async () => {
    const anu = makeUser({ id: 6, name: 'Anu Nair', reportsToId: 5, reportsTo: { id: 5, name: 'Meera Iyer' } })
    setup('admin', {}, [...EVERYONE, anu])
    await userEvent.click(within(await openPerson('Meera Iyer')).getByRole('button', { name: 'Edit' }))
    const select = within(screen.getByRole('dialog', { name: 'Edit Meera Iyer' })).getByLabelText('Reports to')
    expect(within(select).getByRole('option', { name: 'Ravi Kumar' })).toBeInTheDocument()
    expect(within(select).queryByRole('option', { name: 'Anu Nair' })).not.toBeInTheDocument()
    expect(within(select).queryByRole('option', { name: 'Meera Iyer' })).not.toBeInTheDocument()
  })

  it('Team Lead (switch off): sees the team but no Add, Edit, Deactivate or Reset', async () => {
    setup('manager', {}, EVERYONE, { canManagePeople: false })
    const detail = await openPerson('Priya Sharma')
    expect(screen.queryByRole('button', { name: '+ Add team member' })).not.toBeInTheDocument()
    for (const name of ['Edit', 'Deactivate', 'Reset password']) {
      expect(within(detail).queryByRole('button', { name })).not.toBeInTheDocument()
    }
  })

  it('Organisation tab: the tree, folding a branch, opening a person', async () => {
    setup('admin')
    await userEvent.click(await screen.findByRole('button', { name: 'Organisation' }))
    const tree = await screen.findByRole('list', { name: 'Organisation' })
    expect(within(tree).getByText('Priya Sharma')).toBeInTheDocument()
    expect(within(tree).getByText(/2 below/)).toBeInTheDocument()
    await userEvent.click(within(tree).getByRole('button', { name: 'Hide the people below Ravi Kumar' }))
    expect(within(tree).queryByText('Priya Sharma')).not.toBeInTheDocument()
    await userEvent.click(within(tree).getByText('Meera Iyer'))
    expect(screen.getByRole('dialog', { name: 'Meera Iyer' })).toBeInTheDocument()
  })

  it('checks the form before sending', async () => {
    const { calls } = setup('admin')
    await userEvent.click(await screen.findByRole('button', { name: '+ Add person' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Email (used to log in)'), 'not-an-email')
    await userEvent.type(within(dialog).getByLabelText('Starting password'), 'short')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add person' }))
    expect(within(dialog).getByText('Name is required')).toBeInTheDocument()
    expect(within(dialog).getByText('Choose a role', { selector: 'p' })).toBeInTheDocument()
    expect(within(dialog).getByText(/valid email/)).toBeInTheDocument()
    expect(within(dialog).getByText('At least 8 characters')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('"Generate" fills in a strong password and shows it', async () => {
    setup('admin')
    await userEvent.click(await screen.findByRole('button', { name: '+ Add person' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Generate' }))
    const input = within(dialog).getByLabelText('Starting password')
    expect(input).toHaveAttribute('type', 'text')
    expect((input as HTMLInputElement).value).toHaveLength(12)
  })

  it('email already in use → server message inside the form', async () => {
    setup('admin', { 'POST /users': [409, { message: 'That email is already in use' }] })
    await userEvent.click(await screen.findByRole('button', { name: '+ Add person' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'X Y')
    await userEvent.type(within(dialog).getByLabelText('Email (used to log in)'), 'priya@company.local')
    await userEvent.type(within(dialog).getByLabelText('Starting password'), 'Welcome@123')
    await userEvent.selectOptions(within(dialog).getByLabelText('Role'), 'Developer')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add person' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('already in use')
  })

  it('manager adds a team member: only roles that do tasks, no "Reports to"', async () => {
    const { calls } = setup('manager', { 'POST /users': [201, { user: PRIYA }] })
    await userEvent.click(await screen.findByRole('button', { name: '+ Add team member' }))
    const dialog = screen.getByRole('dialog', { name: 'Add a team member' })
    expect(within(dialog).queryByLabelText('Reports to')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('option', { name: 'System Head' })).not.toBeInTheDocument()
    await userEvent.selectOptions(within(dialog).getByLabelText('Role'), 'Tester')
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Kiran Das')
    await userEvent.type(within(dialog).getByLabelText('Email (used to log in)'), 'kiran@company.local')
    await userEvent.type(within(dialog).getByLabelText('Starting password'), 'Welcome@123')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add person' }))
    await waitFor(() => expect(sent(calls, 'POST', '/users')).toEqual({
      name: 'Kiran Das', email: 'kiran@company.local', password: 'Welcome@123', jobRoleId: 14,
    }))
  })

  it('admin edit sends only what changed (moving Priya to Meera\'s team)', async () => {
    const { calls } = setup('admin', { 'PATCH /users/3': [200, { user: PRIYA }] })
    const detail = await openPerson('Priya Sharma')
    await userEvent.click(within(detail).getByRole('button', { name: 'Edit' }))
    const form = screen.getByRole('dialog', { name: 'Edit Priya Sharma' })
    await userEvent.selectOptions(within(form).getByLabelText('Reports to'), 'Meera Iyer')
    await userEvent.click(within(form).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(sent(calls, 'PATCH', '/users/3')).toEqual({ reportsToId: 5 }))
  })

  it('manager edit: email locked, role only among those that do tasks', async () => {
    const { calls } = setup('manager', { 'PATCH /users/3': [200, { user: PRIYA }] })
    const detail = await openPerson('Priya Sharma')
    await userEvent.click(within(detail).getByRole('button', { name: 'Edit' }))
    const form = screen.getByRole('dialog', { name: 'Edit Priya Sharma' })
    expect(within(form).getByLabelText('Email (used to log in)')).toBeDisabled()
    expect(within(form).getByLabelText('Role')).toHaveValue('13')
    await userEvent.selectOptions(within(form).getByLabelText('Role'), 'Tester')
    await userEvent.click(within(form).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(sent(calls, 'PATCH', '/users/3')).toEqual({ jobRoleId: 14 }))
  })

  it('own account: no Deactivate or Reset password', async () => {
    setup('admin')
    const detail = await openPerson('Admin')
    expect(within(detail).getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument()
    expect(within(detail).queryByRole('button', { name: 'Reset password' })).not.toBeInTheDocument()
  })
})

describe('Users page — roles the admin names', () => {
  it('Edit button on the row opens the form directly', async () => {
    setup('admin')
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Priya Sharma' }))
    expect(screen.getByRole('dialog', { name: 'Edit Priya Sharma' })).toBeInTheDocument()
  })

  it('adds a role with a name and what it can do', async () => {
    const { calls } = setup('admin', { 'POST /roles': [201, { role: ROLES[0] }] })
    await userEvent.click(await screen.findByRole('button', { name: 'Roles' }))
    const list = screen.getByRole('dialog', { name: 'Roles' })
    expect(await within(list).findByText('System Head')).toBeInTheDocument()
    expect(within(list).getByText('Leads a team and manages people · 2 people')).toBeInTheDocument()
    await userEvent.click(within(list).getByRole('button', { name: '+ New role' }))
    const form = screen.getByRole('dialog', { name: 'New role' })
    await userEvent.type(within(form).getByLabelText('Role name'), 'Accounts Head')
    await userEvent.click(within(form).getByRole('radio', { name: /Also gives tasks/ }))
    await userEvent.click(within(form).getByRole('button', { name: 'Save role' }))
    await waitFor(() => expect(sent(calls, 'POST', '/roles')).toEqual({ name: 'Accounts Head', access: 'lead' }))
    expect(await screen.findByText('Role "Accounts Head" added')).toBeInTheDocument()
  })

  it('renames a role; one in use has no Delete, an unused one has', async () => {
    const { calls } = setup('admin', { 'PATCH /roles/11': [200, { role: ROLES[1] }], 'DELETE /roles/12': [200, { message: 'ok' }] })
    await userEvent.click(await screen.findByRole('button', { name: 'Roles' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Edit role System Head' }))
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    expect(screen.getByText('This changes the 2 people who have this role.')).toBeInTheDocument()
    await userEvent.clear(screen.getByLabelText('Role name'))
    await userEvent.type(screen.getByLabelText('Role name'), 'Department Head')
    await userEvent.click(screen.getByRole('button', { name: 'Save role' }))
    await waitFor(() => expect(sent(calls, 'PATCH', '/roles/11')).toEqual({ name: 'Department Head', access: 'head' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Edit role Team Lead' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/roles/12')).toBe(true))
  })

  it("managers don't see the Roles button", async () => {
    setup('manager')
    await screen.findByRole('table')
    expect(screen.queryByRole('button', { name: 'Roles' })).not.toBeInTheDocument()
  })
})

describe('Users page — deactivation warning', () => {
  it('no open tasks → simple confirm', async () => {
    const { calls } = setup('admin', {
      'GET /users/3/deactivation-check': [200, check()],
      'PATCH /users/3': [200, { user: { ...PRIYA, isActive: false } }],
    })
    await userEvent.click(within(await openPerson('Priya Sharma')).getByRole('button', { name: 'Deactivate' }))
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Priya Sharma?' })
    expect(await within(dialog).findByText('They have no unfinished tasks.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(sent(calls, 'PATCH', '/users/3')).toEqual({ isActive: false }))
    expect(await screen.findByText('Priya Sharma was deactivated.')).toBeInTheDocument()
  })

  it('open tasks → warning, moved to the chosen person by default', async () => {
    const { calls } = setup('admin', {
      'GET /users/3/deactivation-check': [200, check({ openTasks: TWO_TASKS, warning: 'Priya Sharma has 2 unfinished task(s). Reassign them or keep them assigned.' })],
      'PATCH /users/3': [200, { user: PRIYA, reassignedTasks: 2, reassignedTo: 'Ravi Kumar' }],
    })
    await userEvent.click(within(await openPerson('Priya Sharma')).getByRole('button', { name: 'Deactivate' }))
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Priya Sharma?' })
    expect(await within(dialog).findByText(/has 2 unfinished task/)).toBeInTheDocument()
    expect(within(dialog).getByText('Fix printer')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Move tasks to')).toHaveValue('4') // first option preselected
    await userEvent.selectOptions(within(dialog).getByLabelText('Move tasks to'), '2')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move 2 task(s) & deactivate' }))
    await waitFor(() => expect(sent(calls, 'PATCH', '/users/3')).toEqual({ isActive: false, reassignTasksTo: 2 }))
    expect(await screen.findByText('Priya Sharma was deactivated. 2 task(s) moved to Ravi Kumar.')).toBeInTheDocument()
  })

  it('"keep them assigned" sends keepTasks', async () => {
    const { calls } = setup('admin', {
      'GET /users/3/deactivation-check': [200, check({ openTasks: TWO_TASKS, warning: '2 unfinished' })],
      'PATCH /users/3': [200, { user: PRIYA }],
    })
    await userEvent.click(within(await openPerson('Priya Sharma')).getByRole('button', { name: 'Deactivate' }))
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Priya Sharma?' })
    await userEvent.click(await within(dialog).findByLabelText(/Keep them assigned/))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(sent(calls, 'PATCH', '/users/3')).toEqual({ isActive: false, keepTasks: true }))
  })

  it('blockers (manager with a team) → explained, no Deactivate button', async () => {
    setup('admin', {
      'GET /users/2/deactivation-check': [200, check({ canDeactivate: false, blockers: ["Move this manager's 2 team member(s) to another manager first"] })],
    })
    await userEvent.click(within(await openPerson('Ravi Kumar')).getByRole('button', { name: 'Deactivate' }))
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Ravi Kumar?' })
    expect(await within(dialog).findByText(/2 team member\(s\) to another manager/)).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: /Deactivate/ })).not.toBeInTheDocument()
  })

  it('a task arrives while the dialog is open (409 OPEN_TASKS) → list refreshed, asked again', async () => {
    let checks = 0
    const { calls } = setup('admin', {
      'GET /users/3/deactivation-check': () => [200, check(checks++ === 0 ? {} : { openTasks: TWO_TASKS.slice(0, 1), warning: '1 unfinished' })],
      'PATCH /users/3': [409, { message: 'Priya Sharma still has 1 unfinished task(s).', code: 'OPEN_TASKS', openTasks: TWO_TASKS.slice(0, 1) }],
    })
    await userEvent.click(within(await openPerson('Priya Sharma')).getByRole('button', { name: 'Deactivate' }))
    const dialog = screen.getByRole('dialog', { name: 'Deactivate Priya Sharma?' })
    await within(dialog).findByText('They have no unfinished tasks.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }))
    expect(await within(dialog).findByText(/New tasks were given to them a moment ago/)).toBeInTheDocument()
    expect(await within(dialog).findByText('Fix printer')).toBeInTheDocument()
    expect(calls.filter((c) => c.path === '/users/3/deactivation-check')).toHaveLength(2)
  })
})

describe('Users page — move tasks, reset password, reactivate', () => {
  it('move only the ticked tasks', async () => {
    const { calls } = setup('manager', {
      'GET /tasks': [200, { tasks: [{ id: 21, status: 'pending', isOverdue: false }] }],
      'GET /users/3/deactivation-check': [200, check({ openTasks: TWO_TASKS })],
      'POST /users/3/reassign-tasks': [200, { message: 'Moved 1 task(s) from Priya Sharma to Arjun Rao', reassignedTasks: 1 }],
    })
    const detail = await openPerson('Priya Sharma')
    await userEvent.click(await within(detail).findByRole('button', { name: 'Move open tasks' }))
    const dialog = screen.getByRole('dialog', { name: "Move Priya Sharma's open tasks" })
    await userEvent.click(await within(dialog).findByRole('checkbox', { name: /Sales report/ })) // untick
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move 1 task' }))
    await waitFor(() => expect(sent(calls, 'POST', '/users/3/reassign-tasks')).toEqual({ toUserId: 4, taskIds: [21] }))
    expect(await screen.findByText('Moved 1 task(s) from Priya Sharma to Arjun Rao')).toBeInTheDocument()
  })

  it('all tasks ticked → no task list sent (move everything)', async () => {
    const { calls } = setup('admin', {
      'GET /tasks': [200, { tasks: [{ id: 21, status: 'pending', isOverdue: false }] }],
      'GET /users/3/deactivation-check': [200, check({ openTasks: TWO_TASKS })],
      'POST /users/3/reassign-tasks': [200, { message: 'Moved 2 task(s)' }],
    })
    await userEvent.click(await within(await openPerson('Priya Sharma')).findByRole('button', { name: 'Move open tasks' }))
    const dialog = screen.getByRole('dialog')
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Move 2 tasks' }))
    await waitFor(() => expect(sent(calls, 'POST', '/users/3/reassign-tasks')).toEqual({ toUserId: 4 }))
  })

  it('reset password', async () => {
    const { calls } = setup('admin', { 'POST /users/3/reset-password': [200, { message: 'Password reset for Priya Sharma. They were logged out everywhere.' }] })
    await userEvent.click(within(await openPerson('Priya Sharma')).getByRole('button', { name: 'Reset password' }))
    const dialog = screen.getByRole('dialog', { name: 'Reset password for Priya Sharma' })
    await userEvent.type(within(dialog).getByLabelText('New password'), 'abc')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }))
    expect(within(dialog).getByText('At least 8 characters')).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('New password'), 'defgh12')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reset password' }))
    await waitFor(() => expect(sent(calls, 'POST', '/users/3/reset-password')).toEqual({ newPassword: 'abcdefgh12' }))
    expect(await screen.findByText(/logged out everywhere/)).toBeInTheDocument()
  })

  it('reactivate a deactivated person', async () => {
    const gone = { ...ARJUN, isActive: false }
    const { calls } = setup('admin', { 'PATCH /users/4': [200, { user: ARJUN }] }, [ADMIN, RAVI, gone])
    await userEvent.click(within(await openPerson('Arjun Rao')).getByRole('button', { name: 'Reactivate' }))
    const dialog = screen.getByRole('dialog', { name: 'Reactivate Arjun Rao?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reactivate' }))
    await waitFor(() => expect(sent(calls, 'PATCH', '/users/4')).toEqual({ isActive: true }))
    expect(await screen.findByText('Arjun Rao can log in again.')).toBeInTheDocument()
  })
})

describe('Users page — "No tasks" tab', () => {
  const free = (over: Record<string, unknown>) => ({
    id: 3, name: 'Priya Sharma', role: 'employee', position: 'Developer', reportsTo: { id: 2, name: 'Ravi Kumar' },
    free: true, openTasks: 0, overdueTasks: 0, nextDeadline: null,
    freeSince: '2026-12-21T04:30:00.000Z', freeMinutes: 1590, onlineMinutesWhileFree: 150, onlineCountedFrom: '2026-12-21T04:30:00.000Z',
    online: true, lastCompletedTask: { id: 9, title: 'Fix printer', completedAt: '2026-12-21T04:30:00.000Z' },
    ...over,
  })
  const AVAIL = {
    people: [free({}), free({ id: 4, name: 'Arjun Rao', position: null, freeMinutes: 45, onlineMinutesWhileFree: 0, online: false, lastCompletedTask: null })],
    summary: { total: 5, free: 2, busy: 3 }, lookbackDays: 92,
  }

  it('lists free people: how long, logged-in time, last task', async () => {
    const { calls } = setup('admin', { 'GET /users/availability': [200, AVAIL] })
    await userEvent.click(await screen.findByRole('button', { name: 'No tasks' }))
    const table = await screen.findByRole('table')
    expect(screen.getByText(/of 5 people have no unfinished tasks/)).toBeInTheDocument()
    const priya = within(table).getByText('Priya Sharma').closest('tr')!
    expect(priya).toHaveTextContent('1d 2h')        // free for (1590 min)
    expect(priya).toHaveTextContent('2h 30m')       // logged in meanwhile
    expect(priya).toHaveTextContent('online now')
    expect(priya).toHaveTextContent('“Fix printer”')
    expect(within(table).getByText('Arjun Rao').closest('tr')).toHaveTextContent('Has never had a task')
    expect(calls.some((c) => c.path === '/users/availability?free=true')).toBe(true)
    expect(calls.some((c) => c.path.startsWith('/users?') && c.path.includes('active'))).toBe(true) // only from the first tab
  })

  it('role / team filters and search apply to the free list', async () => {
    const { calls } = setup('admin', { 'GET /users/availability': [200, AVAIL] })
    await userEvent.click(await screen.findByRole('button', { name: 'No tasks' }))
    await screen.findByRole('table')
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'System Head')
    await waitFor(() => expect(calls.some((c) => c.path === '/users/availability?free=true&jobRoleId=11')).toBe(true))
    await userEvent.type(screen.getByLabelText('Search people'), 'arj')
    await waitFor(() => expect(within(screen.getByRole('table')).queryByText('Priya Sharma')).not.toBeInTheDocument())
    expect(within(screen.getByRole('table')).getByText('Arjun Rao')).toBeInTheDocument()
  })

  it('everyone busy → "Everyone has work"', async () => {
    setup('manager', { 'GET /users/availability': [200, { people: [], summary: { total: 2, free: 0, busy: 2 }, lookbackDays: 92 }] })
    await userEvent.click(await screen.findByRole('button', { name: 'No tasks' }))
    expect(await screen.findByText('Everyone has work')).toBeInTheDocument()
    expect(screen.getByText(/of 2 team members/)).toBeInTheDocument()
  })

  it('"Give a task" opens the new-task form with that person chosen', async () => {
    setup('manager', {
      'GET /users/availability': [200, AVAIL],
      'GET /users': [200, { users: [PRIYA, ARJUN] }],
    })
    await userEvent.click(await screen.findByRole('button', { name: 'No tasks' }))
    const row = within(await screen.findByRole('table')).getByText('Arjun Rao').closest('tr')!
    await userEvent.click(within(row).getByRole('button', { name: 'Give a task' }))
    const form = await screen.findByRole('dialog', { name: 'New task' })
    await waitFor(() => expect(within(form).getByRole('checkbox', { name: /Arjun Rao/ })).toBeChecked())
  })
})

describe('Users page — the admin edits their OWN account', () => {
  it('can change own name + email (role stays locked); the menu shows the new name at once', async () => {
    let me = ADMIN
    const { calls } = setup('admin', {
      'GET /auth/me': () => [200, { user: me }],
      'PATCH /users/1': (body) => { me = { ...ADMIN, ...(body as object) } as typeof ADMIN; return [200, { user: me }] },
    })
    const detail = await openPerson('Admin')
    await userEvent.click(within(detail).getByRole('button', { name: 'Edit' }))
    const form = screen.getByRole('dialog', { name: 'Edit Admin' })
    expect(within(form).getByLabelText('Email (used to log in)')).toBeEnabled()
    expect(within(form).queryByLabelText('Role')).not.toBeInTheDocument() // the admin stays admin
    await userEvent.clear(within(form).getByLabelText('Full name'))
    await userEvent.type(within(form).getByLabelText('Full name'), 'Thejas K')
    await userEvent.clear(within(form).getByLabelText('Email (used to log in)'))
    await userEvent.type(within(form).getByLabelText('Email (used to log in)'), 'Principal@MIT.local')
    await userEvent.click(within(form).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH' && c.path === '/users/1')?.body).toEqual({ name: 'Thejas K', email: 'principal@mit.local' }))
    // the menu (sidebar) now shows the new name without a page refresh
    expect(await screen.findByText('Thejas K', { selector: 'p' })).toBeInTheDocument()
  })
})

describe('Users page — approval of people a manager adds', () => {
  const NEW = makeUser({ id: 9, role: 'employee', name: 'Kiran Das', email: 'kiran@company.local', isActive: false, isApproved: false, reportsToId: 2, reportsTo: { id: 2, name: 'Ravi Kumar' } })

  it('manager: adding someone says it went to the admin', async () => {
    setup('manager', { 'POST /users': [201, { user: NEW, message: 'Kiran Das was sent to the admin for approval. They can log in once it\'s approved.' }] })
    await userEvent.click(await screen.findByRole('button', { name: '+ Add team member' }))
    await userEvent.type(screen.getByLabelText('Full name'), 'Kiran Das')
    await userEvent.type(screen.getByLabelText('Email (used to log in)'), 'kiran@company.local')
    await userEvent.click(screen.getByRole('button', { name: 'Generate' }))
    await userEvent.selectOptions(screen.getByLabelText('Role'), 'Developer')
    await userEvent.click(screen.getByRole('button', { name: 'Add person' }))
    expect(await screen.findByText(/sent to the admin for approval/)).toBeInTheDocument()
  })

  it('admin: banner, "Waiting for approval" tab and Approve', async () => {
    const { calls } = setup('admin', { 'POST /users/9/approve': [200, { user: { ...NEW, isActive: true, isApproved: true }, message: 'Kiran Das is approved and can log in now' }] }, [...EVERYONE, NEW])
    expect(await screen.findByText(/1 person is waiting for your approval/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Review' }))
    expect(screen.getByRole('button', { name: /^Waiting for approval/ })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click((await screen.findAllByText('Kiran Das'))[0])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Waiting for approval')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))
    expect(await screen.findByText('Kiran Das is approved and can log in now')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST' && c.path === '/users/9/approve')).toBe(true)
  })

  it('admin: Decline asks first', async () => {
    const { calls } = setup('admin', { 'POST /users/9/reject': [200, { message: 'Request to add Kiran Das declined' }] }, [...EVERYONE, NEW])
    await userEvent.click(await screen.findByRole('button', { name: 'Review' }))
    await userEvent.click((await screen.findAllByText('Kiran Das'))[0])
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Decline' }))
    expect(await screen.findByText('Decline Kiran Das?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Decline' }))
    expect(await screen.findByText('Request to add Kiran Das declined')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST' && c.path === '/users/9/reject')).toBe(true)
  })

  it('manager: sees the request as waiting, with no Approve button', async () => {
    setup('manager', {}, [...EVERYONE, NEW])
    await userEvent.click(await screen.findByRole('button', { name: /^Waiting for approval/ }))
    await userEvent.click((await screen.findAllByText('Kiran Das'))[0])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Waiting for the admin's approval/)).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  })
})
