import * as XLSX from 'xlsx'
import type { Category, Priority, SpreadsheetField, SpreadsheetRowPreview, Task, TaskStatus } from '../types/models'

export type ColumnMapping = Partial<Record<SpreadsheetField, number>>
export type DuplicatePolicy = 'skip' | 'update' | 'import'
export type UnknownCategoryPolicy = 'general' | 'create' | 'keep-unmatched'

const fieldAliases: Record<SpreadsheetField, string[]> = {
  title: ['title', 'task title', 'task', 'name', 'subject'],
  description: ['description', 'details', 'notes', 'task description'],
  category: ['category', 'category name', 'type', 'group'],
  priority: ['priority', 'task priority', 'importance'],
  dueDate: ['due date', 'duedate', 'date due', 'deadline', 'due'],
  dueTime: ['due time', 'duetime', 'time due', 'time'],
  status: ['status', 'task status', 'state'],
}

function normalizeHeading(value: unknown): string {
  return String(value ?? '').trim().toLocaleLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
}

export function detectColumnMapping(headers: unknown[]): ColumnMapping {
  const mapping: ColumnMapping = {}
  headers.forEach((header, index) => {
    const normalized = normalizeHeading(header)
    for (const [field, aliases] of Object.entries(fieldAliases) as [SpreadsheetField, string[]][]) {
      if (mapping[field] === undefined && aliases.includes(normalized)) mapping[field] = index
    }
  })
  return mapping
}

export async function readSpreadsheetFile(file: File): Promise<{ headers: string[]; rows: unknown[][] }> {
  const extension = file.name.split('.').pop()?.toLocaleLowerCase()
  const fileType = ['xlsx', 'xls', 'csv'].includes(extension ?? '')
    ? extension
    : file.type === 'text/csv'
      ? 'csv'
      : file.type === 'application/vnd.ms-excel'
        ? 'xls'
        : file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          ? 'xlsx'
          : undefined
  if (!fileType) {
    throw new Error('Unsupported file type. Choose an XLSX, XLS, or CSV file.')
  }
  if (file.size > 10 * 1024 * 1024) throw new Error('The selected spreadsheet is larger than 10 MB.')

  let workbook: XLSX.WorkBook
  try {
    if (fileType === 'csv') {
      workbook = XLSX.read(await file.text(), { type: 'string', cellDates: true, sheetRows: 5001 })
    } else {
      const buffer = await file.arrayBuffer()
      const bytes = new Uint8Array(buffer)
      const isXlsx = bytes[0] === 0x50 && bytes[1] === 0x4b
      const isXls = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0
      if (fileType === 'xlsx' && !isXlsx) throw new Error('File signature does not match XLSX.')
      if (fileType === 'xls' && !isXls) throw new Error('File signature does not match XLS.')
      workbook = XLSX.read(buffer, { type: 'array', cellDates: true, sheetRows: 5001 })
    }
  } catch {
    throw new Error('The spreadsheet could not be read. It may be damaged, password-protected, or use an unsupported feature.')
  }
  const firstSheetName = workbook.SheetNames[0]
  if (!firstSheetName) throw new Error('The spreadsheet contains no worksheets.')
  const firstSheet = workbook.Sheets[firstSheetName]
  if (!firstSheet) throw new Error('The spreadsheet contains no readable worksheet.')
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(firstSheet, { header: 1, defval: '', raw: true })
  if (!matrix.length) throw new Error('The spreadsheet is empty.')
  if (matrix.length > 5001) throw new Error('The spreadsheet exceeds the 5,000 data-row limit.')
  const firstNonEmpty = matrix.findIndex((row) => row.some((cell) => String(cell ?? '').trim()))
  if (firstNonEmpty < 0) throw new Error('The spreadsheet is empty.')
  const headers = matrix[firstNonEmpty].map((header) => String(header ?? '').trim())
  const rows = matrix.slice(firstNonEmpty + 1).filter((row) => row.some((cell) => String(cell ?? '').trim()))
  return { headers, rows }
}

function excelSerialToDate(value: number): Date | null {
  const parsed = XLSX.SSF.parse_date_code(value)
  if (!parsed) return null
  return new Date(parsed.y, parsed.m - 1, parsed.d, parsed.H, parsed.M, parsed.S)
}

export function parseDueDate(value: unknown): { iso?: string; error?: string } {
  if (value === '' || value === null || value === undefined) return {}
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return { error: 'Due date is invalid.' }
    return { iso: value.toISOString() }
  }
  if (typeof value === 'number') {
    const date = excelSerialToDate(value)
    if (!date) return { error: 'Due date Excel serial value is invalid.' }
    return { iso: date.toISOString() }
  }
  const text = String(value).trim()
  let match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/)
  if (match) {
    const [, year, month, day, hour = '0', minute = '0', second = '0'] = match
    const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second))
    if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 || date.getDate() !== Number(day)) {
      return { error: 'Due date is invalid.' }
    }
    return { iso: date.toISOString() }
  }
  match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (match) {
    const [, first, second, year] = match
    const a = Number(first)
    const b = Number(second)
    let month: number
    let day: number
    if (a > 12 && b <= 12) { day = a; month = b }
    else if (b > 12 && a <= 12) { month = a; day = b }
    else return { error: 'Ambiguous due date. Use YYYY-MM-DD, or an unambiguous date such as 31/12/2026.' }
    const date = new Date(Number(year), month - 1, day)
    if (date.getFullYear() !== Number(year) || date.getMonth() !== month - 1 || date.getDate() !== day) {
      return { error: 'Due date is invalid.' }
    }
    return { iso: date.toISOString() }
  }
  return { error: 'Due date must be an Excel date, YYYY-MM-DD, or an unambiguous M/D/YYYY or D/M/YYYY value.' }
}

