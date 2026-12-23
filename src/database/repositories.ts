import { stickerFromPortable } from './stickerRepository'
import { db } from './db'
import { cancelObsoleteForTaskInTransaction, cancelUnsentForTaskInTransaction, validateNotificationRule } from './notificationRepository'
import type { AppSettings, Category, PortableData, SpreadsheetRowPreview, Task } from '../types/models'

export const normalizeCategoryName = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase()

function assertValidTask(task: Task) {
  if (!task.id || typeof task.id !== 'string') throw new Error('Task ID is required.')
  if (typeof task.title !== 'string' || !task.title.trim()) throw new Error('Task title is required.')
  if (task.title.length > 120) throw new Error('Task title must be 120 characters or fewer.')
  if (task.description !== undefined && (typeof task.description !== 'string' || task.description.length > 1000)) {
    throw new Error('Task description must be a string of 1000 characters or fewer.')
  }
  if (!['low', 'medium', 'high', 'urgent'].includes(task.priority)) throw new Error(`Task "${task.title}" has an invalid priority.`)
  if (!['pending', 'in_progress', 'completed'].includes(task.status)) throw new Error(`Task "${task.title}" has an invalid status.`)
  if (!isIsoString(task.createdAt) || !isIsoString(task.updatedAt)) throw new Error(`Task "${task.title}" has invalid timestamps.`)
  if (task.dueAt !== undefined && task.dueAt !== null && !isIsoString(task.dueAt)) throw new Error(`Task "${task.title}" has an invalid due date.`)
  if (task.completedAt !== undefined && !isIsoString(task.completedAt)) throw new Error(`Task "${task.title}" has an invalid completion date.`)
  if (task.status !== 'completed' && task.completedAt !== undefined) throw new Error(`Task "${task.title}" cannot have a completion date while incomplete.`)
  if (task.status === 'completed' && task.completedAt === undefined) throw new Error(`Task "${task.title}" requires a completion date.`)
  if (task.categoryId !== undefined && typeof task.categoryId !== 'string') throw new Error(`Task "${task.title}" has an invalid category reference.`)
}

export const taskRepository = {
  getAll: () => db.tasks.toArray(),
  getById: (id: string) => db.tasks.get(id),
  create: async (task: Task) => {
    assertValidTask(task)
    await assertValidCategoryReference(task)
    return db.tasks.add(task)
  },
  put: async (task: Task) => {
    assertValidTask(task)
    return db.transaction('rw', db.tasks, db.categories, db.notificationHistory, async () => {
      await assertValidCategoryReference(task)
      const previous = await db.tasks.get(task.id)
      if (previous && (task.status === 'completed' || previous.status === 'completed')) {
        await cancelUnsentForTaskInTransaction(task.id, task.updatedAt)
      } else if (previous && previous.dueAt !== task.dueAt) {
        await cancelObsoleteForTaskInTransaction(task.id, task.dueAt, task.updatedAt)
      }
      return db.tasks.put(task)
    })
  },
  delete: (id: string) => db.transaction('rw', db.tasks, db.notificationHistory, async () => {
    await cancelUnsentForTaskInTransaction(id, new Date().toISOString())
    return db.tasks.delete(id)
  }),
  bulkPut: async (tasks: Task[]) => {
    for (const task of tasks) {
      assertValidTask(task)
      await assertValidCategoryReference(task)
    }
    return db.tasks.bulkPut(tasks)
  },
  completionSignature: (title: string, categoryId: string | undefined, dueAt: string | undefined) =>
    `${title.trim().toLocaleLowerCase()}|${categoryId ?? ''}|${dueAt ?? ''}`,
}

