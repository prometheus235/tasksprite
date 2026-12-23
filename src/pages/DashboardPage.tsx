import { useState, type FormEvent } from 'react'
import { ArrowRight, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Category, Task } from '../types/models'
import { useNow } from '../hooks/useNow'
import { calculateDailyCompletion, formatDueDate, isDueToday, isTaskOverdue } from '../utils/date'

interface Props {
  tasks: Task[]
  categories: Category[]
  timeFormat: '12h' | '24h'
  onCreateQuick: (title: string) => void
  onToggleComplete: (task: Task) => void
}

export function DashboardPage({ tasks, categories, timeFormat, onCreateQuick, onToggleComplete }: Props) {
  const now = useNow()
  const [quickTitle, setQuickTitle] = useState('')
  const dueToday = tasks.filter((task) => isDueToday(task.dueAt, now) && task.status !== 'completed')
  const pending = tasks.filter((task) => task.status === 'pending')
  const inProgress = tasks.filter((task) => task.status === 'in_progress')
  const completed = tasks.filter((task) => task.status === 'completed')
  const overdue = tasks.filter((task) => isTaskOverdue(task, now))
  const dailyCompletion = calculateDailyCompletion(tasks, now)
  const completionPercent = dailyCompletion.percentage
  const upcoming = [...tasks]
    .filter((task) => task.status !== 'completed' && task.dueAt)
    .sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''))
    .slice(0, 8)

  function quickAdd(event: FormEvent) {
    event.preventDefault()
    if (!quickTitle.trim()) return
    onCreateQuick(quickTitle.trim())
    setQuickTitle('')
  }

  const stats = [
    ['Due today', dueToday.length],
    ['Pending', pending.length],
    ['In progress', inProgress.length],
    ['Completed', completed.length],
    ['Overdue', overdue.length],
  ]

  return (
    <div className="page">
      <div className="page-header">
        <div><p className="eyebrow">Today</p><h1>Good to have you here</h1></div>
        <form className="quick-add" onSubmit={quickAdd}>
          <Plus size={18} />
          <input value={quickTitle} onChange={(event) => setQuickTitle(event.target.value)} placeholder="Quick add a task..." aria-label="Quick add task" />
          <button type="submit" aria-label="Add task"><ArrowRight size={17} /></button>
        </form>
      </div>
      <div className="stat-grid">
        {stats.map(([label, value], index) => (
          <div className={`stat-card ${index === 4 ? 'danger' : ''}`} key={String(label)}>
            <span>{label}</span><strong>{value}</strong>
          </div>
        ))}
      </div>
      <section className="dashboard-grid">
        <div className="panel">
          <div className="panel-header"><div><p className="eyebrow">Selected day</p><h2>Today's progress</h2></div><strong>{completionPercent}%</strong></div>
          <div className="progress-track"><div style={{ width: `${completionPercent}%` }} /></div>
          <p className="muted">{completed.length} completed overall</p>
        </div>
        <div className="panel">
          <div className="panel-header"><div><p className="eyebrow">Schedule</p><h2>Upcoming tasks</h2></div><Link className="text-link" to="/tasks">View all</Link></div>
          {upcoming.length ? <div className="task-list compact">
            {upcoming.map((task) => (
              <div className="task-row" key={task.id}>
                <button className={`check-button ${task.status === 'completed' ? 'checked' : ''}`} onClick={() => onToggleComplete(task)} aria-label={task.status === 'completed' ? 'Reopen task' : 'Complete task'} />
                <div className="task-copy"><strong>{task.title}</strong><span>{task.dueAt ? formatDueDate(task.dueAt, timeFormat) : 'No due date'} · {categories.find((category) => category.id === task.categoryId)?.name ?? 'Uncategorized'}</span></div>
                {isTaskOverdue(task, now) && <span className="badge overdue">Overdue</span>}
              </div>
            ))}
          </div> : <div className="empty-state"><strong>No upcoming tasks</strong><p>Add a due date to see tasks here.</p></div>}
        </div>
      </section>
    </div>
  )
}