export function parseDueTime(value: unknown, dateIso?: string): { iso?: string; error?: string } {
  if (value === '' || value === null || value === undefined) return {}
  let hour: number
  let minute: number
  if (value instanceof Date) {
    hour = value.getHours()
    minute = value.getMinutes()
  } else if (typeof value === 'number') {
    if (value < 0 || value >= 1) return { error: 'Due time Excel value is invalid.' }
    const totalMinutes = Math.round(value * 24 * 60)
    hour = Math.floor(totalMinutes / 60)
    minute = totalMinutes % 60
  } else {
    const text = String(value).trim()
    let match = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
    if (match) {
      hour = Number(match[1]); minute = Number(match[2])
    } else {
      match = text.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
      if (!match) return { error: 'Due time must use HH:mm or h:mm AM/PM.' }
      hour = Number(match[1]) % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0)
      minute = Number(match[2])
    }
  }
  if (hour > 23 || minute > 59) return { error: 'Due time is invalid.' }
  const base = dateIso ? new Date(dateIso) : new Date()
  if (Number.isNaN(base.getTime())) return { error: 'Due time requires a valid due date.' }
  base.setHours(hour, minute, 0, 0)
  return { iso: base.toISOString() }
}

export function buildSpreadsheetPreview(
  rows: unknown[][],
  mapping: ColumnMapping,
  categories: Category[],
  existingTasks: Task[],
  unknownCategoryPolicy: UnknownCategoryPolicy,
): SpreadsheetRowPreview[] {
  const categoryByName = new Map(categories.map((category) => [normalizeCategoryName(category.name), category]))
  const general = categoryByName.get('general')
  const existingSignatures = new Map(existingTasks.map((task) => [
    `${task.title.trim().toLocaleLowerCase()}|${task.categoryId ?? ''}|${task.dueAt ?? ''}`,
    task.id,
  ]))

  return rows.map((row, index) => {
    const values = {} as Record<SpreadsheetField, string>
    for (const field of ['title', 'description', 'category', 'priority', 'dueDate', 'dueTime', 'status'] as SpreadsheetField[]) {
      const column = mapping[field]
      values[field] = column === undefined ? '' : String(row[column] ?? '').trim()
    }
    const errors: string[] = []
    if (!values.title) errors.push('Title is required.')
    if (values.title.length > 120) errors.push('Title must be 120 characters or fewer.')
    if (values.description.length > 1000) errors.push('Description must be 1000 characters or fewer.')

    const priorityText = values.priority.toLocaleLowerCase()
    const priority: Priority = ['low', 'medium', 'high', 'urgent'].includes(priorityText) ? priorityText as Priority : 'medium'
    if (values.priority && !['low', 'medium', 'high', 'urgent'].includes(priorityText)) errors.push('Priority must be low, medium, high, or urgent.')

    const statusText = values.status.toLocaleLowerCase().replace(/[\s-]+/g, '_')
    const statusMap: Record<string, TaskStatus> = { pending: 'pending', todo: 'pending', open: 'pending', in_progress: 'in_progress', inprogress: 'in_progress', doing: 'in_progress', completed: 'completed', complete: 'completed', done: 'completed' }
    const status: TaskStatus = statusMap[statusText] ?? 'pending'
    if (values.status && !statusMap[statusText]) errors.push('Status must be pending, in_progress, or completed.')

    const rawDate = mapping.dueDate === undefined ? '' : row[mapping.dueDate]
    const rawTime = mapping.dueTime === undefined ? '' : row[mapping.dueTime]
    const dateResult = parseDueDate(rawDate)
    if (dateResult.error) errors.push(dateResult.error)
    const timeResult = parseDueTime(rawTime, dateResult.iso)
    if (timeResult.error) errors.push(timeResult.error)
    let dueAt = dateResult.iso
    if (dueAt && timeResult.iso) dueAt = timeResult.iso
    if (!dueAt && rawTime && mapping.dueTime !== undefined) errors.push('Due time cannot be imported without a valid due date.')

    let categoryId: string | undefined
    if (values.category) {
      const matched = categoryByName.get(normalizeCategoryName(values.category))
      if (matched) categoryId = matched.id
      else if (unknownCategoryPolicy === 'general') categoryId = general?.id ?? 'general'
      else if (unknownCategoryPolicy === 'keep-unmatched') categoryId = undefined
      else categoryId = `__create:${values.category}`
    }

    let task: Task | undefined
    if (!errors.length && values.title) {
      const now = new Date().toISOString()
      task = {
        id: crypto.randomUUID(),
        title: values.title,
        description: values.description || undefined,
        categoryId,
        priority,
        status,
        dueAt,
        createdAt: now,
        updatedAt: now,
        completedAt: status === 'completed' ? now : undefined,
      }
    }

    const duplicateOfId = task ? existingSignatures.get(`${task.title.trim().toLocaleLowerCase()}|${task.categoryId ?? ''}|${task.dueAt ?? ''}`) : undefined
    return { rowNumber: index + 2, values, errors, task, duplicateOfId }
  })
}

function normalizeCategoryName(name: string) {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
}

export function downloadSpreadsheetTemplate() {
  const workbook = XLSX.utils.book_new()
  const rows = [
    ['Task title', 'Description', 'Category', 'Priority', 'Due date', 'Due time', 'Status'],
    ['Prepare customer follow-up', 'Send notes and proposed next steps', 'Work', 'high', '2026-12-23', '15:00', 'pending'],
  ]
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  sheet['!cols'] = [{ wch: 28 }, { wch: 36 }, { wch: 16 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 14 }]
  XLSX.utils.book_append_sheet(workbook, sheet, 'Tasks')
  XLSX.writeFile(workbook, 'tasksprite-task-import-template.xlsx')
}
