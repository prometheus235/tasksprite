import { describe, expect, it, vi } from 'vitest'
import type { NotificationRule, Task } from '../../types/models'
import { buildRescheduledOccurrences, evaluateNotificationOccurrences } from './evaluator'

const now = new Date(2026, 11, 22, 12, 0)

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Review proposal',
    priority: 'medium',
    status: 'pending',
    dueAt: new Date(2026, 11, 22, 11, 0).toISOString(),
    createdAt: '2026-12-21T12:00:00.000Z',
    updatedAt: '2026-12-21T12:00:00.000Z',
    ...overrides,
  }
}

function rule(overrides: Partial<NotificationRule> = {}): NotificationRule {
  return {
    id: 'rule-1',
    eventType: 'task_overdue',
    enabled: true,
    titleTemplate: '{{taskTitle}}',
    messageTemplate: 'Due at {{dueAt}}',
    createdAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-20T12:00:00.000Z',
    ...overrides,
  }
}

describe('notification evaluator', () => {
  it('evaluates due-soon notifications only before the due time', () => {
    const dueSoon = rule({ eventType: 'task_due_soon', dueSoonMinutesBefore: 15 })
    const upcoming =     task({ dueAt: new Date(2026, 11, 22, 12, 10).toISOString() })
    expect(evaluateNotificationOccurrences([upcoming], [dueSoon], now)).toHaveLength(1)
    expect(evaluateNotificationOccurrences([task()], [dueSoon], now)).toHaveLength(0)
  })

  it('creates stable, rule-specific overdue occurrences and caps repeats', () => {
    const first = rule({ repeatIntervalMinutes: 30, maxRepeatCount: 3 })
    const second = rule({ id: 'rule-2', repeatIntervalMinutes: 60, maxRepeatCount: 2 })
    const occurrences = evaluateNotificationOccurrences([task()], [first, second], now)
    expect(occurrences).toHaveLength(2)
    expect(occurrences[0].occurrenceKey).toContain('rule-1')
    expect(occurrences[1].occurrenceKey).toContain('rule-2')
    expect(evaluateNotificationOccurrences(
      [task()],
      [first],
      new Date(2026, 11, 22, 14, 0),
    )).toHaveLength(0)
  })

  it('does not notify for completed or undated tasks in due/overdue rules', () => {
    const overdue = rule()
    expect(evaluateNotificationOccurrences([
      task({ status: 'completed', completedAt: now.toISOString() }),
      task({ id: 'undated', dueAt: undefined }),
    ], [overdue], now)).toHaveLength(0)
  })

  it('evaluates completion notifications and avoids old completion catch-up', () => {
    const completedRule = rule({ eventType: 'task_completed' })
    expect(evaluateNotificationOccurrences([
      task({ status: 'completed', completedAt: now.toISOString() }),
    ], [completedRule], now)).toHaveLength(1)
    expect(evaluateNotificationOccurrences([
      task({ status: 'completed', completedAt: new Date(2026, 11, 20, 0, 0).toISOString() }),
    ], [completedRule], now)).toHaveLength(0)
  })

  it('schedules one daily summary per local calendar day after its configured time', () => {
    const daily = rule({ eventType: 'daily_summary', dailySummaryLocalTime: '11:00' })
    const occurrences = evaluateNotificationOccurrences([], [daily], now)
    expect(occurrences).toHaveLength(1)
    expect(occurrences[0].occurrenceKey).toContain('2026-12-22')
    expect(evaluateNotificationOccurrences([], [daily], new Date(2026, 11, 22, 10, 0))).toHaveLength(0)
  })

  it('does not create a second daily summary during the repeated DST fall-back hour', () => {
    vi.stubEnv('TZ', 'America/New_York')
    try {
      const daily = rule({ eventType: 'daily_summary', dailySummaryLocalTime: '01:30' })
      const firstPass = evaluateNotificationOccurrences([], [daily], new Date('2026-11-01T05:40:00.000Z'))[0]
      const secondPass = evaluateNotificationOccurrences([], [daily], new Date('2026-11-01T06:40:00.000Z'))[0]
      expect(firstPass).toBeDefined()
      expect(secondPass).toBeDefined()
      expect(secondPass.occurrenceKey).toBe(firstPass.occurrenceKey)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('defers due notifications that fall in quiet hours', () => {
    const quiet = rule({
      quietHours: { startLocalTime: '11:00', endLocalTime: '13:00' },
    })
    const occurrence = evaluateNotificationOccurrences([task()], [quiet], now)[0]
    expect(new Date(occurrence.scheduledAt).getHours()).toBe(13)
  })

  it('builds a task-rescheduled event only when its due time changes', () => {
    const rescheduledRule = rule({ eventType: 'task_rescheduled' })
    const previous = task()
    const updated = task({ dueAt: '2026-12-23T12:00:00.000Z' })
    expect(buildRescheduledOccurrences(previous, updated, [rescheduledRule], now)).toHaveLength(1)
    expect(buildRescheduledOccurrences(previous, previous, [rescheduledRule], now)).toHaveLength(0)
  })
})
