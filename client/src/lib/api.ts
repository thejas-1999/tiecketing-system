// One place for every call to the backend.
// - adds the login token (Authorization: Bearer ...)
// - turns error responses into an ApiError with the server's message
// - on 401 (not logged in / session ended) tells the app to go back to the login page

const TOKEN_KEY = 'ticketing.token'

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

export class ApiError extends Error {
  status: number
  details: Record<string, unknown>

  constructor(status: number, message: string, details: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.details = details // extra fields, e.g. { code: 'OPEN_TASKS', openTasks: [...] }
  }
}

// Fired when the server says we're not logged in any more (AuthContext listens for it)
export const SESSION_ENDED_EVENT = 'ticketing:session-ended'

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const token = tokenStore.get()
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check that it is running and you are on the office network.')
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const { message, ...details } = data as { message?: string }
    // A 401 on anything except the login form itself means our session is over
    if (res.status === 401 && path !== '/auth/login') {
      tokenStore.clear()
      window.dispatchEvent(new CustomEvent(SESSION_ENDED_EVENT, { detail: message }))
    }
    throw new ApiError(res.status, message || `Request failed (${res.status})`, details)
  }
  return data as T
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body ?? {}),
  delete: <T>(path: string) => request<T>('DELETE', path),
}

// Turn any error into a message to show the user
export const errorMessage = (err: unknown) =>
  err instanceof Error ? err.message : 'Something went wrong'
