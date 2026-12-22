import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import App from '../App'
import { tokenStore } from '../lib/api'
import { makeUser, mockApi, renderApp } from '../test/utils'
import type { Role } from '../types'

function setup(role: Role) {
  tokenStore.set('saved')
  mockApi({
    'GET /auth/me': [200, { user: makeUser({ role }) }],
    'GET /dashboard': [500, { message: 'not needed here' }],
  })
  renderApp(<App />)
}

const menuLabels = async () => {
  const nav = (await screen.findAllByRole('navigation', { name: 'Main' }))[0]
  return within(nav).getAllByRole('link').map((a) => a.textContent)
}

describe('Layout / navigation', () => {
  it('admin sees all menu items', async () => {
    setup('admin')
    expect(await menuLabels()).toEqual(['Dashboard', 'Tasks', 'Users', 'Attendance', 'Reports'])
  })

  it('manager sees "My Team"', async () => {
    setup('manager')
    expect(await menuLabels()).toEqual(['Dashboard', 'Tasks', 'My Team', 'Attendance', 'Reports'])
  })

  it('employee sees personal labels and no user management', async () => {
    setup('employee')
    expect(await menuLabels()).toEqual(['Dashboard', 'My Tasks', 'My Attendance', 'Reports'])
  })

  it('shows who is logged in', async () => {
    setup('manager')
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument()
    expect(screen.getByText('Team Lead')).toBeInTheDocument()
  })

  it('phone menu opens, and closes after choosing a page', async () => {
    setup('manager')
    await userEvent.click(await screen.findByRole('button', { name: 'Open menu' }))
    const drawer = screen.getByRole('dialog', { name: 'Menu' })
    await userEvent.click(within(drawer).getByRole('link', { name: 'Tasks' }))
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Tasks' })).toBeInTheDocument()
  })

  it('phone menu closes with the X button', async () => {
    setup('manager')
    await userEvent.click(await screen.findByRole('button', { name: 'Open menu' }))
    await userEvent.click(screen.getByRole('button', { name: 'Close menu' }))
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
  })
})

describe('Change password (from the menu)', () => {
  it('checks the fields, then sends current + new password', async () => {
    const { calls } = mockApi({
      'GET /auth/me': [200, { user: makeUser({ role: 'employee' }) }],
      'POST /auth/change-password': [200, { message: 'Password changed. You were logged out on your other devices.' }],
    })
    tokenStore.set('saved')
    renderApp(<App />)
    await userEvent.click((await screen.findAllByRole('button', { name: 'Change password' }))[0])
    const dialog = screen.getByRole('dialog', { name: 'Change your password' })
    await userEvent.type(within(dialog).getByLabelText('Current password'), 'Old@12345')
    await userEvent.type(within(dialog).getByLabelText('New password'), 'New@12345')
    await userEvent.type(within(dialog).getByLabelText('New password again'), 'New@1234x')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change password' }))
    expect(within(dialog).getByText("The two new passwords don't match")).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/auth/change-password')).toBe(false)

    await userEvent.clear(within(dialog).getByLabelText('New password again'))
    await userEvent.type(within(dialog).getByLabelText('New password again'), 'New@12345')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change password' }))
    await waitFor(() => expect(calls.find((c) => c.path === '/auth/change-password')?.body).toEqual({ currentPassword: 'Old@12345', newPassword: 'New@12345' }))
    expect(await screen.findByText(/logged out on your other devices/)).toBeInTheDocument()
  })

  it('wrong current password → the server message inside the dialog', async () => {
    mockApi({
      'GET /auth/me': [200, { user: makeUser({ role: 'employee' }) }],
      'POST /auth/change-password': [400, { message: 'Current password is incorrect' }],
    })
    tokenStore.set('saved')
    renderApp(<App />)
    await userEvent.click((await screen.findAllByRole('button', { name: 'Change password' }))[0])
    const dialog = screen.getByRole('dialog', { name: 'Change your password' })
    await userEvent.type(within(dialog).getByLabelText('Current password'), 'wrong-one')
    await userEvent.type(within(dialog).getByLabelText('New password'), 'New@12345')
    await userEvent.type(within(dialog).getByLabelText('New password again'), 'New@12345')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change password' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Current password is incorrect')
  })
})
