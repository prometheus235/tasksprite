import { db } from './db'
import type {
  NotificationEventType,
  NotificationOccurrence,
  NotificationRule,
} from '../types/models'

export const MAX_DELIVERY_ATTEMPTS = 3

const defaultRuleDefinitions: Array<Pick<NotificationRule, 'eventType' | 'enabled' | 'titleTemplate' | 'messageTemplate'> & Partial<Pick<NotificationRule, 'dueSoonMinutesBefore' | 'overdueAfterMinutes' | 'missedAfterMinutes' | 'dailySummaryLocalTime'>>> = [
  { eventType: 'task_due_soon', enabled: true, titleTemplate: 'Task due soon', messageTemplate: '{{taskTitle}} is due at {{dueAt}}.', dueSoonMinutesBefore: 15 },
  { eventType: 'task_overdue', enabled: true, titleTemplate: 'Task overdue', messageTemplate: '{{taskTitle}} is overdue.', overdueAfterMinutes: 0 },
  { eventType: 'task_completed', enabled: false, titleTemplate: 'Task completed', messageTemplate: '{{taskTitle}} was completed.' },
  { eventType: 'task_missed', enabled: false, titleTemplate: 'Task missed', messageTemplate: '{{taskTitle}} is significantly overdue.', missedAfterMinutes: 1440 },
  { eventType: 'daily_summary', enabled: false, titleTemplate: 'Your daily summary', messageTemplate: 'You have {{pendingCount}} pending tasks today.', dailySummaryLocalTime: '09:00' },
  { eventType: 'task_rescheduled', enabled: false, titleTemplate: 'Task rescheduled', messageTemplate: '{{taskTitle}} has a new due time of {{dueAt}}.' },
]

export function validateNotificationRule(rule: NotificationRule) {
  if (!rule || typeof rule !== 'object') throw new Error('Notification rule record is invalid.')
  if (typeof rule.id !== 'string' || !rule.id.trim()) throw new Error('Notification rule ID is required.')
  if (typeof rule.eventType !== 'string' ||
      !['task_due_soon', 'task_overdue', 'task_completed', 'task_missed', 'daily_summary', 'task_rescheduled'].includes(rule.eventType)) {
    throw new Error('Notification rule event type is invalid.')
  }
  if (typeof rule.enabled !== 'boolean') throw new Error('Notification rule enabled value must be boolean.')
  if (typeof rule.titleTemplate !== 'string' || !rule.titleTemplate.trim() || rule.titleTemplate.length > 120) {
    throw new Error('Notification title must be between 1 and 120 characters.')
  }
  if (typeof rule.messageTemplate !== 'string' || !rule.messageTemplate.trim() || rule.messageTemplate.length > 500) {
    throw new Error('Notification message must be between 1 and 500 characters.')
  }
  for (const [label, value] of [
    ['Due-soon lead time', rule.dueSoonMinutesBefore],
    ['Overdue threshold', rule.overdueAfterMinutes],
    ['Missed threshold', rule.missedAfterMinutes],
    ['Repeat interval', rule.repeatIntervalMinutes],
    ['Snooze interval', rule.snoozeMinutes],
  ] as const) {
    if (value !== undefined && (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || (label !== 'Overdue threshold' && value === 0))) {
      throw new Error(`${label} must be a positive whole number of minutes.`)
    }
  }
  const isLocalTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
  if (rule.dailySummaryLocalTime !== undefined && !isLocalTime(rule.dailySummaryLocalTime)) {
    throw new Error('Daily summary time must use HH:mm local time.')
  }
  if (rule.maxRepeatCount !== undefined && (typeof rule.maxRepeatCount !== 'number' || !Number.isInteger(rule.maxRepeatCount) || rule.maxRepeatCount < 1 || rule.maxRepeatCount > 100)) {
    throw new Error('Maximum repeat count must be between 1 and 100.')
  }
  if (rule.quietHours !== undefined) {
    if (!rule.quietHours || typeof rule.quietHours !== 'object' ||
      typeof rule.quietHours.startLocalTime !== 'string' || typeof rule.quietHours.endLocalTime !== 'string' ||
      !isLocalTime(rule.quietHours.startLocalTime) || !isLocalTime(rule.quietHours.endLocalTime)) {
      throw new Error('Quiet hours must use HH:mm local times.')
    }
  }
  if (rule.stickerId !== undefined && typeof rule.stickerId !== 'string') throw new Error('Sticker reference must be a string ID.')
  if (rule.sound !== undefined && !['default', 'chime', 'bell', 'pop', 'none'].includes(rule.sound)) {
    throw new Error('Notification sound is invalid.')
  }
  if (Number.isNaN(Date.parse(rule.createdAt)) || Number.isNaN(Date.parse(rule.updatedAt))) {
    throw new Error('Notification rule timestamps are invalid.')
  }
}

