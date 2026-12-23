export type Priority = 'low' | 'medium' | 'high' | 'urgent'
export type TaskStatus = 'pending' | 'in_progress' | 'completed'
export type ThemePreference = 'light' | 'dark' | 'system'

export interface Task {
  id: string
  title: string
  description?: string
  categoryId?: string
  priority: Priority
  status: TaskStatus
  dueAt?: string
  createdAt: string
  updatedAt: string
  completedAt?: string
}

export interface Category {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

export interface AppSettings {
  id: 'app'
  theme: ThemePreference
  timeFormat: '12h' | '24h'
  updatedAt: string
}

export type NotificationEventType =
  | 'task_due_soon'
  | 'task_overdue'
  | 'task_completed'
  | 'task_missed'
  | 'daily_summary'
  | 'task_rescheduled'

export type NotificationOccurrenceState =
  | 'pending'
  | 'processing'
  | 'delivered'
  | 'failed'
  | 'cancelled'
  | 'expired'

export interface QuietHours {
  startLocalTime: string
  endLocalTime: string
}

export type SoundName = 'default' | 'chime' | 'bell' | 'pop' | 'none'

export interface StickerRecord {
  id: string
  name: string
  mimeType: string
  blob: Blob
  createdAt: string
  updatedAt: string
}

export type PortableSticker = Omit<StickerRecord, 'blob'> & { data: string }

export interface NotificationRule {
  sound?: SoundName
  id: string
  eventType: NotificationEventType
  enabled: boolean
  titleTemplate: string
  messageTemplate: string
  dueSoonMinutesBefore?: number
  overdueAfterMinutes?: number
  missedAfterMinutes?: number
  dailySummaryLocalTime?: string
  repeatIntervalMinutes?: number
  maxRepeatCount?: number
  quietHours?: QuietHours
  snoozeMinutes?: number
  stickerId?: string
  createdAt: string
  updatedAt: string
}

export interface NotificationOccurrence {
  id: string
  occurrenceKey: string
  ruleId: string
  eventType: NotificationEventType
  taskId?: string
  taskDueAt?: string
  title: string
  message: string
  stickerId?: string
  scheduledAt: string
  state: NotificationOccurrenceState
  attemptCount: number
  processingStartedAt?: string
  deliveredAt?: string
  failedAt?: string
  cancelledAt?: string
  expiredAt?: string
  dismissedAt?: string
  snoozedUntil?: string
  nextAttemptAt?: string
  lastError?: string
  createdAt: string
  updatedAt: string
}

export interface NotificationStickerAsset {
  id: string
  mimeType: string
  blob: Blob
}

export interface NotificationPayload {
  occurrenceKey: string
  eventType: NotificationEventType
  taskId?: string
  title: string
  message: string
  scheduledAt: string
  stickerId?: string
  sticker?: NotificationStickerAsset
  sound?: SoundName
}

export type NotificationPermissionState = 'granted' | 'denied' | 'default' | 'unsupported'

export interface NotificationDeliveryAdapter {
  getPermission(): NotificationPermissionState
  requestPermission(): Promise<NotificationPermissionState>
  deliver(payload: NotificationPayload): Promise<void>
}

export interface PortableData {
  version: 1
  exportedAt: string
  tasks: Task[]
  categories: Category[]
  settings: Omit<AppSettings, 'id'>
  notificationRules?: NotificationRule[]
  stickers?: PortableSticker[]
}

export type SpreadsheetField = 'title' | 'description' | 'category' | 'priority' | 'dueDate' | 'dueTime' | 'status'

export interface SpreadsheetRowPreview {
  rowNumber: number
  values: Record<SpreadsheetField, string>
  errors: string[]
  task?: Task
  duplicateOfId?: string
}
