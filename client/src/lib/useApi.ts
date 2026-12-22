import { useEffect, useState } from 'react'
import { api, errorMessage } from './api'

interface State<T> {
  path: string | null // which request this result belongs to
  data: T | null
  error: string | null
}

// Load data from the API: const { data, error, loading, reload } = useApi<Type>('/dashboard')
// - pass null as the path to skip loading
// - refreshMs: reload automatically every N ms (e.g. the dashboard every minute)
// - when the path changes (e.g. new filters) the old data stays visible until the new data arrives,
//   and a slow old response can never overwrite a newer one
export function useApi<T>(path: string | null, { refreshMs }: { refreshMs?: number } = {}) {
  const [state, setState] = useState<State<T>>({ path: null, data: null, error: null })
  const [reloadCount, setReloadCount] = useState(0)

  useEffect(() => {
    if (path === null) return
    let current = true // becomes false when the path changes or the page closes
    const load = () =>
      api.get<T>(path).then(
        (data) => { if (current) setState({ path, data, error: null }) },
        (err) => { if (current) setState((s) => ({ path, data: s.data, error: errorMessage(err) })) },
      )
    load()
    const id = refreshMs ? window.setInterval(load, refreshMs) : undefined
    return () => {
      current = false
      window.clearInterval(id)
    }
  }, [path, refreshMs, reloadCount])

  return {
    data: state.data,
    error: state.path === path ? state.error : null,
    loading: path !== null && state.path !== path, // waiting for the first answer for this path
    reload: () => setReloadCount((n) => n + 1),
  }
}