function assertOccurrence(occurrence: NotificationOccurrence) {
  if (!occurrence.id || !occurrence.occurrenceKey || !occurrence.ruleId) throw new Error('Notification occurrence identifiers are required.')
  if (!['pending', 'processing', 'delivered', 'failed', 'cancelled', 'expired'].includes(occurrence.state)) {
    throw new Error('Notification occurrence state is invalid.')
  }
  if (!Number.isInteger(occurrence.attemptCount) || occurrence.attemptCount < 0) throw new Error('Notification attempt count is invalid.')
  if (Number.isNaN(Date.parse(occurrence.scheduledAt)) || Number.isNaN(Date.parse(occurrence.createdAt)) || Number.isNaN(Date.parse(occurrence.updatedAt))) {
    throw new Error('Notification occurrence timestamps are invalid.')
  }
}

export const notificationRepository = {
  getRules: () => db.notificationRules.toArray(),
  getEnabledRules: async () => (await db.notificationRules.toArray()).filter((rule) => rule.enabled),
  getRulesForEvent: (eventType: NotificationEventType) => db.notificationRules.where('eventType').equals(eventType).toArray(),
  putRule: async (rule: NotificationRule) => {
    validateNotificationRule(rule)
    return db.transaction('rw', db.notificationRules, db.notificationHistory, async () => {
      await cancelUnsentForRuleInTransaction(rule.id, rule.updatedAt)
      return db.notificationRules.put(rule)
    })
  },
  /** Saves sticker, sound and snooze changes without re-sending reminders that already went out. */
  putRuleAppearance: async (rule: NotificationRule) => {
    validateNotificationRule(rule)
    return db.transaction('rw', db.notificationRules, db.notificationHistory, async () => {
      await db.notificationHistory.where('ruleId').equals(rule.id).modify((item) => {
        if (item.state === 'pending' || item.state === 'failed') item.stickerId = rule.stickerId
      })
      return db.notificationRules.put(rule)
    })
  },
  deleteRule: async (id: string) => db.transaction('rw', db.notificationRules, db.notificationHistory, async () => {
    await cancelUnsentForRuleInTransaction(id, new Date().toISOString())
    return db.notificationRules.delete(id)
  }),
  ensureDefaultRules: async (): Promise<NotificationRule[]> => {
    const now = new Date().toISOString()
    await db.transaction('rw', db.notificationRules, async () => {
      for (const definition of defaultRuleDefinitions) {
        const eventRules = await db.notificationRules.where('eventType').equals(definition.eventType).count()
        if (eventRules) continue
        const rule: NotificationRule = {
          ...definition,
          id: `default:${definition.eventType}`,
          createdAt: now,
          updatedAt: now,
        }
        validateNotificationRule(rule)
        await db.notificationRules.add(rule)
      }
    })
    return db.notificationRules.toArray()
  },
  getOccurrences: (limit = 250) => db.notificationHistory.orderBy('createdAt').reverse().limit(limit).toArray(),
  getOccurrenceById: (id: string) => db.notificationHistory.get(id),
  getOccurrenceByKey: (occurrenceKey: string) => db.notificationHistory.where('occurrenceKey').equals(occurrenceKey).first(),
  enqueueIfAbsent: async (occurrences: NotificationOccurrence[]) => {
    let inserted = 0
    await db.transaction('rw', db.notificationHistory, async () => {
      for (const occurrence of occurrences) {
        assertOccurrence(occurrence)
        const existing = await db.notificationHistory.where('occurrenceKey').equals(occurrence.occurrenceKey).first()
        if (existing) {
          if (existing.state === 'cancelled' && !existing.dismissedAt) {
            await db.notificationHistory.put({
              ...existing,
              ...occurrence,
              id: existing.id,
              state: 'pending',
              attemptCount: 0,
              processingStartedAt: undefined,
              deliveredAt: undefined,
              failedAt: undefined,
              cancelledAt: undefined,
              expiredAt: undefined,
              snoozedUntil: undefined,
              nextAttemptAt: undefined,
              lastError: undefined,
              updatedAt: occurrence.updatedAt,
            })
            inserted++
          }
          continue
        }
        await db.notificationHistory.add(occurrence)
        inserted++
      }
    })
    return inserted
  },
  getReadyOccurrences: (now: string, limit = 50) =>
    db.notificationHistory
      .filter((occurrence) =>
        (occurrence.state === 'pending' || occurrence.state === 'failed') &&
        occurrence.scheduledAt <= now &&
        (!occurrence.nextAttemptAt || occurrence.nextAttemptAt <= now)
      )
      .limit(limit)
      .toArray(),
  claimOccurrence: async (id: string, now: string) => {
    let claimed: NotificationOccurrence | undefined
    await db.transaction('rw', db.notificationHistory, async () => {
      const occurrence = await db.notificationHistory.get(id)
      if (!occurrence ||
        !['pending', 'failed'].includes(occurrence.state) ||
        occurrence.scheduledAt > now ||
        (occurrence.nextAttemptAt !== undefined && occurrence.nextAttemptAt > now) ||
        occurrence.attemptCount >= MAX_DELIVERY_ATTEMPTS
      ) return
      claimed = {
        ...occurrence,
        state: 'processing',
        attemptCount: occurrence.attemptCount + 1,
        processingStartedAt: now,
        nextAttemptAt: undefined,
        lastError: undefined,
        updatedAt: now,
      }
      await db.notificationHistory.put(claimed)
    })
    return claimed
  },
  markDelivered: async (id: string, now: string) => transitionOccurrence(id, now, {
    state: 'delivered',
    deliveredAt: now,
    processingStartedAt: undefined,
    nextAttemptAt: undefined,
    lastError: undefined,
  }, ['processing']),
  markFailed: async (id: string, now: string, error: string) => {
    const current = await db.notificationHistory.get(id)
    const backoffMs = current && current.attemptCount < MAX_DELIVERY_ATTEMPTS
      ? Math.min(5 * 60_000, 30_000 * (2 ** Math.max(0, current.attemptCount - 1)))
      : undefined
    return transitionOccurrence(id, now, {
      state: 'failed',
      failedAt: now,
      processingStartedAt: undefined,
      nextAttemptAt: backoffMs ? new Date(Date.parse(now) + backoffMs).toISOString() : undefined,
      lastError: error.slice(0, 1000),
    }, ['processing'])
  },
  cancelProcessingOccurrence: async (id: string, now = new Date().toISOString()) =>
    transitionOccurrence(id, now, {
      state: 'cancelled',
      cancelledAt: now,
      processingStartedAt: undefined,
      nextAttemptAt: undefined,
    }, ['processing']),
  cancelUnsentForTask: async (taskId: string, now = new Date().toISOString()) => {
    return db.transaction('rw', db.notificationHistory, () => cancelUnsentForTaskInTransaction(taskId, now))
  },
  cancelObsoleteForTask: async (taskId: string, currentDueAt: string | undefined, now = new Date().toISOString()) => {
    return db.transaction('rw', db.notificationHistory, () => cancelObsoleteForTaskInTransaction(taskId, currentDueAt, now))
  },
  recoverStaleProcessing: async (now = new Date().toISOString(), leaseMs = 2 * 60_000) => {
    const staleBefore = new Date(Date.parse(now) - leaseMs).toISOString()
    let recovered = 0
    await db.transaction('rw', db.notificationHistory, async () => {
      const stale = (await db.notificationHistory.where('state').equals('processing').toArray())
        .filter((occurrence) => !occurrence.processingStartedAt ||
          Number.isNaN(Date.parse(occurrence.processingStartedAt)) ||
          Date.parse(occurrence.processingStartedAt) > Date.parse(now) ||
          occurrence.processingStartedAt <= staleBefore)
      for (const occurrence of stale) {
        const retryable = occurrence.attemptCount < MAX_DELIVERY_ATTEMPTS
        await db.notificationHistory.put({
          ...occurrence,
          state: retryable ? 'pending' : 'failed',
          processingStartedAt: undefined,
          nextAttemptAt: undefined,
          lastError: 'Recovered stale processing after application interruption.',
          updatedAt: now,
        })
        recovered++
      }
    })
    return recovered
  },
  expirePending: async (now = new Date().toISOString(), maxAgeMs = 7 * 24 * 60 * 60_000) => {
    const cutoff = Date.parse(now) - maxAgeMs
    let expired = 0
    await db.transaction('rw', db.notificationHistory, async () => {
      const pending = await db.notificationHistory.where('state').equals('pending').toArray()
      for (const occurrence of pending) {
        if (Date.parse(occurrence.scheduledAt) >= cutoff) continue
        await db.notificationHistory.put({ ...occurrence, state: 'expired', expiredAt: now, updatedAt: now })
        expired++
      }
    })
    return expired
  },
  snooze: async (id: string, until: string, now = new Date().toISOString()) => {
    if (Number.isNaN(Date.parse(until)) || Date.parse(until) <= Date.parse(now)) {
      throw new Error('Snooze time must be a valid future date and time.')
    }
    await db.transaction('rw', db.notificationHistory, async () => {
      const occurrence = await db.notificationHistory.get(id)
      if (!occurrence) throw new Error(`Notification occurrence "${id}" no longer exists.`)
      if (!['pending', 'failed', 'delivered'].includes(occurrence.state)) {
        throw new Error(`A ${occurrence.state} notification cannot be snoozed.`)
      }
      await db.notificationHistory.put({
        ...occurrence,
        state: 'pending',
        scheduledAt: until,
        snoozedUntil: until,
        attemptCount: 0,
        processingStartedAt: undefined,
        deliveredAt: undefined,
        failedAt: undefined,
        nextAttemptAt: undefined,
        lastError: undefined,
        updatedAt: now,
      })
    })
  },
  dismiss: async (id: string, now = new Date().toISOString()) => {
    await db.transaction('rw', db.notificationHistory, async () => {
      const occurrence = await db.notificationHistory.get(id)
      if (!occurrence) throw new Error(`Notification occurrence "${id}" no longer exists.`)
      if (!['pending', 'failed', 'delivered'].includes(occurrence.state)) {
        throw new Error(`A ${occurrence.state} notification cannot be dismissed.`)
      }
      await db.notificationHistory.put({
        ...occurrence,
        state: 'cancelled',
        dismissedAt: now,
        cancelledAt: now,
        updatedAt: now,
      })
    })
  },
}

