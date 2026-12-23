import type {
  NotificationDeliveryAdapter,
  NotificationPayload,
  NotificationPermissionState,
} from '../../types/models'
import { playSound } from './sound'

export const deliveredEvent = 'tasksprite:notification-delivered'

export class BrowserNotificationAdapter implements NotificationDeliveryAdapter {
  getPermission(): NotificationPermissionState {
    if (!('Notification' in window)) return 'unsupported'
    return Notification.permission
  }

  async requestPermission(): Promise<NotificationPermissionState> {
    if (!('Notification' in window)) return 'unsupported'
    return Notification.requestPermission()
  }

  async deliver(payload: NotificationPayload): Promise<void> {
    if (!('Notification' in window)) throw new Error('Browser notifications are not supported in this browser.')
    if (Notification.permission !== 'granted') throw new Error(`Notification permission is ${Notification.permission}.`)

    let stickerUrl: string | undefined
    try {
      stickerUrl = payload.sticker ? URL.createObjectURL(payload.sticker.blob) : undefined
      const sound = payload.sound ?? 'default'
      const played = await playSound(sound)
      // "image" is the large picture. Chrome and Edge show it on Windows; macOS ignores it.
      const options: NotificationOptions & { image?: string } = {
        silent: sound === 'none' || played,
        body: payload.message,
        tag: `tasksprite:${payload.occurrenceKey}`,
        icon: stickerUrl,
        image: stickerUrl,
      }
      const notification = new Notification(payload.title, options)
      if (stickerUrl) notification.addEventListener('close', () => URL.revokeObjectURL(stickerUrl!), { once: true })
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('The browser did not confirm displaying the notification.')), 10_000)
        notification.addEventListener('show', () => {
          window.clearTimeout(timeout)
          resolve()
        }, { once: true })
        notification.addEventListener('error', () => {
          window.clearTimeout(timeout)
          reject(new Error('The browser failed to display the notification.'))
        }, { once: true })
      })
      window.dispatchEvent(new CustomEvent(deliveredEvent, { detail: payload }))
    } catch (error) {
      if (stickerUrl) URL.revokeObjectURL(stickerUrl)
      throw error
    }
  }
}
