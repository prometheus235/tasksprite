import { format, isSameDay } from 'date-fns'
import type {
  NotificationEventType,
  NotificationOccurrence,
  NotificationRule,
  Task,
} from '../../types/models'
import { formatDueDate } from '../../utils/date'

const MAX_COMPLETION_CATCH_UP_MS = 24 * 60 * 60_000

interface TemplateContext {
  taskTitle?: string
  dueAt?: string
  previousDueAt?: string
  category?: string
  pendingCount?: number
}

function renderTemplate(template: string, context: TemplateContext): string {
  const values: Record<string, string> = {
    taskTitle: context.taskTitle ?? 'Task',
    dueAt: context.dueAt ?? 'No due date',
    previousDueAt: context.previousDueAt ?? 'No previous due date',
    category: context.category ?? 'Uncategorized',
    pendingCount: String(context.pendingCount ?? 0),
  }
  return template.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (placeholder, key: string) => values[key] ?? placeholder)
}

function applyQuietHours(date: Date, rule: NotificationRule): Date {
  const quietHours = rule.quietHours
  if (!quietHours) return date
  const [startHour, startMinute] = quietHours.startLocalTime.split(':').map(Number)
  const [endHour, endMinute] = quietHours.endLocalTime.split(':').map(Number)
  const start = startHour * 60 + startMinute
  const end = endHour * 60 + endMinute
  const current = date.getHours() * 60 + date.getMinutes()
  const inQuietHours = start < end
    ? current >= start && current < end
    : current >= start || current < end
  if (!inQuietHours) return date
  const next = new Date(date)
  next.setHours(endHour, endMinute, 0, 0)
  if (start >= end && current >= start) next.setDate(next.getDate() + 1)
  return next
}

function repeatSlot(rule: NotificationRule, baseAt: number, nowAt: number): { index: number; scheduledAt: Date } | undefined {
  if (nowAt < baseAt) return undefined
  const interval = rule.repeatIntervalMinutes
  const maxCount = rule.maxRepeatCount ?? 1
  const index = interval ? Math.floor((nowAt - baseAt) / (interval * 60_000)) : 0
  if (index >= maxCount) return undefined
  return {
    index,
    scheduledAt: new Date(baseAt + index * (interval ?? 0) * 60_000),
  }
}

function createOccurrence(
  rule: NotificationRule,
  eventType: NotificationEventType,
  occurrenceKey: string,
  scheduledAt: Date,
  now: Date,
  context: TemplateContext,
  task?: Task,
): NotificationOccurrence {
  const deliverAt = applyQuietHours(scheduledAt, rule)
  const nowIso = now.toISOString()
  return {
    id: crypto.randomUUID(),
    occurrenceKey,
    ruleId: rule.id,
    eventType,
    taskId: task?.id,
    taskDueAt: task?.dueAt,
    title: renderTemplate(rule.titleTemplate, context),
    message: renderTemplate(rule.messageTemplate, context),
    stickerId: rule.stickerId,
    scheduledAt: deliverAt.toISOString(),
    state: 'pending',
    attemptCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  }
}

function localDaySummaryOccurrence(tasks: Task[], rule: NotificationRule, now: Date): NotificationOccurrence | undefined {
  const [hour, minute] = (rule.dailySummaryLocalTime ?? '09:00').split(':').map(Number)
  const scheduledAt = new Date(now)
  scheduledAt.setHours(hour, minute, 0, 0)
  if (now < scheduledAt) return undefined
  const localDayKey = format(now, 'yyyy-MM-dd')
  const pendingCount = tasks.filter((task) =>
    task.status !== 'completed' && !!task.dueAt && isSameDay(new Date(task.dueAt), now)
  ).length
  return createOccurrence(
    rule,
    'daily_summary',
    `daily:${rule.id}:${rule.updatedAt}:${localDayKey}`,
    scheduledAt,
    now,
    { pendingCount },
  )
}

