// Everything is stored in UTC; people in the office read IST.
const IST = 'Asia/Kolkata'

// "31 Dec 2026, 6:00 pm"
export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: IST, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
  })
}

// "31 Dec 2026"
export function formatDate(iso: string | null | undefined) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-IN', { timeZone: IST, day: 'numeric', month: 'short', year: 'numeric' })
}

// "6:00 pm"
export function formatTime(iso: string | null | undefined) {
  if (!iso) return '—'
  return new Date(iso).toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit' })
}

// 465 → "7h 45m"
export function formatMinutes(minutes: number) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h ? `${h}h ${m}m` : `${m}m`
}

// Longer spans: 3000 → "2d 2h", 125 → "2h 5m"
export function formatDuration(minutes: number) {
  if (minutes < 1440) return formatMinutes(minutes)
  const d = Math.floor(minutes / 1440)
  const h = Math.floor((minutes % 1440) / 60)
  return h ? `${d}d ${h}h` : `${d}d`
}

// "in 3 hours" / "2 days ago" — for deadlines
export function relativeTime(iso: string) {
  const diff = new Date(iso).getTime() - Date.now()
  const abs = Math.abs(diff)
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86400000], ['hour', 3600000], ['minute', 60000],
  ]
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  for (const [unit, ms] of units) {
    if (abs >= ms || unit === 'minute') return rtf.format(Math.round(diff / ms), unit)
  }
  return ''
}

// A date+time picked in the form (<input type="datetime-local"> → "2026-12-31T18:00")
// means IST, so send it to the API with the IST offset.
export const istInputToApi = (value: string) => `${value}:00+05:30`

// API date → value for <input type="datetime-local"> in IST
export function apiToIstInput(iso: string) {
  const d = new Date(new Date(iso).getTime() + 330 * 60000) // + 5:30
  return d.toISOString().slice(0, 16)
}

export const STATUS_LABEL = { pending: 'Pending', in_progress: 'In Progress', completed: 'Completed' } as const
export const ROLE_LABEL = { admin: 'Admin', manager: 'Manager', employee: 'Employee' } as const
