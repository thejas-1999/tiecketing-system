import { createContext, useContext } from 'react'
import type { User } from '../types'

export const HEARTBEAT_MS = 60_000 // "I'm still here" every minute; server logs out after 10 min of silence

export interface AuthState {
  user: User | null
  loading: boolean // true while we check a saved token on page load
  notice: string | null // e.g. "Session ended, please log in again"
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  clearNotice: () => void
  refreshUser: () => Promise<void> // reload my details, e.g. after editing my own name
}

export const AuthContext = createContext<AuthState | null>(null)

// Use in any component: const { user, logout } = useAuth()
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
