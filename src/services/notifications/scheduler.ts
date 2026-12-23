import { categoryRepository, taskRepository } from '../../database/repositories'
import { notificationRepository, MAX_DELIVERY_ATTEMPTS } from '../../database/notificationRepository'
import type {
  NotificationDeliveryAdapter,
  NotificationPayload,
  NotificationStickerAsset,
} from '../../types/models'
import { evaluateNotificationOccurrences } from './evaluator'

const scanEventName = 'tasksprite:notification-scan'

export function requestNotificationScan(): void {
  window.dispatchEvent(new Event(scanEventName))
}

export type StickerResolver = (stickerId: string) => Promise<NotificationStickerAsset | undefined>

export interface SchedulerOptions {
  intervalMs?: number
  processingLeaseMs?: number
  stickerResolver?: StickerResolver
  onError?: (error: Error) => void
}

export class NotificationScheduler {
  private intervalId?: number
  private scanning = false
  private readonly intervalMs: number
  private readonly processingLeaseMs: number
  private readonly stickerResolver?: StickerResolver
  private readonly onError?: (error: Error) => void
  private readonly adapter: NotificationDeliveryAdapter

  constructor(
    adapter: NotificationDeliveryAdapter,
    options: SchedulerOptions = {},
  ) {
    this.adapter = adapter
    this.intervalMs = options.intervalMs ?? 30_000
    this.processingLeaseMs = options.processingLeaseMs ?? 2 * 60_000
    this.stickerResolver = options.stickerResolver
    this.onError = options.onError
  }

  start(): void {
    if (this.intervalId !== undefined) return
    void this.scan()
    this.intervalId = window.setInterval(() => void this.scan(), this.intervalMs)
    window.addEventListener('focus', this.handleResume)
    window.addEventListener(scanEventName, this.handleResume)
    document.addEventListener('visibilitychange', this.handleVisibility)
  }

  stop(): void {
    if (this.intervalId !== undefined) window.clearInterval(this.intervalId)
    this.intervalId = undefined
    window.removeEventListener('focus', this.handleResume)
    window.removeEventListener(scanEventName, this.handleResume)
    document.removeEventListener('visibilitychange', this.handleVisibility)
  }

  scan = async (): Promise<void> => {
    if (this.scanning) return
    this.scanning = true
    try {
      const now = new Date()
      const nowIso = now.toISOString()
      await notificationRepository.recoverStaleProcessing(nowIso, this.processingLeaseMs)
      await notificationRepository.expirePending(nowIso)

      const [tasks, rules, categories] = await Promise.all([
        taskRepository.getAll(),
        notificationRepository.getEnabledRules(),
        categoryRepository.getAll(),
      ])
      const categoryNames = new Map(categories.map((category) => [category.id, category.name]))
      const occurrences = evaluateNotificationOccurrences(tasks, rules, now, categoryNames)
      await notificationRepository.enqueueIfAbsent(occurrences)

      if (this.adapter.getPermission() !== 'granted') return
      const ready = await notificationRepository.getReadyOccurrences(nowIso)
      for (const occurrence of ready) {
        const claimed = await notificationRepository.claimOccurrence(occurrence.id, new Date().toISOString())
        if (!claimed) continue
        try {
          const sticker = claimed.stickerId && this.stickerResolver
            ? await this.stickerResolver(claimed.stickerId)
            : undefined
          const currentOccurrence = await notificationRepository.getOccurrenceById(claimed.id)
          if (!currentOccurrence || currentOccurrence.state !== 'processing') continue
          if (claimed.taskId && claimed.eventType !== 'task_completed' && claimed.eventType !== 'task_rescheduled') {
            const currentTask = await taskRepository.getById(claimed.taskId)
            if (!currentTask || currentTask.status === 'completed' || currentTask.dueAt !== claimed.taskDueAt) {
              await notificationRepository.cancelProcessingOccurrence(claimed.id)
              continue
            }
          }
          const payload: NotificationPayload = {
            occurrenceKey: claimed.occurrenceKey,
            eventType: claimed.eventType,
            taskId: claimed.taskId,
            title: claimed.title,
            message: claimed.message,
            scheduledAt: claimed.scheduledAt,
            stickerId: claimed.stickerId,
            sticker,
            sound: rules.find((rule) => rule.id === claimed.ruleId)?.sound,
          }
          await this.adapter.deliver(payload)
          await notificationRepository.markDelivered(claimed.id, new Date().toISOString())
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Notification delivery failed.'
          await notificationRepository.markFailed(claimed.id, new Date().toISOString(), message)
          if (claimed.attemptCount >= MAX_DELIVERY_ATTEMPTS) console.error('Notification delivery exhausted retries', claimed.occurrenceKey, message)
        }
      }
    } catch (error) {
      const scanError = error instanceof Error ? error : new Error('Notification scheduler scan failed.')
      this.onError?.(scanError)
      console.error('Notification scheduler scan failed', scanError)
    } finally {
      this.scanning = false
    }
  }

  private handleResume = () => {
    void this.scan()
  }

  private handleVisibility = () => {
    if (document.visibilityState === 'visible') void this.scan()
  }
}
