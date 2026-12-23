import { useState, type ChangeEvent } from 'react'
import { Sticker, Upload } from 'lucide-react'
import { StickerImage } from '../components/notifications/StickerImage'
import { stickerRepository } from '../database/stickerRepository'
import { ask, askText } from '../utils/dialogs'
import { useStickers } from '../hooks/useStickers'
import type { StickerRecord } from '../types/models'

const message = (error: unknown) => error instanceof Error ? error.message : 'The sticker could not be saved.'

export function StickersPage() {
  const stickers = useStickers()
  const [error, setError] = useState('')

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    const failures: string[] = []
    for (const file of files) {
      try {
        await stickerRepository.add(file, file.name.replace(/\.[^.]+$/, ''))
      } catch (uploadError) {
        failures.push(`${file.name}: ${message(uploadError)}`)
      }
    }
    setError(failures.join(' '))
  }

  async function rename(sticker: StickerRecord) {
    const name = await askText('Sticker name', sticker.name)
    if (name === null) return
    await stickerRepository.rename(sticker.id, name).then(() => setError(''), (renameError) => setError(message(renameError)))
  }

  async function remove(sticker: StickerRecord) {
    if (!await ask(`Delete "${sticker.name}"? Rules that use it will have no sticker.`)) return
    await stickerRepository.delete(sticker.id).then(() => setError(''), (deleteError) => setError(message(deleteError)))
  }

  return (
    <div className="page narrow">
      <div className="page-header">
        <div><p className="eyebrow">Notification artwork</p><h1>Sticker Library</h1></div>
        <label className="button primary file-button"><Upload size={17} />Upload stickers
          <input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={(event) => void upload(event)} />
        </label>
      </div>
      <p className="muted">PNG, JPG, WebP or GIF, up to 2 MB each. Choose a sticker for each rule on the Notifications page.</p>
      {error && <p className="error-text" role="alert">{error}</p>}
      {stickers.length ? (
        <div className="sticker-grid">
          {stickers.map((sticker) => (
            <article className="sticker-card" key={sticker.id}>
              <StickerImage blob={sticker.blob} alt={sticker.name} size={120} />
              <strong>{sticker.name}</strong>
              <div>
                <button className="text-button" onClick={() => void rename(sticker)}>Rename</button>
                <button className="text-button danger-text" onClick={() => void remove(sticker)}>Delete</button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state large"><Sticker size={32} /><strong>No stickers yet</strong><p>Upload an image to use it in your reminders.</p></div>
      )}
    </div>
  )
}