export const categoryRepository = {
  getAll: () => db.categories.toArray(),
  create: async (category: Category) => {
    assertValidCategory(category)
    const existing = await db.categories.toArray()
    if (existing.some((item) => normalizeCategoryName(item.name) === normalizeCategoryName(category.name))) {
      throw new Error(`A category named "${category.name}" already exists.`)
    }
    return db.categories.add(category)
  },
  put: async (category: Category) => {
    assertValidCategory(category)
    const existing = await db.categories.toArray()
    if (existing.some((item) => item.id !== category.id && normalizeCategoryName(item.name) === normalizeCategoryName(category.name))) {
      throw new Error(`A category named "${category.name}" already exists.`)
    }
    return db.categories.put(category)
  },
  delete: (id: string) => db.categories.delete(id),
  bulkPut: (categories: Category[]) => {
    const names = new Set<string>()
    categories.forEach((category) => {
      assertValidCategory(category)
      const normalized = normalizeCategoryName(category.name)
      if (names.has(normalized)) throw new Error(`Duplicate category name "${category.name}".`)
      names.add(normalized)
    })
    return db.categories.bulkPut(categories)
  },
  deleteWithReassignment: async (categoryId: string) => {
    await db.transaction('rw', db.tasks, db.categories, async () => {
      let general = await db.categories.get('general')
      if (!general) {
        const now = new Date().toISOString()
        general = { id: 'general', name: 'General', createdAt: now, updatedAt: now }
        await db.categories.put(general)
      }
      if (categoryId === 'general') throw new Error('The General category cannot be deleted.')
      await db.tasks.where('categoryId').equals(categoryId).modify({ categoryId: 'general', updatedAt: new Date().toISOString() })
      await db.categories.delete(categoryId)
    })
  },
}

export const settingsRepository = {
  get: () => db.settings.get('app'),
  put: (settings: AppSettings) => db.settings.put(settings),
}

function assertValidCategory(category: Category) {
  if (!category.id || typeof category.id !== 'string') throw new Error('Category ID is required.')
  if (typeof category.name !== 'string' || !category.name.trim()) throw new Error('Category name is required.')
  if (category.name.trim().length > 60) throw new Error('Category name must be 60 characters or fewer.')
  if (!isIsoString(category.createdAt) || !isIsoString(category.updatedAt)) throw new Error(`Category "${category.name}" has invalid timestamps.`)
}

async function assertValidCategoryReference(task: Task) {
  if (!task.categoryId) return
  const category = await db.categories.get(task.categoryId)
  if (!category) throw new Error(`Task "${task.title}" references a category that does not exist.`)
}

const isIsoString = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value))

