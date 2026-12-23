import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../../database/db'
import { notificationRepository } from '../../database/notificationRepository'
import { taskRepository } from '../../database/repositories'
import type { NotificationDeliveryAdapter, NotificationRule, Task } from '../../types/models'
import { NotificationScheduler } from './scheduler'

beforeEach(async () => {
  await db.transaction('rw', db.tasks, db.categories, db.notificationRules, db.notificationHistory, async () => {
    await db.tasks.clear()
    await db.categories.clear()
    await db.notificationRules.clear()
    await db.notificationHistory.clear()
  })
})

function overdueTask(): Task {
  const now = new Date()
  const dueAt = new Date(now.getTime() - 5 * 60_000).toISOString()
  return {
    id: 'overdue-task',
    title: 'Overdue task',
    priority: 'medium',
    status: 'pending',
    dueAt,
    createdAt: dueAt,
    updatedAt: dueAt,
  }
}

function overdueRule(): NotificationRule {
  const now = new Date().toISOString()
  return {
    id: 'overdue-rule',
    eventType: 'task_overdue',
    enabled: true,
    titleTemplate: '{{taskTitle}}',
    messageTemplate: 'This task is overdue.',
    createdAt: now,
    updatedAt: now,
  }
}

function grantedAdapter(deliver: NotificationDeliveryAdapter['deliver']): NotificationDeliveryAdapter {
  return {
    getPermission: () => 'granted',
    requestPermission: async () => 'granted',
    deliver,
  }
}

describe('notification scheduler', () => {
  it('delivers an occurrence once across repeated scans', async () => {
    const deliver = vi.fn(async () => undefined)
    await taskRepository.create(overdueTask())
    await notificationRepository.putRule(overdueRule())
    const scheduler = new NotificationScheduler(grantedAdapter(deliver))

    await scheduler.scan()
    await scheduler.scan()

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(await notificationRepository.getOccurrences()).toMatchObject([
      { taskId: 'overdue-task', state: 'delivered', attemptCount: 1 },
    ])
  })

  it('uses the database claim to prevent duplicate delivery across concurrent schedulers', async () => {
    const deliver = vi.fn(async () => undefined)
    await taskRepository.create(overdueTask())
    await notificationRepository.putRule(overdueRule())
    const firstTab = new NotificationScheduler(grantedAdapter(deliver))
    const secondTab = new NotificationScheduler(grantedAdapter(deliver))

    await Promise.all([firstTab.scan(), secondTab.scan()])

    expect(deliver).toHaveBeenCalledTimes(1)
    expect(await notificationRepository.getOccurrences()).toMatchObject([
      { state: 'delivered', attemptCount: 1 },
    ])
  })

  it('records adapter failures for later retry instead of silently consuming them', async () => {
    const deliver = vi.fn(async () => { throw new Error('Browser delivery failed') })
    await taskRepository.create(overdueTask())
    await notificationRepository.putRule(overdueRule())
    const scheduler = new NotificationScheduler(grantedAdapter(deliver))

    await scheduler.scan()

    expect(await notificationRepository.getOccurrences()).toMatchObject([
      { state: 'failed', attemptCount: 1, lastError: 'Browser delivery failed' },
    ])
  })
})
