import { Eye } from 'lucide-react'
import type { NotificationRule, SoundName, StickerRecord } from '../../types/models'
import { StickerImage } from './StickerImage'

interface Props {
  draft: NotificationRule
  stickers: StickerRecord[]
  onChange: (rule: NotificationRule) => void
  onPreview: () => void
}

export function RuleExtras({ draft, stickers, onChange, onPreview }: Props) {
  const sticker = stickers.find((item) => item.id === draft.stickerId)
  const quiet = draft.quietHours
  return (
    <>
      <div className="rule-timing-row">
        <label className="field">Sticker
          <select value={draft.stickerId ?? ''} onChange={(event) => onChange({ ...draft, stickerId: event.target.value || undefined })}>
            <option value="">No sticker</option>
            {stickers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="field">Sound
          <select value={draft.sound ?? 'default'} onChange={(event) => onChange({ ...draft, sound: event.target.value as SoundName })}>
            <option value="default">System default</option>
            <option value="chime">Chime</option>
            <option value="bell">Bell</option>
            <option value="pop">Pop</option>
            <option value="none">Silent</option>
          </select>
        </label>
        <label className="field">Snooze (minutes)
          <input type="number" min={1} value={draft.snoozeMinutes ?? 10} onChange={(event) => onChange({ ...draft, snoozeMinutes: Number(event.target.value) })} />
        </label>
      </div>
      <label className="toggle-control">
        <input type="checkbox" checked={!!quiet} onChange={(event) => onChange({ ...draft, quietHours: event.target.checked ? { startLocalTime: '22:00', endLocalTime: '07:00' } : undefined })} />
        Quiet hours
      </label>
      {quiet && (
        <div className="rule-timing-row">
          <label className="field">From<input type="time" value={quiet.startLocalTime} onChange={(event) => onChange({ ...draft, quietHours: { ...quiet, startLocalTime: event.target.value } })} /></label>
          <label className="field">Until<input type="time" value={quiet.endLocalTime} onChange={(event) => onChange({ ...draft, quietHours: { ...quiet, endLocalTime: event.target.value } })} /></label>
        </div>
      )}
      <div className="rule-preview">
        {sticker && <StickerImage blob={sticker.blob} alt={sticker.name} size={48} />}
        <button className="button secondary" onClick={onPreview}><Eye size={16} />Preview</button>
      </div>
    </>
  )
}