export function validatePortableData(input: unknown): PortableData {
  if (!input || typeof input !== 'object') throw new Error('The selected file is not valid JSON data.')
  const data = input as Partial<PortableData>
  if (data.version !== 1) throw new Error('Unsupported export format.')
  if (!Array.isArray(data.tasks) || !Array.isArray(data.categories)) {
    throw new Error('The export must contain task and category arrays.')
  }

  const taskIds = new Set<string>()
  for (const task of data.tasks) {
    if (!task || typeof task !== 'object' || Array.isArray(task)) throw new Error('A task record is invalid.')
    if (task.description === null) task.description = undefined
    if (task.dueAt === null) task.dueAt = undefined
    if (task.completedAt === null) task.completedAt = undefined
    if (task.categoryId === null) task.categoryId = undefined
    if (typeof task.id !== 'string' || !task.id || typeof task.title !== 'string' || !task.title.trim()) {
      throw new Error('Every task must have a unique ID and a title.')
    }
    if (task.title.length > 120) throw new Error(`Task "${task.title}" has a title longer than 120 characters.`)
    if (taskIds.has(task.id)) throw new Error('The import contains duplicate task IDs.')
    taskIds.add(task.id)
    if (!['low', 'medium', 'high', 'urgent'].includes(task.priority)) throw new Error(`Task "${task.title}" has an invalid priority.`)
    if (!['pending', 'in_progress', 'completed'].includes(task.status)) throw new Error(`Task "${task.title}" has an invalid status.`)
    if (!isIsoString(task.createdAt) || !isIsoString(task.updatedAt)) throw new Error(`Task "${task.title}" has invalid timestamps.`)
    if (task.dueAt !== undefined && task.dueAt !== null && !isIsoString(task.dueAt)) throw new Error(`Task "${task.title}" has an invalid due date.`)
  }

  const categoryIds = new Set<string>()
  const categoryNames = new Set<string>()
  for (const category of data.categories) {
    if (!category || typeof category !== 'object' || Array.isArray(category) || typeof category.id !== 'string' || !category.id ||
      typeof category.name !== 'string' || !category.name.trim()) {
      throw new Error('A category record is invalid.')
    }
    if (categoryIds.has(category.id)) throw new Error('The import contains duplicate category IDs.')
    const normalizedName = normalizeCategoryName(category.name)
    if (categoryNames.has(normalizedName)) throw new Error(`The import contains duplicate category name "${category.name}".`)
    categoryIds.add(category.id)
    categoryNames.add(normalizedName)
    if (!isIsoString(category.createdAt) || !isIsoString(category.updatedAt)) throw new Error(`Category "${category.name}" has invalid timestamps.`)
  }

  const generalCategory = data.categories.find((category) => normalizeCategoryName(category.name) === 'general')
  const reservedGeneralIdCategory = data.categories.find((category) => category.id === 'general')
  if (generalCategory) {
    if (generalCategory.id !== 'general') {
      const oldId = generalCategory.id
      if (reservedGeneralIdCategory && reservedGeneralIdCategory !== generalCategory) {
        const replacementId = createUniqueCategoryId(categoryIds)
        reservedGeneralIdCategory.id = replacementId
        for (const task of data.tasks) {
          if (task.categoryId === 'general') task.categoryId = replacementId
        }
        categoryIds.delete('general')
        categoryIds.add(replacementId)
      }
      generalCategory.id = 'general'
      for (const task of data.tasks) {
        if (task.categoryId === oldId) task.categoryId = 'general'
      }
      categoryIds.delete(oldId)
      categoryIds.add('general')
    }
  } else {
    if (reservedGeneralIdCategory) {
      const replacementId = createUniqueCategoryId(categoryIds)
      reservedGeneralIdCategory.id = replacementId
      for (const task of data.tasks) {
        if (task.categoryId === 'general') task.categoryId = replacementId
      }
      categoryIds.delete('general')
      categoryIds.add(replacementId)
    }
    const now = new Date().toISOString()
    data.categories.push({ id: 'general', name: 'General', createdAt: now, updatedAt: now })
    categoryIds.add('general')
  }

  for (const task of data.tasks) {
    if (task.description !== undefined && task.description !== null &&
      (typeof task.description !== 'string' || task.description.length > 1000)) {
      throw new Error(`Task "${task.title}" has an invalid description.`)
    }
    if (task.completedAt !== undefined && task.completedAt !== null && !isIsoString(task.completedAt)) {
      throw new Error(`Task "${task.title}" has an invalid completion date.`)
    }
    if (task.status === 'completed' && !isIsoString(task.completedAt)) {
      throw new Error(`Task "${task.title}" is completed but has no valid completion date.`)
    }
    if (task.status !== 'completed' && task.completedAt !== undefined && task.completedAt !== null) {
      throw new Error(`Task "${task.title}" cannot have a completion date while incomplete.`)
    }
    if (task.categoryId !== undefined && task.categoryId !== null && !categoryIds.has(task.categoryId)) {
      throw new Error(`Task "${task.title}" references an unknown category.`)
    }
  }

  const settings = data.settings
  if (!settings || !['light', 'dark', 'system'].includes(settings.theme) ||
      !['12h', '24h'].includes(settings.timeFormat) || !isIsoString(settings.updatedAt)) {
    throw new Error('The export contains invalid settings.')
  }
  if (data.notificationRules !== undefined) {
    if (!Array.isArray(data.notificationRules)) throw new Error('The export contains invalid notification rules.')
    const ruleIds = new Set<string>()
    for (const rule of data.notificationRules) {
      if (!rule || typeof rule !== 'object' || Array.isArray(rule)) throw new Error('A notification rule record is invalid.')
      validateNotificationRule(rule)
      if (ruleIds.has(rule.id)) throw new Error('The import contains duplicate notification rule IDs.')
      ruleIds.add(rule.id)
    }
  }

  if (data.stickers !== undefined) {
    if (!Array.isArray(data.stickers)) throw new Error('The export contains invalid stickers.')
    const stickerIds = new Set(data.stickers.map((sticker) => stickerFromPortable(sticker).id))
    if (stickerIds.size !== data.stickers.length) throw new Error('The import contains duplicate sticker IDs.')
  }

  return data as PortableData
}

function createUniqueCategoryId(existingIds: Set<string>): string {
  let id = crypto.randomUUID()
  while (existingIds.has(id)) id = crypto.randomUUID()
  return id
}

