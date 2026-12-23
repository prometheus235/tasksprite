import { useMemo, useState, type ChangeEvent } from 'react'
import { AlertTriangle, Download, Upload, X } from 'lucide-react'
import type { Category, SpreadsheetField, SpreadsheetRowPreview, Task } from '../../types/models'
import {
  buildSpreadsheetPreview,
  detectColumnMapping,
  downloadSpreadsheetTemplate,
  readSpreadsheetFile,
  type ColumnMapping,
  type DuplicatePolicy,
  type UnknownCategoryPolicy,
} from '../../services/spreadsheetImport'

interface Props {
  categories: Category[]
  existingTasks: Task[]
  onClose: () => void
  onImport: (previews: SpreadsheetRowPreview[], duplicatePolicy: DuplicatePolicy) => Promise<void>
}

const fieldLabels: Record<SpreadsheetField, string> = {
  title: 'Task title',
  description: 'Description',
  category: 'Category',
  priority: 'Priority',
  dueDate: 'Due date',
  dueTime: 'Due time',
  status: 'Status',
}

export function SpreadsheetImportModal({ categories, existingTasks, onClose, onImport }: Props) {
  const [headers, setHeaders] = useState<string[]>([])
  const [rows, setRows] = useState<unknown[][]>([])
  const [mapping, setMapping] = useState<ColumnMapping>({})
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [duplicatePolicy, setDuplicatePolicy] = useState<DuplicatePolicy>('skip')
  const [unknownCategoryPolicy, setUnknownCategoryPolicy] = useState<UnknownCategoryPolicy>('general')
  const [summary, setSummary] = useState('')

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setLoading(true)
    setError('')
    setSummary('')
    try {
      const result = await readSpreadsheetFile(file)
      setHeaders(result.headers)
      setRows(result.rows)
      setMapping(detectColumnMapping(result.headers))
      setFileName(file.name)
    } catch (readError) {
      setError(readError instanceof Error ? readError.message : 'The spreadsheet could not be read.')
      setHeaders([])
      setRows([])
    } finally {
      setLoading(false)
      event.target.value = ''
    }
  }

  const previews = useMemo(
    () => headers.length
      ? buildSpreadsheetPreview(rows, mapping, categories, existingTasks, unknownCategoryPolicy)
      : [],
    [headers, rows, mapping, categories, existingTasks, unknownCategoryPolicy],
  )
  const validCount = previews.filter((preview) => !preview.errors.length).length
  const invalidCount = previews.length - validCount

  async function importValid() {
    if (!validCount) return
    setLoading(true)
    setError('')
    setSummary('')
    try {
      await onImport(previews, duplicatePolicy)
      setSummary(`Import completed: ${validCount} valid record${validCount === 1 ? '' : 's'} processed; ${invalidCount} invalid record${invalidCount === 1 ? '' : 's'} excluded.`)
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'The spreadsheet could not be imported.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal spreadsheet-modal" role="dialog" aria-modal="true" aria-labelledby="spreadsheet-import-title">
        <div className="modal-header">
          <h2 id="spreadsheet-import-title">Import spreadsheet</h2>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="spreadsheet-content">
          <div className="import-toolbar">
            <label className="button secondary file-button"><Upload size={17} />Choose XLSX, XLS, or CSV
              <input type="file" accept=".xlsx,.xls,.csv" onChange={selectFile} />
            </label>
            <button className="button secondary" type="button" onClick={downloadSpreadsheetTemplate}><Download size={17} />Template</button>
            {fileName && <span className="file-name">{fileName}</span>}
          </div>
          {loading && <div className="loading-inline">Processing spreadsheet...</div>}
          {error && <p className="error-text" role="alert">{error}</p>}
          {summary && <p className="success-text" role="status">{summary}</p>}

          {headers.length > 0 && (
            <>
              <section className="mapping-section">
                <h3>Column mapping</h3>
                <div className="mapping-grid">
                  {(Object.keys(fieldLabels) as SpreadsheetField[]).map((field) => (
                    <label className="field" key={field}>{fieldLabels[field]}
                      <select value={mapping[field] ?? ''} onChange={(event) => setMapping((current) => ({
                        ...current,
                        [field]: event.target.value === '' ? undefined : Number(event.target.value),
                      }))}>
                        <option value="">Not mapped</option>
                        {headers.map((header, index) => <option value={index} key={`${header}-${index}`}>{header || `Column ${index + 1}`}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              </section>
              <section className="import-options">
                <label className="field">Unknown categories
                  <select value={unknownCategoryPolicy} onChange={(event) => setUnknownCategoryPolicy(event.target.value as UnknownCategoryPolicy)}>
                    <option value="general">Move to General</option>
                    <option value="create">Create unknown categories</option>
                    <option value="keep-unmatched">Leave uncategorized</option>
                  </select>
                </label>
                <label className="field">Duplicates
                  <select value={duplicatePolicy} onChange={(event) => setDuplicatePolicy(event.target.value as DuplicatePolicy)}>
                    <option value="skip">Skip duplicates</option>
                    <option value="update">Update existing tasks</option>
                    <option value="import">Import anyway</option>
                  </select>
                </label>
              </section>
              <section className="preview-section">
                <div className="preview-heading"><h3>Preview</h3><span>{validCount} valid · {invalidCount} invalid</span></div>
                <div className="preview-table">
                  {previews.map((preview) => (
                    <div className={`preview-row ${preview.errors.length ? 'invalid' : ''}`} key={preview.rowNumber}>
                      <div><strong>Row {preview.rowNumber}</strong><span>{preview.values.title || 'Missing title'}</span></div>
                      {preview.errors.length
                        ? <p><AlertTriangle size={14} />{preview.errors.join(' ')}</p>
                        : <p>{preview.values.category || 'Uncategorized'} · {preview.values.priority || 'medium'} · {preview.values.status || 'pending'}</p>}
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
        <div className="modal-actions spreadsheet-actions">
          <button type="button" className="button secondary" onClick={onClose}>Close</button>
          <button type="button" className="button primary" disabled={!validCount || loading} onClick={() => void importValid()}>
            Import {validCount} valid record{validCount === 1 ? '' : 's'}
          </button>
        </div>
      </div>
    </div>
  )
}
