import { categoryRepository, settingsRepository, taskRepository } from '../database/repositories'
import { notificationRepository } from '../database/notificationRepository'
import type { AppSettings, Category, Task } from '../types/models'

export interface InitialAppData {
  tasks: Task[]
  categories: Category[]
  settings: AppSettings
}

export type AppDataSnapshot =
  | { status: 'loading' }
  | { status: 'ready'; data: InitialAppData }
  | { status: 'error'; error: string }

const defaultSettings: AppSettings = {
  id: 'app',
  theme: 'system',
  timeFormat: '24h',
  updatedAt: new Date().toISOString(),
}

let snapshot: AppDataSnapshot = { status: 'loading' }
const subscribers = new Set<() => void>()

function publish(nextSnapshot: AppDataSnapshot) {
  snapshot = nextSnapshot
  subscribers.forEach((subscriber) => subscriber())
}

async function initializeAppData() {
  try {
    const [tasks, storedCategories, storedSettings] = await Promise.all([
      taskRepository.getAll(),
      categoryRepository.getAll(),
      settingsRepository.get(),
    ])
    let categories = storedCategories
    if (!categories.length) {
      const now = new Date().toISOString()
      categories = [
        { id: 'work', name: 'Work', createdAt: now, updatedAt: now },
        { id: 'personal', name: 'Personal', createdAt: now, updatedAt: now },
        { id: 'learning', name: 'Learning', createdAt: now, updatedAt: now },
        { id: 'general', name: 'General', createdAt: now, updatedAt: now },
      ]
      await categoryRepository.bulkPut(categories)
    } else if (!categories.some((category) => category.id === 'general' || category.name.trim().toLocaleLowerCase() === 'general')) {
      const now = new Date().toISOString()
      const general: Category = { id: 'general', name: 'General', createdAt: now, updatedAt: now }
      categories = [...categories, general]
      await categoryRepository.bulkPut(categories)
    }

    const settings = storedSettings ?? defaultSettings
    if (!storedSettings) await settingsRepository.put(defaultSettings)
    await notificationRepository.ensureDefaultRules()
    publish({ status: 'ready', data: { tasks, categories, settings } })
  } catch (error) {
    publish({
      status: 'error',
      error: error instanceof Error ? error.message : 'TaskSprite could not load local data.',
    })
  }
}

void initializeAppData()

export function subscribeToAppData(subscriber: () => void) {
  subscribers.add(subscriber)
  return () => subscribers.delete(subscriber)
}

export function getAppDataSnapshot() {
  return snapshot
}
