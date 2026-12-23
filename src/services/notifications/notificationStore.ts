import { liveQuery } from 'dexie'
import { notificationRepository } from '../../database/notificationRepository'
import type { NotificationOccurrence, NotificationRule } from '../../types/models'

export type NotificationStoreSnapshot =
  | { status: 'loading'; rules: NotificationRule[]; history: NotificationOccurrence[] }
  | { status: 'ready'; rules: NotificationRule[]; history: NotificationOccurrence[] }
  | { status: 'error'; rules: NotificationRule[]; history: NotificationOccurrence[]; error: string }

let snapshot: NotificationStoreSnapshot = { status: 'loading', rules: [], history: [] }
let stopQuery: (() => void) | undefined
const listeners = new Set<() => void>()

function emit(next: NotificationStoreSnapshot) {
  snapshot = next
  for (const listener of listeners) listener()
}

function startQuery() {
  if (stopQuery) return
  const subscription = liveQuery(async () => Promise.all([
    notificationRepository.getRules(),
    notificationRepository.getOccurrences(),
  ])).subscribe({
    next: ([rules, history]) => emit({ status: 'ready', rules, history }),
    error: (error: unknown) => emit({
      status: 'error',
      rules: snapshot.rules,
      history: snapshot.history,
      error: error instanceof Error ? error.message : 'Notification data could not be loaded.',
    }),
  })
  stopQuery = () => subscription.unsubscribe()
}

export function subscribeToNotifications(listener: () => void): () => void {
  listeners.add(listener)
  startQuery()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stopQuery?.()
      stopQuery = undefined
    }
  }
}

export function getNotificationSnapshot(): NotificationStoreSnapshot {
  return snapshot
}
