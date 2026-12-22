import { describe, expect, it } from 'vitest'
import { addDays, daysBetween, formatDay, PRESETS, startOfMonth, startOfWeek, todayIST } from './dates'

describe('IST calendar days', () => {
  it('today is the IST date, not the UTC one', () => {
    expect(todayIST(new Date('2026-12-22T19:00:00Z'))).toBe('2026-12-23') // 00:30 IST next day
    expect(todayIST(new Date('2026-12-22T18:00:00Z'))).toBe('2026-12-22') // 23:30 IST
  })
  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
  })
  it('weeks start on Monday', () => {
    expect(startOfWeek('2026-12-22')).toBe('2026-12-21') // Tuesday → Monday
    expect(startOfWeek('2026-12-27')).toBe('2026-12-21') // Sunday → previous Monday
    expect(startOfWeek('2026-12-21')).toBe('2026-12-21')
  })
  it('month start, day counts, labels and presets', () => {
    expect(startOfMonth('2026-12-22')).toBe('2026-12-01')
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30)
    expect(formatDay('2026-12-22')).toBe('Tue, 22 Dec')
    expect(PRESETS.find((p) => p.key === 'last30')!.range('2026-12-30')).toEqual(['2026-12-01', '2026-12-30'])
  })
})
