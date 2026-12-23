import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { categoryRepository, importPortableDataAtomically, importSpreadsheetTasks, taskRepository, validatePortableData } from './repositories'
import type { Category, Task } from '../types/models'

function validData() {
  const now = '2026-12-22T10:00:00.000Z'
  return {
    version: 1,
    exportedAt: now,
    tasks: [{
      id: 'task-1',
      title: 'Prepare follow-up',
      priority: 'high',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      dueAt: '2026-12-22T15:00:00.000Z',
      categoryId: 'work',
    }],
    categories: [{ id: 'work', name: 'Work', createdAt: now, updatedAt: now }],
    settings: { theme: 'system', timeFormat: '24h', updatedAt: now },
  }
}

describe('portable data validation', () => {
  it('accepts a complete valid export', () => {
    expect(validatePortableData(validData()).tasks).toHaveLength(1)
  })

  it('rejects an unsupported format', () => {
    expect(() => validatePortableData({ ...validData(), version: 99 })).toThrow('Unsupported export format')
  })

  it('rejects unknown category references', () => {
    const data = validData()
    data.tasks[0].categoryId = 'missing'
    expect(() => validatePortableData(data)).toThrow('unknown category')
  })

  it('rejects invalid task status', () => {
    const data = validData()
    expect(() => validatePortableData({ ...data, tasks: [{ ...data.tasks[0], status: 'overdue' }] })).toThrow('invalid status')
  })

  it('rejects null, array, and malformed task records before dereferencing fields', () => {
    const data = validData()
    expect(() => validatePortableData({ ...data, tasks: [null] })).toThrow('task record is invalid')
    expect(() => validatePortableData({ ...data, tasks: [[]] })).toThrow('task record is invalid')
    expect(() => validatePortableData({ ...data, tasks: [{ title: 'Missing required fields' }] })).toThrow('unique ID and a title')
  })
})

beforeEach(async () => {
  await db.transaction('rw', db.tasks, db.categories, db.settings, db.notificationRules, db.notificationHistory, async () => {
    await db.tasks.clear()
    await db.categories.clear()
    await db.settings.clear()
    await db.notificationRules.clear()
    await db.notificationHistory.clear()
  })
})

