import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { notificationRepository } from './notificationRepository'
import { stickerFromPortable, stickerRepository, stickerToPortable } from './stickerRepository'

const png = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])])

describe('sticker repository', () => {
  beforeEach(async () => {
    await db.stickers.clear()
    await db.notificationRules.clear()
  })

  it('stores a real image and rejects other files', async () => {
    const sticker = await stickerRepository.add(png(), 'Star')
    expect(sticker.mimeType).toBe('image/png')
    await expect(stickerRepository.add(new Blob(['not an image']), 'Fake')).rejects.toThrow('PNG')
  })

  it('removes a deleted sticker from rules without changing their timestamps', async () => {
    const sticker = await stickerRepository.add(png(), 'Star')
    const [rule] = await notificationRepository.ensureDefaultRules()
    await db.notificationRules.put({ ...rule, stickerId: sticker.id })
    await stickerRepository.delete(sticker.id)
    const after = await db.notificationRules.get(rule.id)
    expect(after?.stickerId).toBeUndefined()
    expect(after?.updatedAt).toBe(rule.updatedAt)
  })

  it('keeps the image through export and import', async () => {
    const sticker = await stickerRepository.add(png(), 'Star')
    const restored = stickerFromPortable(await stickerToPortable(sticker))
    expect(new Uint8Array(await restored.blob.arrayBuffer())).toEqual(new Uint8Array(await sticker.blob.arrayBuffer()))
  })
})
