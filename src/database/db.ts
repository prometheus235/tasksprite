import Dexie, { type EntityTable } from 'dexie'
import type { AppSettings, Category, NotificationOccurrence, NotificationRule, StickerRecord, Task } from '../types/models'

export class TaskSpriteDatabase extends Dexie {
  tasks!: EntityTable<Task, 'id'>
  categories!: EntityTable<Category, 'id'>
  settings!: EntityTable<AppSettings, 'id'>
  notificationRules!: EntityTable<NotificationRule, 'id'>
  notificationHistory!: EntityTable<NotificationOccurrence, 'id'>

  stickers!: EntityTable<StickerRecord, 'id'>

  constructor(databaseName = 'TaskSprite') {
    super(databaseName)
    this.version(1).stores({
      tasks: 'id, title, categoryId, priority, status, dueAt, createdAt, updatedAt',
      categories: 'id, name, createdAt, updatedAt',
      settings: 'id',
    })
    this.version(2).stores({
      tasks: 'id, title, categoryId, priority, status, dueAt, createdAt, updatedAt',
      categories: 'id, name, createdAt, updatedAt',
      settings: 'id',
      notificationRules: 'id, eventType, updatedAt',
      notificationHistory: 'id, &occurrenceKey, ruleId, eventType, taskId, state, scheduledAt, processingStartedAt, createdAt, updatedAt',
    })
    this.version(3).stores({
      stickers: 'id, name, createdAt',
    })
  }
}

export const db = new TaskSpriteDatabase()
