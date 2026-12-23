import { useEffect, useState, useSyncExternalStore } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { TaskModal } from './components/tasks/TaskModal'
import { categoryRepository, importPortableDataAtomically, importSpreadsheetTasks, settingsRepository, taskRepository, validatePortableData } from './database/repositories'
import type { AppSettings, Category, PortableData, SpreadsheetRowPreview, Task, TaskStatus } from './types/models'
import { DashboardPage } from './pages/DashboardPage'
import { TasksPage } from './pages/TasksPage'
import { CategoriesPage } from './pages/CategoriesPage'
import { SettingsPage } from './pages/SettingsPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { StickersPage } from './pages/StickersPage'
import { stickerRepository, stickerToPortable } from './database/stickerRepository'
import { getAppDataSnapshot, subscribeToAppData, type InitialAppData } from './services/appDataStore'
import { createNotificationAdapter } from './services/notifications/createAdapter'
import { isDesktop } from './desktop/env'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { ask, tell } from './utils/dialogs'
import { NotificationScheduler } from './services/notifications/scheduler'
import { taskService } from './services/notifications/taskService'
import { notificationRepository } from './database/notificationRepository'

function createId() {
  return crypto.randomUUID()
}

function App() {
  const snapshot = useSyncExternalStore(subscribeToAppData, getAppDataSnapshot, getAppDataSnapshot)
  if (snapshot.status === 'loading') {
    return <div className="loading-screen"><span className="brand-mark">T</span><p>Loading TaskSprite...</p></div>
  }
  if (snapshot.status === 'error') {
    return <div className="loading-screen"><strong>Local data error</strong><p>{snapshot.error}</p><button className="button primary" onClick={() => window.location.reload()}>Retry</button></div>
  }
  return <LoadedApp initialData={snapshot.data} />
}

