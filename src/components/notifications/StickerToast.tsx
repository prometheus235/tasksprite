import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { deliveredEvent } from '../../services/notifications/browserNotificationAdapter'
import type { NotificationPayload } from '../../types/models'
import { StickerImage } from './StickerImage'

/** In-app copy of a sticker reminder, for systems that do not show images in desktop popups. */
export function StickerToast() {
  const [payload, setPayload] = useState<NotificationPayload>()
  useEffect(() => {
    const show = (event: Event) => {
      const next = (event as CustomEvent<NotificationPayload>).detail
      if (next.sticker) setPayload(next)
    }
    window.addEventListener(deliveredEvent, show)
    return () => window.removeEventListener(deliveredEvent, show)
  }, [])
  useEffect(() => {
    if (!payload) return
    const timeout = window.setTimeout(() => setPayload(undefined), 8000)
    return () => window.clearTimeout(timeout)
  }, [payload])

  if (!payload?.sticker) return null
  return (
    <div className="sticker-toast" role="status">
      <StickerImage blob={payload.sticker.blob} alt="" size={220} />
      <div><strong>{payload.title}</strong><span>{payload.message}</span></div>
      <button className="text-button" aria-label="Close" onClick={() => setPayload(undefined)}><X size={16} /></button>
    </div>
  )
}
