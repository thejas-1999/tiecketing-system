import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { tokenStore } from '../lib/api'
import { makeUser, mockApi, renderApp } from '../test/utils'
import type { Dashboard } from '../types'
import { HEARTBEAT_MS } from './useAuth'

const emptyDashboard = (role: Dashboard['role']): Dashboard => ({
  role, today: '2026-12-22', weekStart: '2026-12-21',
  tasks: { total: 0, pending: 0, inProgress: 0, completed: 0, overdue: 0, dueToday: 0, dueThisWeek: 0, completedToday: 0, completedThisWeek: 0 },
  upcoming: [], overdueTasks: [], unreadNotifications: 0,
  myAttendance: { todayMinutes: 0, weekMinutes: 0, daysPresentThisWeek: 0 },
})

afterEach(() => vi.useRealTimers())

describe('login flow', () => {
  it('signs in and lands on the dashboard', async () => {
    const user = makeUser({ role: 'employee', name: 'Priya Sharma' })
    const { calls } = mockApi({
      'POST /auth/login': [200, { token: 'tok-1', user }],
      'GET /dashboard': [200, emptyDashboard('employee')],
    })
    renderApp(<App />, { route: '/login' })

    await userEvent.type(screen.getByLabelText('Email'), 'priya@company.local')
    await userEvent.type(screen.getByLabelText('Password'), 'Welcome@123')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { name: /Priya/ })).toBeInTheDocument()
    expect(tokenStore.get()).toBe('tok-1')
    expect(calls[0].body).toEqual({ email: 'priya@company.local', password: 'Welcome@123' })
  })

  it('shows the server error on a wrong password', async () => {
    mockApi({ 'POST /auth/login': [401, { message: 'Invalid email or password' }] })
    renderApp(<App />, { route: '/login' })
    await userEvent.type(screen.getByLabelText('Email'), 'x@company.local')
    await userEvent.type(screen.getByLabelText('Password'), 'nope')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password')
    expect(tokenStore.get()).toBeNull()
  })

  it('asks for both fields before calling the server', async () => {
    const { calls } = mockApi({})
    renderApp(<App />, { route: '/login' })
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email and password')
    expect(calls).toHaveLength(0)
  })

  it('shows the "too many attempts" message from the server', async () => {
    mockApi({ 'POST /auth/login': [429, { message: 'Too many failed login attempts. Try again in 15 minute(s).' }] })
    renderApp(<App />, { route: '/login' })
    await userEvent.type(screen.getByLabelText('Email'), 'x@company.local')
    await userEvent.type(screen.getByLabelText('Password'), 'nope')
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many failed login attempts')
  })
})

describe('session handling', () => {
  it('not logged in → any page redirects to the login page', async () => {
    mockApi({})
    renderApp(<App />, { route: '/tasks' })
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('reload with a saved token → restores the user via /auth/me', async () => {
    tokenStore.set('saved')
    mockApi({
      'GET /auth/me': [200, { user: makeUser() }],
      'GET /dashboard': [200, emptyDashboard('manager')],
    })
    renderApp(<App />)
    expect(await screen.findByRole('heading', { name: /Ravi/ })).toBeInTheDocument()
  })

  it('saved token no longer valid → back to login with a notice', async () => {
    tokenStore.set('expired')
    mockApi({ 'GET /auth/me': [401, { message: 'Session ended, please log in again' }] })
    renderApp(<App />)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Session ended')
    expect(tokenStore.get()).toBeNull()
  })

  it('sends a heartbeat every minute while logged in', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    tokenStore.set('saved')
    const { calls } = mockApi({
      'GET /auth/me': [200, { user: makeUser() }],
      'GET /dashboard': [200, emptyDashboard('manager')],
      'POST /auth/heartbeat': [200, { ok: true }],
    })
    renderApp(<App />)
    await screen.findByRole('heading', { name: /Ravi/ })
    await act(async () => { vi.advanceTimersByTime(HEARTBEAT_MS * 2 + 10) })
    await waitFor(() => expect(calls.filter((c) => c.path === '/auth/heartbeat')).toHaveLength(2))
  })

  it('logout calls the server, clears the token and returns to login', async () => {
    tokenStore.set('saved')
    const { calls } = mockApi({
      'GET /auth/me': [200, { user: makeUser() }],
      'GET /dashboard': [200, emptyDashboard('manager')],
      'POST /auth/logout': [200, { message: 'Logged out' }],
    })
    renderApp(<App />)
    await screen.findByRole('heading', { name: /Ravi/ })
    await userEvent.click(screen.getAllByRole('button', { name: 'Log out' })[0])
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST' && c.path === '/auth/logout')).toBe(true)
    expect(tokenStore.get()).toBeNull()
  })

  it('employee opening /users is sent to the dashboard', async () => {
    tokenStore.set('saved')
    mockApi({
      'GET /auth/me': [200, { user: makeUser({ role: 'employee', name: 'Priya Sharma' }) }],
      'GET /dashboard': [200, emptyDashboard('employee')],
    })
    renderApp(
      <Routes><Route path="*" element={<App />} /></Routes>,
      { route: '/users' },
    )
    expect(await screen.findByRole('heading', { name: /Priya/ })).toBeInTheDocument()
  })
})

describe('Project credit', () => {
  it('the login page credits myG Institute of Technology (MIT)', async () => {
    mockApi({})
    renderApp(<App />, { route: '/login' })
    expect((await screen.findAllByText(/myG Institute of Technology \(MIT\)/)).length).toBeGreaterThan(0)
  })

  it('the app is called "MIT Office Tasks"', async () => {
    mockApi({})
    renderApp(<App />, { route: '/login' })
    expect((await screen.findAllByText('MIT Office Tasks')).length).toBeGreaterThan(0)
  })
})
