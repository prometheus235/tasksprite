import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../database/db'
import { notificationRepository } from '../../database/notificationRepository'
import { categoryRepository, taskRepository } from '../../database/repositories'
import type { Category, NotificationRule, Task } from '../../types/models'
import { taskService } from './taskService'

beforeEach(async () => {
  await db.transaction('rw', db.tasks, db.categories, db.notificationRules, db.notificationHistory, async () => {
    await db.tasks.clear()
    await db.categories.clear()
    await db.notificationRules.clear()
    await db.notificationHistory.clear()
  })
})

describe('task notification lifecycle service', () => {
  it('cancels queued due notifications when tasks are completed, deleted, or rescheduled', async () => {
    const now = new Date().toISOString()
    const dueAt = new Date(Date.now() - 5 * 60_000).toISOString()
    const task: Task = {
      id: 'lifecycle-task',
      title: 'Lifecycle task',
      priority: 'medium',
      status: 'pending',
      dueAt,
      createdAt: now,
      updatedAt: now,
    }
    await taskRepository.create(task)

    const queueOccurrence = async (id: string, taskDueAt: string) => notificationRepository.enqueueIfAbsent([{
      id,
      occurrenceKey: `${id}:key`,
      ruleId: 'lifecycle-rule',
      eventType: 'task_overdue',
      taskId: task.id,
      taskDueAt,
      title: 'Lifecycle task',
      message: 'Overdue',
      scheduledAt: now,
      state: 'pending',
      attemptCount: 0,
      createdAt: now,
      updatedAt: now,
    }])

    await queueOccurrence('complete-occurrence', dueAt)
    const completedAt = new Date().toISOString()
    await taskService.save({ ...task, status: 'completed', completedAt, updatedAt: completedAt })
    expect(await db.notificationHistory.get('complete-occurrence')).toMatchObject({ state: 'cancelled' })

    await taskService.save({ ...task, updatedAt: new Date().toISOString() })
    await queueOccurrence('reschedule-occurrence', dueAt)
    const newDueAt = new Date(Date.now() + 60 * 60_000).toISOString()
    await taskService.save({ ...task, dueAt: newDueAt, updatedAt: new Date().toISOString() })
    expect(await db.notificationHistory.get('reschedule-occurrence')).toMatchObject({ state: 'cancelled' })

    await queueOccurrence('delete-occurrence', newDueAt)
    await taskService.delete(task.id)
    expect(await db.notificationHistory.get('delete-occurrence')).toMatchObject({ state: 'cancelled' })
  })

  it('queues reschedule events transactionally and cancels them when the task is completed', async () => {
    const now = new Date().toISOString()
    const category: Category = { id: 'general', name: 'General', createdAt: now, updatedAt: now }
    const originalDueAt = new Date(Date.now() + 60 * 60_000).toISOString()
    const task: Task = {
      id: 'task-1',
      title: 'Review plan',
      priority: 'medium',
      status: 'pending',
      categoryId: category.id,
      dueAt: originalDueAt,
      createdAt: now,
      updatedAt: now,
    }
    const rule: NotificationRule = {
      id: 'rescheduled-rule',
      eventType: 'task_rescheduled',
      enabled: true,
      titleTemplate: '{{taskTitle}} rescheduled',
      messageTemplate: 'Due at {{dueAt}}',
      createdAt: now,
      updatedAt: now,
    }
    await categoryRepository.create(category)
    await taskRepository.create(task)
    await notificationRepository.putRule(rule)

    const newDueAt = new Date(Date.now() + 2 * 60 * 60_000).toISOString()
    await taskService.save({ ...task, dueAt: newDueAt, updatedAt: new Date().toISOString() })
    expect(await notificationRepository.getOccurrences()).toMatchObject([
      { eventType: 'task_rescheduled', state: 'pending', taskDueAt: newDueAt },
    ])

    const completedAt = new Date().toISOString()
    await taskService.save({
      ...task,
      dueAt: new Date(Date.now() + 3 * 60 * 60_000).toISOString(),
      status: 'completed',
      completedAt,
      updatedAt: completedAt,
    })
    expect(await notificationRepository.getOccurrences()).toMatchObject([
      { state: 'cancelled' },
    ])
  })
})