function LoadedApp({ initialData }: { initialData: InitialAppData }) {
  const [tasks, setTasks] = useState<Task[]>(initialData.tasks)
  const [categories, setCategories] = useState<Category[]>(initialData.categories)
  const [settings, setSettings] = useState<AppSettings>(initialData.settings)
  const [taskModal, setTaskModal] = useState<{ task?: Task } | null>(null)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => {
      const useDark = settings.theme === 'dark' || (settings.theme === 'system' && media.matches)
      document.documentElement.dataset.theme = useDark ? 'dark' : 'light'
    }
    applyTheme()
    media.addEventListener('change', applyTheme)
    return () => media.removeEventListener('change', applyTheme)
  }, [settings.theme])

  useEffect(() => {
    const scheduler = new NotificationScheduler(createNotificationAdapter(), {
      stickerResolver: (stickerId) => stickerRepository.getById(stickerId),
      onError: (error) => setActionError(`Notification engine error: ${error.message}`),
    })
    scheduler.start()
    const unlisten = isDesktop ? listen('tick', () => void scheduler.scan()) : undefined
    return () => {
      scheduler.stop()
      void unlisten?.then((stop) => stop())
    }
  }, [])

  async function saveTask(input: Omit<Task, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Task, 'id' | 'createdAt'>>) {
    try {
      const now = new Date().toISOString()
      const existing = input.id ? await taskRepository.getById(input.id) : undefined
      const task: Task = {
        ...input,
        id: input.id ?? createId(),
        createdAt: input.createdAt ?? existing?.createdAt ?? now,
        updatedAt: now,
      }
      await taskService.save(task)
      setTasks((current) => existing ? current.map((item) => item.id === task.id ? task : item) : [...current, task])
      setTaskModal(null)
    } catch (saveError) {
      void tell(saveError instanceof Error ? saveError.message : 'The task could not be saved.')
    }
  }

  async function quickCreate(title: string) {
    const now = new Date().toISOString()
    await saveTask({ title, priority: 'medium', status: 'pending', categoryId: 'general', createdAt: now })
  }

  async function toggleComplete(task: Task) {
    try {
      const now = new Date().toISOString()
      const updated: Task = task.status === 'completed'
        ? { ...task, status: 'pending', completedAt: undefined, updatedAt: now }
        : { ...task, status: 'completed', completedAt: now, updatedAt: now }
      await taskService.save(updated)
      setTasks((current) => current.map((item) => item.id === updated.id ? updated : item))
      setActionError('')
    } catch (error) {
      setActionError(error instanceof Error ? `Task status could not be changed: ${error.message}` : 'Task status could not be changed.')
    }
  }

  async function changeStatus(task: Task, status: TaskStatus) {
    try {
      const now = new Date().toISOString()
      const updated: Task = {
        ...task,
        status,
        completedAt: status === 'completed' ? (task.completedAt ?? now) : undefined,
        updatedAt: now,
      }
      await taskService.save(updated)
      setTasks((current) => current.map((item) => item.id === updated.id ? updated : item))
      setActionError('')
    } catch (error) {
      setActionError(error instanceof Error ? `Task status could not be changed: ${error.message}` : 'Task status could not be changed.')
    }
  }

  async function deleteTask(task: Task) {
    if (!await ask(`Delete "${task.title}"? This cannot be undone.`)) return
    try {
      await taskService.delete(task.id)
      setTasks((current) => current.filter((item) => item.id !== task.id))
      setActionError('')
    } catch (error) {
      setActionError(error instanceof Error ? `Task could not be deleted: ${error.message}` : 'Task could not be deleted.')
    }
  }

  async function createCategory(name: string) {
    try {
      const now = new Date().toISOString()
      const category: Category = { id: createId(), name, createdAt: now, updatedAt: now }
      await categoryRepository.create(category)
      setCategories((current) => [...current, category])
    } catch (categoryError) {
      void tell(categoryError instanceof Error ? categoryError.message : 'The category could not be created.')
    }
  }

  async function renameCategory(category: Category, name: string) {
    try {
      const updated = { ...category, name, updatedAt: new Date().toISOString() }
      await categoryRepository.put(updated)
      setCategories((current) => current.map((item) => item.id === updated.id ? updated : item))
    } catch (categoryError) {
      void tell(categoryError instanceof Error ? categoryError.message : 'The category could not be renamed.')
    }
  }

  async function deleteCategory(category: Category) {
    if (category.id === 'general') {
      void tell('The General category cannot be deleted.')
      return
    }
    if (!await ask(`Delete "${category.name}"? Its tasks will move to General.`)) return
    try {
      await categoryRepository.deleteWithReassignment(category.id)
      const [nextTasks, nextCategories] = await Promise.all([taskRepository.getAll(), categoryRepository.getAll()])
      setTasks(nextTasks)
      setCategories(nextCategories)
    } catch (deleteError) {
      void tell(deleteError instanceof Error ? deleteError.message : 'The category could not be deleted.')
    }
  }

  async function updateSettings(patch: Partial<AppSettings>) {
    try {
      const updated = { ...settings, ...patch, id: 'app' as const, updatedAt: new Date().toISOString() }
      await settingsRepository.put(updated)
      setSettings(updated)
      setActionError('')
    } catch (error) {
      setActionError(error instanceof Error ? `Settings could not be saved: ${error.message}` : 'Settings could not be saved.')
    }
  }

  async function exportData() {
    try {
      const [exportTasks, exportCategories, notificationRules, storedSettings] = await Promise.all([
        taskRepository.getAll(),
        categoryRepository.getAll(),
        notificationRepository.getRules(),
        settingsRepository.get(),
      ])
      const portable: PortableData = {
        version: 1,
        exportedAt: new Date().toISOString(),
        tasks: exportTasks,
        categories: exportCategories,
        settings: {
          theme: storedSettings?.theme ?? settings.theme,
          timeFormat: storedSettings?.timeFormat ?? settings.timeFormat,
          updatedAt: storedSettings?.updatedAt ?? settings.updatedAt,
        },
        notificationRules,
        stickers: await Promise.all((await stickerRepository.getAll()).map(stickerToPortable)),
      }
      const fileName = `tasksprite-export-${new Date().toISOString().slice(0, 10)}.json`
      if (isDesktop) {
        const path = await invoke<string>('save_backup', { name: fileName, contents: JSON.stringify(portable) })
        await tell(`Backup saved to ${path}`)
        return
      }
      const blob = new Blob([JSON.stringify(portable, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = fileName
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setActionError(error instanceof Error ? `JSON export failed: ${error.message}` : 'JSON export failed.')
    }
  }

  async function importData(file: File) {
    if (file.size > 60 * 1024 * 1024) throw new Error('The selected file is larger than 60 MB.')
    let parsed: unknown
    try {
      parsed = JSON.parse(await file.text())
    } catch {
      throw new Error('The selected file is not valid JSON.')
    }
    const data = validatePortableData(parsed)
    const ruleSummary = data.notificationRules ? `, and ${data.notificationRules.length} notification rules` : ''
    if (!await ask(`Import ${data.tasks.length} tasks and ${data.categories.length} categories${ruleSummary}? This replaces the matching local data and cannot be undone.`)) {
      throw new Error('Import cancelled.')
    }
    await importPortableDataAtomically(data)
    const importedSettings: AppSettings = { id: 'app', ...data.settings }
    setTasks(data.tasks)
    setCategories(data.categories)
    setSettings(importedSettings)
  }

  async function importSpreadsheet(previews: SpreadsheetRowPreview[], duplicatePolicy: 'skip' | 'update' | 'import') {
    if (duplicatePolicy === 'update' && !await ask(`Update existing tasks for ${previews.filter((preview) => preview.duplicateOfId).length} duplicate records?`)) return
    await importSpreadsheetTasks(previews, duplicatePolicy)
    const [nextTasks, nextCategories] = await Promise.all([taskRepository.getAll(), categoryRepository.getAll()])
    setTasks(nextTasks)
    setCategories(nextCategories)
  }

  return (
    <>
      {actionError && <div className="operation-error" role="alert">
        <span>{actionError}</span>
        <button type="button" className="icon-button" onClick={() => setActionError('')} aria-label="Dismiss error">×</button>
      </div>}
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<DashboardPage tasks={tasks} categories={categories} timeFormat={settings.timeFormat} onCreateQuick={(title) => void quickCreate(title)} onToggleComplete={(task) => void toggleComplete(task)} />} />
          <Route path="/tasks" element={<TasksPage tasks={tasks} categories={categories} timeFormat={settings.timeFormat} onCreate={() => setTaskModal({})} onEdit={(task) => setTaskModal({ task })} onDelete={(task) => void deleteTask(task)} onToggleComplete={(task) => void toggleComplete(task)} onChangeStatus={(task, status) => void changeStatus(task, status)} onSpreadsheetImport={importSpreadsheet} />} />
          <Route path="/categories" element={<CategoriesPage categories={categories} tasks={tasks} onCreate={(name) => void createCategory(name)} onRename={(category, name) => void renameCategory(category, name)} onDelete={(category) => void deleteCategory(category)} />} />
          <Route path="/settings" element={<SettingsPage settings={settings} onThemeChange={(theme) => void updateSettings({ theme })} onTimeFormatChange={(timeFormat) => void updateSettings({ timeFormat })} onExport={exportData} onImportFile={importData} />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/stickers" element={<StickersPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      {taskModal && <TaskModal task={taskModal.task} categories={categories} onClose={() => setTaskModal(null)} onSave={(input) => void saveTask(input)} />}
    </>
  )
}

export default App
