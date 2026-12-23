import { db } from './db'
import type { PortableSticker, StickerRecord } from '../types/models'

export const MAX_STICKER_BYTES = 2 * 1024 * 1024
export const MAX_STICKERS = 20

/** Reads the file signature, so a renamed non-image file is rejected. */
export function detectImageType(bytes: Uint8Array): string | undefined {
  const starts = (signature: number[], offset = 0) => signature.every((value, index) => bytes[offset + index] === value)
  if (starts([0x89, 0x50, 0x4e, 0x47])) return 'image/png'
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (starts([0x47, 0x49, 0x46, 0x38])) return 'image/gif'
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp'
  return undefined
}

function cleanName(name: string) {
  const trimmed = name.trim().slice(0, 60)
  if (!trimmed) throw new Error('Sticker name is required.')
  return trimmed
}

export const stickerRepository = {
  getAll: () => db.stickers.orderBy('createdAt').toArray(),
  getById: (id: string) => db.stickers.get(id),

  async add(file: Blob, name: string): Promise<StickerRecord> {
    if (file.size > MAX_STICKER_BYTES) throw new Error('Stickers must be 2 MB or smaller.')
    const mimeType = detectImageType(new Uint8Array(await file.slice(0, 12).arrayBuffer()))
    if (!mimeType) throw new Error('Use a PNG, JPG, WebP or GIF image.')
    if (await db.stickers.count() >= MAX_STICKERS) throw new Error(`The library holds up to ${MAX_STICKERS} stickers.`)
    const now = new Date().toISOString()
    const sticker: StickerRecord = {
      id: crypto.randomUUID(),
      name: cleanName(name),
      mimeType,
      blob: new Blob([file], { type: mimeType }),
      createdAt: now,
      updatedAt: now,
    }
    await db.stickers.add(sticker)
    return sticker
  },

  async rename(id: string, name: string) {
    await db.stickers.update(id, { name: cleanName(name), updatedAt: new Date().toISOString() })
  },

  /** Also removes the sticker from rules and history. Rule timestamps are left alone so reminders do not repeat. */
  async delete(id: string) {
    await db.transaction('rw', db.stickers, db.notificationRules, db.notificationHistory, async () => {
      await db.notificationRules.toCollection().modify((rule) => { if (rule.stickerId === id) delete rule.stickerId })
      await db.notificationHistory.toCollection().modify((item) => { if (item.stickerId === id) delete item.stickerId })
      await db.stickers.delete(id)
    })
  },
}

export async function stickerToPortable(sticker: StickerRecord): Promise<PortableSticker> {
  const bytes = new Uint8Array(await sticker.blob.arrayBuffer())
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  const { id, name, mimeType, createdAt, updatedAt } = sticker
  return { id, name, mimeType, createdAt, updatedAt, data: btoa(binary) }
}

export function stickerFromPortable(input: PortableSticker): StickerRecord {
  const invalid = () => new Error('The export contains an invalid sticker.')
  if (!input || typeof input.id !== 'string' || !input.id || typeof input.name !== 'string' || !input.name.trim() ||
    typeof input.data !== 'string' || Number.isNaN(Date.parse(input.createdAt)) || Number.isNaN(Date.parse(input.updatedAt))) throw invalid()
  let bytes: Uint8Array<ArrayBuffer>
  try {
    bytes = Uint8Array.from(atob(input.data), (char) => char.charCodeAt(0))
  } catch {
    throw invalid()
  }
  const mimeType = detectImageType(bytes)
  if (!mimeType || bytes.length > MAX_STICKER_BYTES) throw invalid()
  return {
    id: input.id,
    name: input.name.trim().slice(0, 60),
    mimeType,
    blob: new Blob([bytes], { type: mimeType }),
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
  }
}
