import { useState, useSyncExternalStore } from 'react'
import { Bell, RefreshCw, Save } from 'lucide-react'
import { notificationRepository } from '../database/notificationRepository'
import type {
  NotificationOccurrence,
  NotificationPermissionState,
  NotificationRule,
} from '../types/models'
import { createNotificationAdapter } from '../services/notifications/createAdapter'
import { isDesktop } from '../desktop/env'
import { requestNotificationScan } from '../services/notifications/scheduler'
import { RuleExtras } from '../components/notifications/RuleExtras'
import { stickerRepository } from '../database/stickerRepository'
import { useStickers } from '../hooks/useStickers'
import { useNotificationPermission } from '../hooks/useNotificationPermission'
import { getNotificationSnapshot, subscribeToNotifications } from '../services/notifications/notificationStore'

const eventLabels: Record<NotificationRule['eventType'], string> = {
  task_due_soon: 'Task due soon',
  task_overdue: 'Task overdue',
  task_completed: 'Task completed',
  task_missed: 'Task missed',
  daily_summary: 'Daily summary',
  task_rescheduled: 'Task rescheduled',
}

const stateLabels: Record<NotificationOccurrence['state'], string> = {
  pending: 'Pending',
  processing: 'Processing',
  delivered: 'Delivered',
  failed: 'Failed',
  cancelled: 'Cancelled',
  expired: 'Expired',
}

function pendingReason(occurrence: NotificationOccurrence, permission: NotificationPermissionState) {
  if (permission !== 'granted') return 'Waiting for notification permission.'
  if (Date.parse(occurrence.scheduledAt) > Date.now()) return `Scheduled for ${new Date(occurrence.scheduledAt).toLocaleString()}.`
  return 'Waiting for the next check.'
}

const appearanceKeys = ['stickerId', 'sound', 'snoozeMinutes'] as const

function onlyAppearanceChanged(before: NotificationRule, after: NotificationRule) {
  const strip = (rule: NotificationRule) => {
    const copy: Partial<NotificationRule> = { ...rule }
    for (const key of appearanceKeys) delete copy[key]
    return JSON.stringify(Object.entries(copy).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)))
  }
  return strip(before) === strip(after)
}

