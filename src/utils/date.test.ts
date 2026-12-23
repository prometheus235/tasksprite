import { describe, expect, it } from 'vitest'
import { calculateDailyCompletion, fromLocalInputValue, isTaskOverdue, toLocalInputValue } from './date'

describe('task overdue calculations', () => {
  it('does not mark tasks without due dates overdue', () => {
    expect(isTaskOverdue({ status: 'pending' }, new Date('2026-12-22T12:00:00Z'))).toBe(false)
  })

  it('marks incomplete tasks overdue after the due time', () => {
    expect(isTaskOverdue({ status: 'pending', dueAt: '2026-12-22T10:00:00Z' }, new Date('2026-12-22T11:00:00Z'))).toBe(true)
  })

  it('does not mark completed tasks overdue', () => {
    expect(isTaskOverdue({ status: 'completed', dueAt: '2026-12-22T10:00:00Z' }, new Date('2026-12-22T11:00:00Z'))).toBe(false)
  })
})

describe('local date conversion', () => {
  it('round-trips a valid local datetime through ISO storage', () => {
    const iso = fromLocalInputValue('2026-12-22T15:30')
    expect(iso).toBeTruthy()
    expect(toLocalInputValue(iso)).toBe('2026-12-22T15:30')
  })

  describe('daily completion calculation', () => {
    it('excludes completed tasks without deadlines', () => {
      const result = calculateDailyCompletion([
        { status: 'completed', dueAt: '2026-12-22T10:00:00.000Z' },
        { status: 'completed' },
        { status: 'pending', dueAt: '2026-12-22T15:00:00.000Z' },
      ], new Date('2026-12-22T12:00:00.000Z'))
      expect(result).toEqual({ total: 2, completed: 1, percentage: 50 })
    })
  })

  it('returns no value for an empty local datetime', () => {
    expect(fromLocalInputValue('')).toBeUndefined()
  })
})
