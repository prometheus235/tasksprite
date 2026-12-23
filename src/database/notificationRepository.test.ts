import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { notificationRepository } from './notificationRepository'
import type { NotificationOccurrence, NotificationRule } from '../types/models'

beforeEach(async () => {
  await db.transaction('rw', db.notificationRules, db.notificationHistory, async () => {
    await db.notificationRules.clear()
    await db.notificationHistory.clear()
  })
})

function rule(overrides: Partial<NotificationRule> = {}): NotificationRule {
  const now = '2026-12-22T10:00:00.000Z'
  return {
    id: 'rule-overdue',
    eventType: 'task_overdue',
    enabled: true,
    titleTemplate: 'Overdue',
    messageTemplate: '{{taskTitle}}',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function occurrence(overrides: Partial<NotificationOccurrence> = {}): NotificationOccurrence {
  const now = '2026-12-22T10:00:00.000Z'
  return {
    id: 'occurrence-1',
    occurrenceKey: 'task:task-1:overdue:rule-overdue:slot:0',
    ruleId: 'rule-overdue',
    eventType: 'task_overdue',
    taskId: 'task-1',
    taskDueAt: '2026-12-22T09:00:00.000Z',
    title: 'Overdue',
    message: 'Task title',
    scheduledAt: now,
    state: 'pending',
    attemptCount: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('notification repositories', () => {
  it('creates one default rule per event and allows multiple rules for an event', async () => {
    const defaults = await notificationRepository.ensureDefaultRules()
    expect(defaults).toHaveLength(6)
    await notificationRepository.putRule(rule({ id: 'second-overdue-rule', repeatIntervalMinutes: 60, maxRepeatCount: 4 }))
    expect((await notificationRepository.getRulesForEvent('task_overdue')).map((item) => item.id)).toContain('second-overdue-rule')
  })

  it('uses the unique occurrence key to prevent duplicate records', async () => {
    const original = occurrence()
    await expect(notificationRepository.enqueueIfAbsent([original])).resolves.toBe(1)
    await expect(notificationRepository.enqueueIfAbsent([{ ...original, id: 'other-id' }])).resolves.toBe(0)
    expect(await db.notificationHistory.count()).toBe(1)
  })

  it('claims a ready occurrence and recovers stale Processing after a crash', async () => {
    await notificationRepository.enqueueIfAbsent([occurrence()])
    const claimed = await notificationRepository.claimOccurrence('occurrence-1', '2026-12-22T10:01:00.000Z')
    expect(claimed?.state).toBe('processing')
    expect(claimed?.attemptCount).toBe(1)

    await expect(notificationRepository.recoverStaleProcessing('2026-12-22T10:02:30.000Z', 60_000)).resolves.toBe(1)
    expect(await db.notificationHistory.get('occurrence-1')).toMatchObject({
      state: 'pending',
      attemptCount: 1,
      processingStartedAt: undefined,
    })
    await expect(notificationRepository.claimOccurrence('occurrence-1', '2026-12-22T10:03:00.000Z')).resolves.toMatchObject({
      state: 'processing',
      attemptCount: 2,
    })
  })

  it('marks exhausted stale Processing occurrences failed instead of retrying forever', async () => {
    await notificationRepository.enqueueIfAbsent([occurrence({
      state: 'processing',
      attemptCount: 3,
      processingStartedAt: '2026-12-22T10:00:00.000Z',
    })])
    await notificationRepository.recoverStaleProcessing('2026-12-22T10:03:00.000Z', 60_000)
    expect(await db.notificationHistory.get('occurrence-1')).toMatchObject({ state: 'failed', attemptCount: 3 })
  })

  it('recovers Processing records with missing or malformed lease timestamps', async () => {
    await notificationRepository.enqueueIfAbsent([
      occurrence({ id: 'missing-lease', occurrenceKey: 'missing-lease-key', state: 'processing', processingStartedAt: undefined }),
      occurrence({ id: 'invalid-lease', occurrenceKey: 'invalid-lease-key', state: 'processing', processingStartedAt: 'invalid' }),
      occurrence({ id: 'future-lease', occurrenceKey: 'future-lease-key', state: 'processing', processingStartedAt: '2026-12-22T10:30:00.000Z' }),
    ])
    await expect(notificationRepository.recoverStaleProcessing('2026-12-22T10:03:00.000Z')).resolves.toBe(3)
    expect(await db.notificationHistory.get('missing-lease')).toMatchObject({ state: 'pending', processingStartedAt: undefined })
    expect(await db.notificationHistory.get('invalid-lease')).toMatchObject({ state: 'pending', processingStartedAt: undefined })
    expect(await db.notificationHistory.get('future-lease')).toMatchObject({ state: 'pending', processingStartedAt: undefined })
  })

  it('snoozes a delivered notification safely and dismisses it without reopening it', async () => {
    await notificationRepository.enqueueIfAbsent([occurrence({ state: 'delivered', deliveredAt: '2026-12-22T10:00:00.000Z' })])
    await notificationRepository.snooze('occurrence-1', '2026-12-22T10:15:00.000Z', '2026-12-22T10:00:00.000Z')
    expect(await db.notificationHistory.get('occurrence-1')).toMatchObject({
      state: 'pending',
      scheduledAt: '2026-12-22T10:15:00.000Z',
      attemptCount: 0,
      deliveredAt: undefined,
    })
    await notificationRepository.dismiss('occurrence-1', '2026-12-22T10:01:00.000Z')
    expect(await db.notificationHistory.get('occurrence-1')).toMatchObject({ state: 'cancelled', dismissedAt: '2026-12-22T10:01:00.000Z' })
  })

  it('cancels a rule’s queued notifications when the rule is changed', async () => {
    await notificationRepository.enqueueIfAbsent([occurrence()])
    await notificationRepository.putRule(rule({ updatedAt: '2026-12-22T10:01:00.000Z' }))
    expect(await db.notificationHistory.get('occurrence-1')).toMatchObject({ state: 'cancelled' })
  })

  it('does not mark an in-flight notification delivered after its task is cancelled', async () => {
    await notificationRepository.enqueueIfAbsent([occurrence({
      state: 'processing',
      processingStartedAt: '2026-12-22T10:00:00.000Z',
    })])
    await notificationRepository.cancelUnsentForTask('task-1', '2026-12-22T10:01:00.000Z')
    await notificationRepository.markDelivered('occurrence-1', '2026-12-22T10:02:00.000Z')
    expect(await db.notificationHistory.get('occurrence-1')).toMatchObject({
      state: 'cancelled',
      processingStartedAt: undefined,
    })
  })

  it('re-queues a cancelled occurrence when the task is restored, but not after dismissal', async () => {
    await notificationRepository.enqueueIfAbsent([occurrence()])
    await notificationRepository.cancelUnsentForTask('task-1', '2026-12-22T10:01:00.000Z')
    const restored = { ...occurrence(), id: 'new-id', updatedAt: '2026-12-22T10:02:00.000Z' }
    await notificationRepository.enqueueIfAbsent([restored])
    expect(await db.notificationHistory.get('occurrence-1')).toMatchObject({ state: 'pending', attemptCount: 0 })

    await notificationRepository.dismiss('occurrence-1', '2026-12-22T10:03:00.000Z')
    await notificationRepository.enqueueIfAbsent([{ ...restored, updatedAt: '2026-12-22T10:04:00.000Z' }])
    expect(await db.notificationHistory.get('occurrence-1')).toMatchObject({ state: 'cancelled', dismissedAt: '2026-12-22T10:03:00.000Z' })
  })
})
