import { useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { isDesktop } from '../desktop/env'
import type { AppSettings } from '../types/models'

interface Props {
  settings: AppSettings
  onThemeChange: (theme: AppSettings['theme']) => void
  onTimeFormatChange: (format: AppSettings['timeFormat']) => void
  onExport: () => void
  onImportFile: (file: File) => Promise<void>
}

export function SettingsPage({ settings, onThemeChange, onTimeFormatChange, onExport, onImportFile }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [importError, setImportError] = useState('')
  const [importSuccess, setImportSuccess] = useState('')
  const [exportSuccess, setExportSuccess] = useState('')

  function exportData() {
    setExportSuccess('')
    try {
      onExport()
      if (!isDesktop) setExportSuccess('JSON backup download started.')
    } catch {
      setExportSuccess('')
    }
  }

  async function importFile(file?: File) {
    if (!file) return
    setImportError('')
    setImportSuccess('')
    try {
      await onImportFile(file)
      setImportSuccess('Import completed successfully.')
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'The file could not be imported.')
    } finally {
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="page narrow">
      <div className="page-header"><div><p className="eyebrow">Preferences</p><h1>Settings</h1></div></div>
      <section className="settings-section">
        <h2>Appearance</h2>
        <div className="setting-row"><div><strong>Theme</strong><p>Choose how TaskSprite looks.</p></div>
          <select value={settings.theme} onChange={(event) => onThemeChange(event.target.value as AppSettings['theme'])}>
            <option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option>
          </select>
        </div>
        <div className="setting-row"><div><strong>Time format</strong><p>Display task times in the preferred format.</p></div>
          <select value={settings.timeFormat} onChange={(event) => onTimeFormatChange(event.target.value as AppSettings['timeFormat'])}>
            <option value="12h">12-hour</option><option value="24h">24-hour</option>
          </select>
        </div>
      </section>
      <section className="settings-section">
        <h2>Local data</h2>
        <div className="local-info"><span className="status-dot" /><div><strong>Stored locally</strong><p>Tasks, categories, and settings remain in this browser on this device.</p></div></div>
        <div className="data-actions">
          <button className="button secondary" onClick={exportData}><Download size={17} />Export JSON</button>
          <button className="button secondary" onClick={() => inputRef.current?.click()}><Upload size={17} />Import JSON</button>
          <input ref={inputRef} type="file" accept=".json,application/json" hidden onChange={(event) => void importFile(event.target.files?.[0])} />
        </div>
        {importError && <p className="error-text" role="alert">{importError}</p>}
        {importSuccess && <p className="success-text" role="status">{importSuccess}</p>}
        {exportSuccess && <p className="success-text" role="status">{exportSuccess}</p>}
      </section>
    </div>
  )
}
