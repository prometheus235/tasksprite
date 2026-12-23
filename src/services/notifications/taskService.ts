import { db } from '../../database/db'
import { notificationRepository } from '../../database/notificationRepository'
import { categoryRepository, taskRepository } from '../../database/repositories'
import type { Task } from '../../types/models'
import { buildRescheduledOccurrences } from './evaluator'

export const taskService = {
  async save(task: Task): Promise<void> {
    await db.transaction('rw', db.tasks, db.categories, db.notificationRules, db.notificationHistory, async () => {
      const previous = await taskRepository.getById(task.id)
      await taskRepository.put(task)
      if (!previous || previous.dueAt === task.dueAt) return

      const rules = await db.notificationRules.where('eventType').equals('task_rescheduled').toArray()
      const categories = await categoryRepository.getAll()
      const categoryNames = new Map(categories.map((category) => [category.id, category.name]))
      const occurrences = buildRescheduledOccurrences(previous, task, rules, new Date(), categoryNames)
      await notificationRepository.enqueueIfAbsent(occurrences)
    })
  },

  async delete(taskId: string): Promise<void> {
    await taskRepository.delete(taskId)
  },
}
