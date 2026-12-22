import { describe, expect, it, vi } from 'vitest'
import { mockApi } from '../test/utils'
import { api, ApiError, SESSION_ENDED_EVENT, tokenStore } from './api'

describe('api client', () => {
  it('sends the saved token and parses JSON', async () => {
    tokenStore.set('abc123')
    const { calls } = mockApi({ 'GET /tasks': [200, { tasks: [] }] })
    await expect(api.get('/tasks')).resolves.toEqual({ tasks: [] })
    expect(calls[0].headers.Authorization).toBe('Bearer abc123')
  })

  it('sends a JSON body on POST', async () => {
    const { calls } = mockApi({ 'POST /tasks': [201, { task: { id: 1 } }] })
    await api.post('/tasks', { title: 'Report' })
    expect(calls[0].body).toEqual({ title: 'Report' })
    expect(calls[0].headers['Content-Type']).toBe('application/json')
  })

  it('turns an error response into ApiError with the server message and details', async () => {
    mockApi({ 'PATCH /users/3': [409, { message: 'Has open tasks', code: 'OPEN_TASKS', openTasks: [1, 2] }] })
    const err = (await api.patch('/users/3', { isActive: false }).catch((e: unknown) => e)) as ApiError
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(409)
    expect(err.message).toBe('Has open tasks')
    expect(err.details).toEqual({ code: 'OPEN_TASKS', openTasks: [1, 2] })
  })

  it('on 401 clears the token and announces "session ended"', async () => {
    tokenStore.set('old-token')
    mockApi({ 'GET /dashboard': [401, { message: 'Session ended, please log in again' }] })
    const listener = vi.fn()
    window.addEventListener(SESSION_ENDED_EVENT, listener)
    await expect(api.get('/dashboard')).rejects.toThrow('Session ended')
    expect(tokenStore.get()).toBeNull()
    expect(listener).toHaveBeenCalledOnce()
    window.removeEventListener(SESSION_ENDED_EVENT, listener)
  })

  it('a wrong password (401 on login) does NOT count as "session ended"', async () => {
    mockApi({ 'POST /auth/login': [401, { message: 'Invalid email or password' }] })
    const listener = vi.fn()
    window.addEventListener(SESSION_ENDED_EVENT, listener)
    await expect(api.post('/auth/login', {})).rejects.toThrow('Invalid email or password')
    expect(listener).not.toHaveBeenCalled()
    window.removeEventListener(SESSION_ENDED_EVENT, listener)
  })

  it('gives a clear message when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(api.get('/health')).rejects.toThrow('Cannot reach the server')
  })
})
