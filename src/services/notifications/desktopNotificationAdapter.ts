import { invoke } from '@tauri-apps/api/core'
import type { NotificationDeliveryAdapter, NotificationPayload, NotificationPermissionState } from '../../types/models'
import type { PopupItem } from '../../desktop/popupItem'
import { playSound } from './sound'

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('The sticker could not be read.'))
    reader.readAsDataURL(blob)
  })
}

/** Shows reminders in TaskSprite's own popup window, so no browser or system permission is involved. */
export class DesktopNotificationAdapter implements NotificationDeliveryAdapter {
  getPermission(): NotificationPermissionState {
    return 'granted'
  }

  async requestPermission(): Promise<NotificationPermissionState> {
    return 'granted'
  }

  async deliver(payload: NotificationPayload): Promise<void> {
    const item: PopupItem = {
      key: payload.occurrenceKey,
      title: payload.title,
      message: payload.message,
      image: payload.sticker ? await toDataUrl(payload.sticker.blob) : undefined,
    }
    await invoke('show_popup', { item })
    // Our own window has no system sound, so "default" plays the chime.
    const sound = payload.sound ?? 'default'
    if (sound !== 'none') await playSound(sound === 'default' ? 'chime' : sound)
  }
}