export function evaluateNotificationOccurrences(
  tasks: Task[],
  rules: NotificationRule[],
  now = new Date(),
  categoryNames = new Map<string, string>(),
): NotificationOccurrence[] {
  const occurrences: NotificationOccurrence[] = []
  for (const rule of rules) {
    if (!rule.enabled) continue
    if (rule.eventType === 'daily_summary') {
      const occurrence = localDaySummaryOccurrence(tasks, rule, now)
      if (occurrence) occurrences.push(occurrence)
      continue
    }

    for (const task of tasks) {
      const dueAt = task.dueAt ? new Date(task.dueAt) : undefined
      const completedAt = task.completedAt ? new Date(task.completedAt) : undefined
      const context = {
        taskTitle: task.title,
        dueAt: dueAt ? formatDueDate(dueAt.toISOString()) : undefined,
        category: task.categoryId ? categoryNames.get(task.categoryId) : undefined,
      }

      if (rule.eventType === 'task_completed') {
        if (task.status !== 'completed' || !completedAt || Number.isNaN(completedAt.getTime())) continue
        if (now.getTime() - completedAt.getTime() > MAX_COMPLETION_CATCH_UP_MS) continue
        const slot = repeatSlot(rule, completedAt.getTime(), now.getTime())
        if (!slot) continue
        occurrences.push(createOccurrence(
          rule,
          rule.eventType,
          `task:${task.id}:${rule.id}:${rule.updatedAt}:completed:${completedAt.toISOString()}:slot:${slot.index}`,
          slot.scheduledAt,
          now,
          context,
          task,
        ))
        continue
      }

      if (!dueAt || Number.isNaN(dueAt.getTime()) || task.status === 'completed') continue
      let baseAt: number | undefined
      if (rule.eventType === 'task_due_soon') {
        baseAt = dueAt.getTime() - (rule.dueSoonMinutesBefore ?? 15) * 60_000
        if (now.getTime() >= dueAt.getTime()) continue
      } else if (rule.eventType === 'task_overdue') {
        baseAt = dueAt.getTime() + (rule.overdueAfterMinutes ?? 0) * 60_000
      } else if (rule.eventType === 'task_missed') {
        baseAt = dueAt.getTime() + (rule.missedAfterMinutes ?? 24 * 60) * 60_000
      }
      if (baseAt === undefined) continue
      const slot = repeatSlot(rule, baseAt, now.getTime())
      if (!slot) continue
      const eventKey = `task:${task.id}:${rule.id}:${rule.updatedAt}:${rule.eventType}:${dueAt.toISOString()}:slot:${slot.index}`
      occurrences.push(createOccurrence(rule, rule.eventType, eventKey, slot.scheduledAt, now, context, task))
    }
  }
  return occurrences
}

export function buildRescheduledOccurrences(
  previousTask: Task,
  updatedTask: Task,
  rules: NotificationRule[],
  now = new Date(),
  categoryNames = new Map<string, string>(),
): NotificationOccurrence[] {
  if (previousTask.dueAt === updatedTask.dueAt || updatedTask.status === 'completed') return []
  const previousDueAt = previousTask.dueAt ? formatDueDate(previousTask.dueAt) : undefined
  const dueAt = updatedTask.dueAt ? formatDueDate(updatedTask.dueAt) : undefined
  return rules
    .filter((rule) => rule.enabled && rule.eventType === 'task_rescheduled')
    .map((rule) => createOccurrence(
      rule,
      'task_rescheduled',
      `task:${updatedTask.id}:${rule.id}:${rule.updatedAt}:rescheduled:${previousTask.dueAt ?? 'none'}:${updatedTask.dueAt ?? 'none'}`,
      now,
      now,
      {
        taskTitle: updatedTask.title,
        previousDueAt,
        dueAt,
        category: updatedTask.categoryId ? categoryNames.get(updatedTask.categoryId) : undefined,
      },
      updatedTask,
    ))
}
