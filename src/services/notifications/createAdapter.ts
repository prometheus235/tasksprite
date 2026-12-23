import { isDesktop } from '../../desktop/env'
import type { NotificationDeliveryAdapter } from '../../types/models'
import { BrowserNotificationAdapter } from './browserNotificationAdapter'
import { DesktopNotificationAdapter } from './desktopNotificationAdapter'

export function createNotificationAdapter(): NotificationDeliveryAdapter {
  return isDesktop ? new DesktopNotificationAdapter() : new BrowserNotificationAdapter()
}