export async function cancelUnsentForTaskInTransaction(taskId: string, now: string): Promise<number> {
  const occurrences = await db.notificationHistory.where('taskId').equals(taskId).toArray()
  let updated = 0
  for (const occurrence of occurrences) {
    if (!['pending', 'failed', 'processing'].includes(occurrence.state)) continue
    await db.notificationHistory.put({
      ...occurrence,
      state: 'cancelled',
      cancelledAt: now,
      processingStartedAt: undefined,
      updatedAt: now,
      nextAttemptAt: undefined,
    })
    updated++
  }
  return updated
}

async function cancelUnsentForRuleInTransaction(ruleId: string, now: string): Promise<number> {
  const occurrences = await db.notificationHistory.where('ruleId').equals(ruleId).toArray()
  let updated = 0
  for (const occurrence of occurrences) {
    if (!['pending', 'failed', 'processing'].includes(occurrence.state)) continue
    await db.notificationHistory.put({
      ...occurrence,
      state: 'cancelled',
      cancelledAt: now,
      processingStartedAt: undefined,
      updatedAt: now,
      nextAttemptAt: undefined,
    })
    updated++
  }
  return updated
}

export async function cancelObsoleteForTaskInTransaction(
  taskId: string,
  currentDueAt: string | undefined,
  now: string,
): Promise<number> {
  const occurrences = await db.notificationHistory.where('taskId').equals(taskId).toArray()
  let updated = 0
  for (const occurrence of occurrences) {
    if (!['pending', 'failed', 'processing'].includes(occurrence.state) || occurrence.taskDueAt === currentDueAt) continue
    await db.notificationHistory.put({
      ...occurrence,
      state: 'cancelled',
      cancelledAt: now,
      processingStartedAt: undefined,
      updatedAt: now,
      nextAttemptAt: undefined,
    })
    updated++
  }
  return updated
}

async function transitionOccurrence(
  id: string,
  now: string,
  patch: Partial<NotificationOccurrence>,
  allowedStates?: NotificationOccurrence['state'][],
): Promise<void> {
  await db.transaction('rw', db.notificationHistory, async () => {
    const occurrence = await db.notificationHistory.get(id)
    if (!occurrence) throw new Error(`Notification occurrence "${id}" no longer exists.`)
    if (allowedStates && !allowedStates.includes(occurrence.state)) return
    await db.notificationHistory.put({ ...occurrence, ...patch, updatedAt: now })
  })
}
