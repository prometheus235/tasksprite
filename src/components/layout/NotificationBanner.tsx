import { BellOff } from 'lucide-react'
import { useNotificationPermission } from '../../hooks/useNotificationPermission'

const messages = {
  default: 'Desktop popups are off until you allow notifications.',
  denied: 'Notifications are blocked. Click the icon left of the address bar, allow Notifications, then reload.',
  unsupported: 'This browser cannot show desktop notifications. Try Chrome, Edge or Firefox on a computer.',
}

export function NotificationBanner() {
  const { permission, requestPermission } = useNotificationPermission()
  if (permission === 'granted') return null
  return (
    <div className="notification-banner" role="status">
      <BellOff size={18} />
      <span>{messages[permission]}</span>
      {permission === 'default' && <button className="button primary" onClick={() => void requestPermission().catch(() => {})}>Enable notifications</button>}
    </div>
  )
}
