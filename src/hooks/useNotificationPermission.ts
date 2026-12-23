import { useSyncExternalStore } from 'react'
import { createNotificationAdapter } from '../services/notifications/createAdapter'
import { requestNotificationScan } from '../services/notifications/scheduler'

const adapter = createNotificationAdapter()
const changeEvent = 'tasksprite:notification-permission'

function subscribe(listener: () => void) {
  let status: PermissionStatus | undefined
  let active = true
  // Picks up changes made in the browser's site settings.
  navigator.permissions?.query({ name: 'notifications' }).then((result) => {
    if (!active) return
    status = result
    status.addEventListener('change', listener)
  }).catch(() => {})
  window.addEventListener(changeEvent, listener)
  window.addEventListener('focus', listener)
  return () => {
    active = false
    status?.removeEventListener('change', listener)
    window.removeEventListener(changeEvent, listener)
    window.removeEventListener('focus', listener)
  }
}

export function useNotificationPermission() {
  const permission = useSyncExternalStore(subscribe, () => adapter.getPermission())

  async function requestPermission() {
    const next = await adapter.requestPermission()
    window.dispatchEvent(new Event(changeEvent))
    if (next === 'granted') requestNotificationScan()
    return next
  }

  return { permission, requestPermission }
}