export function NotificationsPage() {
  const stickers = useStickers()
  const adapter = createNotificationAdapter()
  const snapshot = useSyncExternalStore(subscribeToNotifications, getNotificationSnapshot, getNotificationSnapshot)
  const { permission, requestPermission: askPermission } = useNotificationPermission()
  const [drafts, setDrafts] = useState<Record<string, NotificationRule>>({})
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [success, setSuccess] = useState('')

  const rules = snapshot.rules
  const history = snapshot.history
  const loading = snapshot.status === 'loading'
  const error = snapshot.status === 'error' ? snapshot.error : actionError

  async function requestPermission() {
    try {
      const nextPermission = await askPermission()
      setSuccess(nextPermission === 'granted' ? 'Browser notifications are enabled.' : `Notification permission is ${nextPermission}.`)
      setActionError('')
    } catch (permissionError) {
      setActionError(permissionError instanceof Error ? permissionError.message : 'Notification permission could not be requested.')
    }
  }

  async function sendTest() {
    setActionError('')
    setSuccess('')
    try {
      await adapter.deliver({
        occurrenceKey: `test:${Date.now()}`,
        eventType: 'task_due_soon',
        title: 'TaskSprite test',
        message: 'Desktop notifications are working.',
        scheduledAt: new Date().toISOString(),
      })
      setSuccess(isDesktop ? 'Test sent.' : 'Test sent. If no popup appeared, turn on notifications for your browser in your computer settings and switch off Do Not Disturb.')
    } catch (testError) {
      setActionError(testError instanceof Error ? testError.message : 'The test notification could not be sent.')
    }
  }

  async function previewRule(rule: NotificationRule) {
    setActionError('')
    setSuccess('')
    const fill = (template: string) => template
      .replace(/\{\{\s*taskTitle\s*\}\}/g, 'Sample task')
      .replace(/\{\{\s*dueAt\s*\}\}/g, 'today, 5:00 PM')
      .replace(/\{\{\s*previousDueAt\s*\}\}/g, 'yesterday, 5:00 PM')
      .replace(/\{\{\s*category\s*\}\}/g, 'Work')
      .replace(/\{\{\s*pendingCount\s*\}\}/g, '3')
    try {
      const sticker = rule.stickerId ? await stickerRepository.getById(rule.stickerId) : undefined
      await adapter.deliver({
        occurrenceKey: `preview:${Date.now()}`,
        eventType: rule.eventType,
        title: fill(rule.titleTemplate),
        message: fill(rule.messageTemplate),
        scheduledAt: new Date().toISOString(),
        stickerId: rule.stickerId,
        sticker,
        sound: rule.sound,
      })
    } catch (previewError) {
      setActionError(previewError instanceof Error ? previewError.message : 'The preview could not be shown.')
    }
  }

  async function saveRule(ruleId: string) {
    const draft = drafts[ruleId]
    if (!draft) return
    setBusy(true)
    setActionError('')
    setSuccess('')
    try {
      const saved = rules.find((rule) => rule.id === ruleId)
      if (saved && onlyAppearanceChanged(saved, draft)) {
        await notificationRepository.putRuleAppearance(draft)
      } else {
        await notificationRepository.putRule({ ...draft, updatedAt: new Date().toISOString() })
      }
      requestNotificationScan()
      setSuccess('Notification rule saved.')
    } catch (saveError) {
      setActionError(saveError instanceof Error ? saveError.message : 'Notification rule could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function updateOccurrence(action: 'dismiss' | 'snooze', occurrence: NotificationOccurrence) {
    setActionError('')
    setSuccess('')
    try {
      if (action === 'dismiss') {
        await notificationRepository.dismiss(occurrence.id)
        setSuccess('Notification dismissed.')
      } else {
        const minutes = rules.find((rule) => rule.id === occurrence.ruleId)?.snoozeMinutes ?? 10
        const until = new Date(Date.now() + minutes * 60_000).toISOString()
        await notificationRepository.snooze(occurrence.id, until)
        setSuccess(`Notification snoozed for ${minutes} minutes.`)
      }
      requestNotificationScan()
    } catch (actionError) {
      setActionError(actionError instanceof Error ? actionError.message : 'Notification history could not be updated.')
    }
  }

  const permissionDescription = permission === 'unsupported'
    ? 'This browser does not support desktop notifications.'
    : permission === 'granted'
      ? 'Browser notifications are allowed.'
      : permission === 'denied'
        ? 'Permission was denied. Change this site’s notification permission in your browser settings.'
        : 'Permission is not granted. TaskSprite only asks after you select Enable notifications.'

  return (
    <div className="page narrow">
      <div className="page-header">
        <div><p className="eyebrow">Notification engine</p><h1>Notifications</h1></div>
        <button className="button secondary" onClick={requestNotificationScan}><RefreshCw size={17} />Run check</button>
      </div>
      <section className="settings-section">
        <div className="notification-permission">
          <div className="permission-icon"><Bell size={20} /></div>
          <div className="permission-copy"><strong>{isDesktop ? 'Desktop popups are on' : `Browser permission: ${permission}`}</strong><p>{isDesktop ? 'Reminders open in TaskSprite’s own popup window.' : permissionDescription}</p></div>
          {permission === 'default' && <button className="button primary" onClick={() => void requestPermission()}>Enable notifications</button>}
          {permission === 'granted' && <button className="button secondary" onClick={() => void sendTest()}>Send test notification</button>}
        </div>
        <p className="browser-limit">{isDesktop ? 'Closing the window keeps TaskSprite running in the tray. Quit from the tray icon to stop reminders.' : 'Reminders are evaluated while TaskSprite is open. A browser cannot reliably run the scheduler after it is closed; missed events are reconciled when you reopen the app.'}</p>
      </section>

      {error && <p className="error-text" role="alert">{error}</p>}
      {success && <p className="success-text" role="status">{success}</p>}

      <section className="settings-section">
        <div className="section-title-row"><h2>Notification rules</h2><span>Defaults are provided; multiple rules per event are supported.</span></div>
        {loading ? <p className="muted">Loading notification rules...</p> : (
          <div className="notification-rule-list">
            {rules.map((rule) => {
              const draft = drafts[rule.id] ?? rule
              return (
                <article className="notification-rule-card" key={rule.id}>
                  <div className="rule-card-header">
                    <div><strong>{eventLabels[rule.eventType]}</strong><span>{rule.id}</span></div>
                    <label className="toggle-control"><input type="checkbox" checked={draft.enabled} onChange={(event) => setDrafts((current) => ({ ...current, [rule.id]: { ...draft, enabled: event.target.checked } }))} />Enabled</label>
                  </div>
                  <label className="field">Notification title
                    <input value={draft.titleTemplate} maxLength={120} onChange={(event) => setDrafts((current) => ({ ...current, [rule.id]: { ...draft, titleTemplate: event.target.value } }))} />
                  </label>
                  <label className="field">Message template
                    <textarea rows={2} value={draft.messageTemplate} maxLength={500} onChange={(event) => setDrafts((current) => ({ ...current, [rule.id]: { ...draft, messageTemplate: event.target.value } }))} />
                  </label>
                  {(rule.eventType === 'task_due_soon' || rule.eventType === 'task_overdue' || rule.eventType === 'task_missed') && (
                    <div className="rule-timing-row">
                      {rule.eventType === 'task_due_soon' && <label className="field">Remind before (minutes)
                        <input type="number" min={1} value={draft.dueSoonMinutesBefore ?? 15} onChange={(event) => setDrafts((current) => ({ ...current, [rule.id]: { ...draft, dueSoonMinutesBefore: Number(event.target.value) } }))} />
                      </label>}
                      {rule.eventType === 'task_overdue' && <label className="field">Overdue threshold (minutes)
                        <input type="number" min={0} value={draft.overdueAfterMinutes ?? 0} onChange={(event) => setDrafts((current) => ({ ...current, [rule.id]: { ...draft, overdueAfterMinutes: Number(event.target.value) } }))} />
                      </label>}
                      {rule.eventType === 'task_missed' && <label className="field">Missed threshold (minutes)
                        <input type="number" min={1} value={draft.missedAfterMinutes ?? 1440} onChange={(event) => setDrafts((current) => ({ ...current, [rule.id]: { ...draft, missedAfterMinutes: Number(event.target.value) } }))} />
                      </label>}
                      <label className="field">Repeat interval (minutes)
                        <input type="number" min={1} placeholder="No repeats" value={draft.repeatIntervalMinutes ?? ''} onChange={(event) => setDrafts((current) => ({ ...current, [rule.id]: { ...draft, repeatIntervalMinutes: event.target.value ? Number(event.target.value) : undefined } }))} />
                      </label>
                      <label className="field">Maximum sends
                        <input type="number" min={1} max={100} value={draft.maxRepeatCount ?? 1} onChange={(event) => setDrafts((current) => ({ ...current, [rule.id]: { ...draft, maxRepeatCount: Number(event.target.value) } }))} />
                      </label>
                    </div>
                  )}
                  {rule.eventType === 'daily_summary' && <label className="field">Local delivery time
                    <input type="time" value={draft.dailySummaryLocalTime ?? '09:00'} onChange={(event) => setDrafts((current) => ({ ...current, [rule.id]: { ...draft, dailySummaryLocalTime: event.target.value } }))} />
                  </label>}
                  <RuleExtras draft={draft} stickers={stickers} onChange={(next) => setDrafts((current) => ({ ...current, [rule.id]: next }))} onPreview={() => void previewRule(draft)} />
                  <div className="rule-card-footer">
                    <span>{rule.quietHours ? `Quiet hours ${rule.quietHours.startLocalTime}–${rule.quietHours.endLocalTime}` : 'No quiet hours'}{rule.stickerId ? ' · Sticker selected' : ''}</span>
                    <button className="button secondary" disabled={busy} onClick={() => void saveRule(rule.id)}><Save size={16} />Save rule</button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      <section className="settings-section">
        <div className="section-title-row"><h2>Notification history</h2><span>{history.length} recent records</span></div>
        {history.length ? <div className="notification-history">
          {history.map((occurrence) => (
            <article className="history-item" key={occurrence.id}>
              <div><strong>{occurrence.title}</strong><span>{occurrence.message}</span><small>{new Date(occurrence.createdAt).toLocaleString()}</small>
                {occurrence.state === 'pending' && <small>{pendingReason(occurrence, permission)}</small>}
                {occurrence.lastError && <small className="history-error">{occurrence.lastError}</small>}
              </div>
              <span className={`history-state state-${occurrence.state}`}>{stateLabels[occurrence.state]}</span>
              {(occurrence.state === 'pending' || occurrence.state === 'failed' || occurrence.state === 'delivered') && (
                <div className="history-actions">
                  <button className="text-button" onClick={() => void updateOccurrence('snooze', occurrence)}>Snooze {rules.find((rule) => rule.id === occurrence.ruleId)?.snoozeMinutes ?? 10}m</button>
                  <button className="text-button danger-text" onClick={() => void updateOccurrence('dismiss', occurrence)}>Dismiss</button>
                </div>
              )}
            </article>
          ))}
        </div> : <div className="empty-state"><strong>No notification history yet</strong><p>Enabled rules will appear here as reminders are evaluated.</p></div>}
      </section>
    </div>
  )
}
