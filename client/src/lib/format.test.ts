import { describe, expect, it } from 'vitest'
import { apiToIstInput, formatDateTime, formatMinutes, formatTime, istInputToApi } from './format'

describe('format helpers (IST)', () => {
  it('shows UTC times in IST', () => {
    expect(formatDateTime('2026-12-31T12:30:00.000Z')).toBe('31 Dec 2026, 6:00 pm')
    expect(formatTime('2026-12-31T12:30:00.000Z')).toBe('6:00 pm')
  })

  it('handles empty dates', () => {
    expect(formatDateTime(null)).toBe('—')
  })

  it('formats minutes as hours + minutes', () => {
    expect(formatMinutes(465)).toBe('7h 45m')
    expect(formatMinutes(45)).toBe('45m')
    expect(formatMinutes(0)).toBe('0m')
  })

  it('sends a picked date/time as IST, and shows an API date back in IST', () => {
    expect(istInputToApi('2026-12-31T18:00')).toBe('2026-12-31T18:00:00+05:30')
    expect(apiToIstInput('2026-12-31T12:30:00.000Z')).toBe('2026-12-31T18:00')
  })
})
