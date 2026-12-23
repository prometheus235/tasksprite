import { format, isAfter, isSameDay, isValid, parseISO } from 'date-fns'

export function toLocalInputValue(iso?: string): string {
  if (!iso) return ''
  const date = parseISO(iso)
  if (!isValid(date)) return ''
  const offset = date.getTimezoneOffset()
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16)
}

export function fromLocalInputValue(value: string): string | undefined {
  if (!value) return undefined
  const date = new Date(value)
  return isValid(date) ? date.toISOString() : undefined
}

export function isTaskOverdue(task: {
  dueAt?: string
  status: 'pending' | 'in_progress' | 'completed'
}, now = new Date()): boolean {
  if (!task.dueAt || task.status === 'completed') return false
  const due = parseISO(task.dueAt)
  return isValid(due) && isAfter(now, due)
}

export function formatDueDate(iso: string, timeFormat: '12h' | '24h' = '24h'): string {
  const date = parseISO(iso)
  if (!isValid(date)) return 'Invalid date'
  return format(date, timeFormat === '12h' ? 'MMM d, yyyy · h:mm a' : 'MMM d, yyyy · HH:mm')
}

export function isDueToday(iso: string | undefined, now = new Date()): boolean {
  if (!iso) return false
  const date = parseISO(iso)
  return isValid(date) && isSameDay(date, now)
}

export function calculateDailyCompletion(tasks: Array<{ dueAt?: string; status: 'pending' | 'in_progress' | 'completed' }>, now = new Date()) {
  const dueOnDay = tasks.filter((task) => isDueToday(task.dueAt, now))
  const completed = dueOnDay.filter((task) => task.status === 'completed').length
  return {
    total: dueOnDay.length,
    completed,
    percentage: dueOnDay.length ? Math.round(completed / dueOnDay.length * 100) : 0,
  }
}
