// Calendar days as "YYYY-MM-DD" strings in IST — the format the API's ?from= / ?to= use.
// IST is UTC+5:30 all year (no daylight saving), so plain arithmetic is safe.
const IST_OFFSET_MS = 330 * 60000

export const todayIST = (now = new Date()) => new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10)

export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// Monday of that week (the office week starts on Monday, same as the server)
export function startOfWeek(day: string) {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7))
}

export const startOfMonth = (day: string) => `${day.slice(0, 8)}01`

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)

// "2026-12-22" → "Tue, 22 Dec"
export function formatDay(day: string, withYear = false) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-IN', {
    timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', ...(withYear && { year: 'numeric' }),
  })
}

export type PresetKey = 'today' | 'week' | 'month' | 'last30'
export const PRESETS: { key: PresetKey; label: string; range: (today: string) => [string, string] }[] = [
  { key: 'today', label: 'Today', range: (t) => [t, t] },
  { key: 'week', label: 'This week', range: (t) => [startOfWeek(t), t] },
  { key: 'month', label: 'This month', range: (t) => [startOfMonth(t), t] },
  { key: 'last30', label: 'Last 30 days', range: (t) => [addDays(t, -29), t] },
]
