import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { TaskSpriteDatabase } from './db'
import type { Category, Task } from '../types/models'

describe('database schema migration', () => {
  it('upgrades an existing v1 database without changing Phase 1 records', async () => {
    const databaseName = 'TaskSprite-v1-migration-test'
    await Dexie.delete(databaseName)

    const legacy = new Dexie(databaseName)
    legacy.version(1).stores({
      tasks: 'id, title, categoryId, priority, status, dueAt, createdAt, updatedAt',
      categories: 'id, name, createdAt, updatedAt',
      settings: 'id',
    })
    const now = '2026-12-22T10:00:00.000Z'
    const task: Task = {
      id: 'existing-task',
      title: 'Preserve me',
      priority: 'high',
      status: 'pending',
      dueAt: '2026-12-23T12:00:00.000Z',
      createdAt: now,
      updatedAt: now,
    }
    const category: Category = { id: 'work', name: 'Work', createdAt: now, updatedAt: now }
    await legacy.table('tasks').add(task)
    await legacy.table('categories').add(category)
    await legacy.table('settings').add({ id: 'app', theme: 'dark', timeFormat: '12h', updatedAt: now })
    legacy.close()

    const migrated = new TaskSpriteDatabase(databaseName)
    await migrated.open()
    expect(await migrated.tasks.get(task.id)).toEqual(task)
    expect(await migrated.categories.get(category.id)).toEqual(category)
    expect(await migrated.settings.get('app')).toMatchObject({ theme: 'dark', timeFormat: '12h' })
    expect(migrated.tables.map((table) => table.name)).toEqual(expect.arrayContaining([
      'tasks', 'categories', 'settings', 'notificationRules', 'notificationHistory', 'stickers',
    ]))
    await migrated.close()
    await Dexie.delete(databaseName)
  })
})
