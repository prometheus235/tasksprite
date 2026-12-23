import { describe, expect, it } from 'vitest'
import { buildSpreadsheetPreview, detectColumnMapping, parseDueDate, parseDueTime, readSpreadsheetFile } from './spreadsheetImport'

describe('spreadsheet parsing', () => {
  it('detects common column headings', () => {
    expect(detectColumnMapping(['Task title', 'Due date', 'Priority', 'Status'])).toMatchObject({
      title: 0,
      dueDate: 1,
      priority: 2,
      status: 3,
    })
  })

  it('parses ISO and unambiguous date formats', () => {
    expect(parseDueDate('2026-12-23').iso).toBeTruthy()
    expect(parseDueDate('31/12/2026').iso).toBeTruthy()
  })

  it('rejects ambiguous slash dates', () => {
    expect(parseDueDate('12/11/2026').error).toContain('Ambiguous')
  })

  it('parses Excel serial date values', () => {
    expect(parseDueDate(46014).iso).toBeTruthy()
  })

  it('parses 12-hour and 24-hour time values', () => {
    expect(parseDueTime('3:30 PM', '2026-12-23T00:00:00.000Z').iso).toBeTruthy()
    expect(parseDueTime('15:30', '2026-12-23T00:00:00.000Z').iso).toBeTruthy()
  })

  it('builds invalid row previews for missing titles', () => {
    const previews = buildSpreadsheetPreview(
      [['', 'high']],
      { title: 0, priority: 1 },
      [{ id: 'general', name: 'General', createdAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T00:00:00.000Z' }],
      [],
      'general',
    )
    expect(previews[0].errors).toContain('Title is required.')
  })

  it('rejects uploads over the configured size limit before parsing', async () => {
    const file = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.xlsx')
    await expect(readSpreadsheetFile(file)).rejects.toThrow('larger than 10 MB')
  })

  it('reports malformed spreadsheet files clearly', async () => {
    const file = new File(['not a spreadsheet'], 'broken.xlsx')
    await expect(readSpreadsheetFile(file)).rejects.toThrow('could not be read')
  })

  it('continues to read CSV files locally', async () => {
    const file = new File(['Task title,Priority\nWrite docs,high'], 'tasks.csv', { type: 'text/csv' })
    await expect(readSpreadsheetFile(file)).resolves.toMatchObject({
      headers: ['Task title', 'Priority'],
      rows: [['Write docs', 'high']],
    })
  })
})
