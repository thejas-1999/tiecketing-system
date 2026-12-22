import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api, SESSION_ENDED_EVENT, tokenStore } from '../lib/api'
import type { User } from '../types'
import { AuthContext, HEARTBEAT_MS } from './useAuth'

// Keeps track of who is logged in. Wrap the whole app in <AuthProvider>; read it with useAuth().

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(() => !!tokenStore.get())
  const [notice, setNotice] = useState<string | null>(null)

  // 1. Page load: if a token is saved, ask the server who we are (it may have expired)
  useEffect(() => {
    if (!tokenStore.get()) return
    api.get<{ user: User }>('/auth/me')
      .then(({ user }) => setUser(user))
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false))
  }, [])

  // 2. Any API call answered 401 → we're logged out (api.ts already cleared the token)
  useEffect(() => {
    const onEnded = (e: Event) => {
      setUser(null)
      setNotice((e as CustomEvent<string>).detail || 'Your session ended. Please log in again.')
    }
    window.addEventListener(SESSION_ENDED_EVENT, onEnded)
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onEnded)
  }, [])

  // 3. While logged in: heartbeat every minute (keeps the attendance session alive)
  useEffect(() => {
    if (!user) return
    const id = window.setInterval(() => {
      api.post('/auth/heartbeat').catch(() => { /* a 401 is handled by the listener above */ })
    }, HEARTBEAT_MS)
    return () => window.clearInterval(id)
  }, [user])

  const login = useCallback(async (email: string, password: string) => {
    const { token, user } = await api.post<{ token: string; user: User }>('/auth/login', { email, password })
    tokenStore.set(token)
    setNotice(null)
    setUser(user)
  }, [])

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout') // records the logout time
    } finally {
      tokenStore.clear()
      setUser(null)
    }
  }, [])

  const clearNotice = useCallback(() => setNotice(null), [])

  // After editing your own name/email on the Users page, the menu shows it straight away
  const refreshUser = useCallback(async () => {
    const { user } = await api.get<{ user: User }>('/auth/me')
    setUser(user)
  }, [])

  const value = useMemo(
    () => ({ user, loading, notice, login, logout, clearNotice, refreshUser }),
    [user, loading, notice, login, logout, clearNotice, refreshUser],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
