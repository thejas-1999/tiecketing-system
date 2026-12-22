import { useCallback, useEffect, useState } from 'react'
import { api } from './api'

export const UNREAD_POLL_MS = 30_000

// The number on the bell. Asks the server every 30 s — but only while the tab is visible,
// so 20 idle browser tabs don't keep the office PC busy. Comes back up to date as soon as
// you return to the tab.
export function useUnreadCount() {
  const [count, setCount] = useState(0)

  const refresh = useCallback(() => {
    api.get<{ unreadCount: number }>('/notifications/unread-count').then(
      (d) => setCount(d.unreadCount),
      () => {}, // keep the last number; a 401 is already handled by the api client (logs out)
    )
  }, [])

  useEffect(() => {
    refresh()
    const id = window.setInterval(() => { if (!document.hidden) refresh() }, UNREAD_POLL_MS)
    const onVisible = () => { if (!document.hidden) refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  return { count, setCount, refresh }
}