function task(overrides: Partial<Task> = {}): Task {
  const now = '2026-12-22T10:00:00.000Z'
  return {
    id: 'task-1',
    title: 'Test task',
    priority: 'medium',
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('repository data operations', () => {
  it('creates, retrieves, edits, and deletes tasks', async () => {
    await taskRepository.create(task())
    expect(await taskRepository.getById('task-1')).toMatchObject({ title: 'Test task' })
    await taskRepository.put(task({ title: 'Edited task' }))
    expect(await taskRepository.getById('task-1')).toMatchObject({ title: 'Edited task' })
    await taskRepository.delete('task-1')
    expect(await taskRepository.getById('task-1')).toBeUndefined()
  })

  it('supports task completion and reopening', async () => {
    await taskRepository.create(task())
    await taskRepository.put(task({ status: 'completed', completedAt: '2026-12-22T11:00:00.000Z' }))
    expect((await taskRepository.getById('task-1'))?.status).toBe('completed')
    await taskRepository.put(task({ status: 'pending', completedAt: undefined }))
    expect((await taskRepository.getById('task-1'))?.completedAt).toBeUndefined()
  })

  it('rejects invalid task records', async () => {
    await expect(taskRepository.create(task({ title: '' }))).rejects.toThrow('title')
  })

  it('creates categories and prevents case-insensitive duplicates', async () => {
    const now = '2026-12-22T10:00:00.000Z'
    await categoryRepository.create({ id: 'work', name: 'Work', createdAt: now, updatedAt: now })
    await expect(categoryRepository.create({ id: 'work-2', name: ' work ', createdAt: now, updatedAt: now })).rejects.toThrow('already exists')
  })

  it('reassigns tasks when deleting a category', async () => {
    const now = '2026-12-22T10:00:00.000Z'
    await categoryRepository.bulkPut([
      { id: 'work', name: 'Work', createdAt: now, updatedAt: now },
      { id: 'general', name: 'General', createdAt: now, updatedAt: now },
    ])
    await taskRepository.create(task({ categoryId: 'work' }))
    await categoryRepository.deleteWithReassignment('work')
    expect((await taskRepository.getById('task-1'))?.categoryId).toBe('general')
  })

  it('imports JSON atomically with tasks, categories, and settings', async () => {
    const data = validatePortableData(validData())
    await importPortableDataAtomically(data)
    expect(await taskRepository.getAll()).toHaveLength(1)
    expect(await categoryRepository.getAll()).toHaveLength(2)
  })

  it('validates notification rules in JSON backups and restores them atomically', async () => {
    const now = '2026-12-22T10:00:00.000Z'
    expect(() => validatePortableData({ ...validData(), notificationRules: [null] })).toThrow('rule record is invalid')
    const oldRule = {
      id: 'old-rule',
      eventType: 'task_overdue' as const,
      enabled: true,
      titleTemplate: 'Old',
      messageTemplate: 'Old',
      createdAt: now,
      updatedAt: now,
    }
    await db.notificationRules.put(oldRule)
    await db.notificationHistory.put({
      id: 'old-occurrence',
      occurrenceKey: 'old-occurrence-key',
      ruleId: oldRule.id,
      eventType: oldRule.eventType,
      title: 'Old',
      message: 'Old',
      scheduledAt: now,
      state: 'pending',
      attemptCount: 0,
      createdAt: now,
      updatedAt: now,
    })
    const newRule = { ...oldRule, id: 'new-rule', titleTemplate: 'New' }
    const data = validatePortableData({ ...validData(), notificationRules: [newRule] })

    await importPortableDataAtomically(data)

    expect(await db.notificationRules.toArray()).toMatchObject([{ id: 'new-rule' }])
    expect(await db.notificationHistory.get('old-occurrence')).toMatchObject({ state: 'cancelled' })
  })

  it('adds a General category safely to an otherwise valid JSON import', () => {
    const data = validData()
    data.categories = [{ id: 'work', name: 'Work', createdAt: data.exportedAt, updatedAt: data.exportedAt }]
    data.tasks[0].categoryId = 'work'
    const validated = validatePortableData(data)
    expect(validated.categories.some((category: Category) => category.id === 'general')).toBe(true)
  })

  it('preserves a non-General category occupying the reserved general ID', () => {
    const data = validData()
    data.categories = [{ id: 'general', name: 'Focus', createdAt: data.exportedAt, updatedAt: data.exportedAt }]
    data.tasks[0].categoryId = 'general'
    const validated = validatePortableData(data)
    expect(new Set(validated.categories.map((category) => category.id)).size).toBe(validated.categories.length)
    const focus = validated.categories.find((category) => category.name === 'Focus')
    expect(focus?.id).not.toBe('general')
    expect(validated.tasks[0].categoryId).toBe(focus?.id)
    expect(validated.categories.find((category) => category.name === 'General')?.id).toBe('general')
  })

  it('normalizes a differently identified General category without overwriting a reserved-ID category', () => {
    const data = validData()
    data.categories = [
      { id: 'general', name: 'Focus', createdAt: data.exportedAt, updatedAt: data.exportedAt },
      { id: 'category-general', name: 'General', createdAt: data.exportedAt, updatedAt: data.exportedAt },
    ]
    data.tasks[0].categoryId = 'category-general'
    const validated = validatePortableData(data)
    expect(new Set(validated.categories.map((category) => category.id)).size).toBe(validated.categories.length)
    expect(validated.categories.find((category) => category.name === 'General')?.id).toBe('general')
    expect(validated.categories.find((category) => category.name === 'Focus')?.id).not.toBe('general')
    expect(validated.tasks[0].categoryId).toBe('general')
  })

  it('rejects duplicate category names during JSON validation', () => {
    const data = validData()
    data.categories.push({ id: 'work-2', name: ' work ', createdAt: data.exportedAt, updatedAt: data.exportedAt })
    expect(() => validatePortableData(data)).toThrow('duplicate category name')
  })

  it('skips duplicate spreadsheet records explicitly', async () => {
    const now = '2026-12-22T10:00:00.000Z'
    await categoryRepository.create({ id: 'general', name: 'General', createdAt: now, updatedAt: now })
    await taskRepository.create(task({ categoryId: 'general' }))
    const preview = {
      rowNumber: 2,
      values: { title: 'Test task', description: '', category: 'General', priority: 'medium', dueDate: '', dueTime: '', status: 'pending' },
      errors: [],
      task: task({ categoryId: 'general' }),
    }
    const summary = await importSpreadsheetTasks([preview], 'skip')
    expect(summary.skipped).toBe(1)
    expect(await taskRepository.getAll()).toHaveLength(1)
  })

  it('updates duplicate spreadsheet records explicitly', async () => {
    const now = '2026-12-22T10:00:00.000Z'
    await categoryRepository.create({ id: 'general', name: 'General', createdAt: now, updatedAt: now })
    await taskRepository.create(task({ categoryId: 'general' }))
    const preview = {
      rowNumber: 2,
      values: { title: 'Test task', description: 'Updated', category: 'General', priority: 'high', dueDate: '', dueTime: '', status: 'pending' },
      errors: [],
      task: task({ categoryId: 'general', description: 'Updated', priority: 'high' }),
    }
    await importSpreadsheetTasks([preview], 'update')
    expect((await taskRepository.getById('task-1'))?.description).toBe('Updated')
  })

  it('applies duplicate policy consistently to repeated rows in one spreadsheet import', async () => {
    const now = '2026-12-22T10:00:00.000Z'
    await categoryRepository.create({ id: 'general', name: 'General', createdAt: now, updatedAt: now })
    const first = task({ id: 'import-1', title: 'Repeated task', categoryId: 'general' })
    const second = task({ id: 'import-2', title: 'repeated task', categoryId: 'general', description: 'Updated from later row' })
    const preview = (value: Task, rowNumber: number) => ({
      rowNumber,
      values: { title: value.title, description: value.description ?? '', category: 'General', priority: value.priority, dueDate: '', dueTime: '', status: value.status },
      errors: [],
      task: value,
    })

    const summary = await importSpreadsheetTasks([preview(first, 2), preview(second, 3)], 'skip')
    expect(summary.successful).toBe(1)
    expect(summary.skipped).toBe(1)
    expect(await taskRepository.getAll()).toHaveLength(1)
  })

  it('updates or imports repeated spreadsheet rows according to the selected duplicate policy', async () => {
    const now = '2026-12-22T10:00:00.000Z'
    await categoryRepository.create({ id: 'general', name: 'General', createdAt: now, updatedAt: now })
    const first = task({ id: 'import-1', title: 'Repeated task', categoryId: 'general' })
    const second = task({ id: 'import-2', title: 'Repeated task', categoryId: 'general', description: 'Latest row' })
    const preview = (value: Task, rowNumber: number) => ({
      rowNumber,
      values: { title: value.title, description: value.description ?? '', category: 'General', priority: value.priority, dueDate: '', dueTime: '', status: value.status },
      errors: [],
      task: value,
    })

    await importSpreadsheetTasks([preview(first, 2), preview(second, 3)], 'update')
    expect(await taskRepository.getAll()).toHaveLength(1)
    expect((await taskRepository.getAll())[0].description).toBe('Latest row')

    await db.tasks.clear()
    await importSpreadsheetTasks([preview(first, 2), preview(second, 3)], 'import')
    expect(await taskRepository.getAll()).toHaveLength(2)
  })
})
