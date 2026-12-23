import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { PopupItem } from './popupItem'

/** The always-on-top reminder window. The queue lives in Rust so nothing is lost while this page loads. */
export function Popup() {
  const [items, setItems] = useState<PopupItem[]>([])
  useEffect(() => {
    const refresh = () => void invoke<PopupItem[]>('get_popups').then(setItems)
    const unlisten = listen('popups-changed', refresh)
    void unlisten.then(refresh)
    return () => { void unlisten.then((stop) => stop()) }
  }, [])

  const item = items[0]
  if (!item) return null
  return (
    <div className="popup">
      {item.image && <img src={item.image} alt="" />}
      <strong>{item.title}</strong>
      <p>{item.message}</p>
      <div className="popup-actions">
        {items.length > 1 && <span>{items.length - 1} more</span>}
        <button className="button secondary" onClick={() => void invoke('open_main')}>Open TaskSprite</button>
        <button className="button primary" onClick={() => void invoke('dismiss_popup')}>Dismiss</button>
      </div>
    </div>
  )
}
