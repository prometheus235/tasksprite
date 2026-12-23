import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { stickerRepository } from '../database/stickerRepository'
import type { StickerRecord } from '../types/models'

export function useStickers() {
  const [stickers, setStickers] = useState<StickerRecord[]>([])
  useEffect(() => {
    const subscription = liveQuery(() => stickerRepository.getAll()).subscribe({
      next: setStickers,
      error: (error) => console.error('Stickers could not be loaded', error),
    })
    return () => subscription.unsubscribe()
  }, [])
  return stickers
}