export async function importPortableDataAtomically(data: PortableData): Promise<void> {
  const stickers = data.stickers?.map(stickerFromPortable)
  await db.transaction('rw', [db.tasks, db.categories, db.settings, db.notificationRules, db.notificationHistory, db.stickers], async () => {
    if (stickers) {
      await db.stickers.clear()
      await db.stickers.bulkPut(stickers)
    }
    const existingTasks = await db.tasks.toArray()
    for (const task of existingTasks) await cancelUnsentForTaskInTransaction(task.id, new Date().toISOString())
    if (data.notificationRules) {
      const currentRules = await db.notificationRules.toArray()
      for (const rule of currentRules) {
        const occurrences = await db.notificationHistory.where('ruleId').equals(rule.id).toArray()
        for (const occurrence of occurrences) {
          if (!['pending', 'failed', 'processing'].includes(occurrence.state)) continue
          await db.notificationHistory.put({
            ...occurrence,
            state: 'cancelled',
            cancelledAt: new Date().toISOString(),
            processingStartedAt: undefined,
            updatedAt: new Date().toISOString(),
            nextAttemptAt: undefined,
          })
        }
      }
      await db.notificationRules.clear()
      await db.notificationRules.bulkPut(data.notificationRules)
    }
    await db.tasks.clear()
    await db.categories.clear()
    await db.settings.clear()
    await db.tasks.bulkPut(data.tasks)
    await db.categories.bulkPut(data.categories)
    await db.settings.put({ id: 'app', ...data.settings })
    // Drop references to stickers that are not in the library, for example from an older export.
    const known = new Set(await db.stickers.toCollection().primaryKeys())
    await db.notificationRules.toCollection().modify((rule) => { if (rule.stickerId && !known.has(rule.stickerId)) delete rule.stickerId })
  })
}

export interface SpreadsheetImportSummary {
  successful: number
  skipped: number
  failed: number
  createdCategories: number
}

export async function importSpreadsheetTasks(
  previews: SpreadsheetRowPreview[],
  duplicatePolicy: 'skip' | 'update' | 'import',
): Promise<SpreadsheetImportSummary> {
  let successful = 0
  let skipped = 0
  let createdCategories = 0
  const failed = previews.filter((preview) => preview.errors.length).length

  await db.transaction('rw', db.tasks, db.categories, db.notificationHistory, async () => {
    const existingCategories = await db.categories.toArray()
    const categoryByName = new Map(existingCategories.map((category) => [normalizeCategoryName(category.name), category]))
    let general = categoryByName.get('general')
    if (!general) {
      const now = new Date().toISOString()
      general = { id: 'general', name: 'General', createdAt: now, updatedAt: now }
      await db.categories.put(general)
    }

    for (const preview of previews) {
      if (!preview.task || preview.errors.length) continue
      let categoryId = preview.task.categoryId
      if (categoryId?.startsWith('__create:')) {
        const categoryName = categoryId.slice('__create:'.length)
        let category = categoryByName.get(normalizeCategoryName(categoryName))
        if (!category) {
          const now = new Date().toISOString()
          category = { id: crypto.randomUUID(), name: categoryName, createdAt: now, updatedAt: now }
          await db.categories.put(category)
          categoryByName.set(normalizeCategoryName(categoryName), category)
          createdCategories++
        }
        categoryId = category.id
      } else if (categoryId === 'general' && !general) {
        categoryId = 'general'
      }

      const task: Task = { ...preview.task, categoryId }
      assertValidTask(task)
      const allTasks = await db.tasks.toArray()
      const duplicate = allTasks.find((found) =>
        found.title.trim().toLocaleLowerCase() === task.title.trim().toLocaleLowerCase() &&
        found.categoryId === task.categoryId &&
        found.dueAt === task.dueAt
      )

      if (duplicate && duplicatePolicy === 'skip') {
        skipped++
        continue
      }
      if (duplicate && duplicatePolicy === 'update') {
        const updatedTask: Task = {
          ...duplicate,
          title: task.title,
          description: task.description,
          categoryId: task.categoryId,
          priority: task.priority,
          status: task.status,
          dueAt: task.dueAt,
          completedAt: task.status === 'completed' ? (task.completedAt ?? new Date().toISOString()) : undefined,
          updatedAt: new Date().toISOString(),
        }
        if (updatedTask.status === 'completed') {
          await cancelUnsentForTaskInTransaction(updatedTask.id, updatedTask.updatedAt)
        } else if (duplicate.dueAt !== updatedTask.dueAt) {
          await cancelObsoleteForTaskInTransaction(updatedTask.id, updatedTask.dueAt, updatedTask.updatedAt)
        }
        await db.tasks.put(updatedTask)
        successful++
        continue
      }
      await db.tasks.put(task)
      successful++
    }
  })

  return { successful, skipped, failed, createdCategories }
}
