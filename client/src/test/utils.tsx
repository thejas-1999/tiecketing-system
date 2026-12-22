// Helpers shared by the tests
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import { AuthProvider } from '../auth/AuthContext'
import { ToastProvider } from '../components/ToastProvider'
import type { User } from '../types'

// A fake backend: map "METHOD /path" → [status, body]. Unknown routes answer 404.
// Every call is recorded in `calls` so tests can check what was sent.
// A route may also be written without its ?query — it then matches any query, and a function
// route receives the full path (e.g. '/tasks?status=pending') to answer differently per filter.
export type Routes = Record<string, [number, unknown] | ((body: unknown, path: string) => [number, unknown])>

export function mockApi(routes: Routes) {
  const calls: { method: string; path: string; body: unknown; headers: Record<string, string> }[] = []
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method || 'GET').toUpperCase()
    const path = url.replace(/^\/api/, '')
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, path, body, headers: (init?.headers || {}) as Record<string, string> })
    const route = routes[`${method} ${path}`] ?? routes[`${method} ${path.split('?')[0]}`]
    const [status, data] = typeof route === 'function' ? route(body, path) : route || [404, { message: 'Route not found' }]
    return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, fetchMock }
}

export const makeUser = (over: Partial<User> = {}): User => ({
  id: 1,
  name: 'Ravi Kumar',
  email: 'ravi@company.local',
  role: 'manager',
  position: 'Team Lead',
  isActive: true,
  reportsToId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
})

// Render inside the router + auth provider, starting at `route`
export function renderApp(ui: ReactNode, { route = '/' } = {}) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <ToastProvider>
        <AuthProvider>{ui}</AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  )
}
