import { useMemo, useState } from 'react'
import { Plus, Search, Trash2, Upload } from 'lucide-react'
import type { Category, Priority, Task, TaskStatus } from '../types/models'
import type { SpreadsheetRowPreview } from '../types/models'
import type { DuplicatePolicy } from '../services/spreadsheetImport'
import { SpreadsheetImportModal } from '../components/tasks/SpreadsheetImportModal'
import { useNow } from '../hooks/useNow'
import { formatDueDate, isDueToday, isTaskOverdue } from '../utils/date'

interface Props {
  tasks: Task[]
  categories: Category[]
  timeFormat: '12h' | '24h'
  onCreate: () => void
  onEdit: (task: Task) => void
  onDelete: (task: Task) => void
  onToggleComplete: (task: Task) => void
  onChangeStatus: (task: Task, status: TaskStatus) => void
  onSpreadsheetImport: (previews: SpreadsheetRowPreview[], duplicatePolicy: DuplicatePolicy) => Promise<void>
}

export function TasksPage({ tasks, categories, timeFormat, onCreate, onEdit, onDelete, onToggleComplete, onChangeStatus, onSpreadsheetImport }: Props) {
  const now = useNow()
  const [spreadsheetOpen, setSpreadsheetOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'all' | TaskStatus>('all')
  const [categoryId, setCategoryId] = useState('all')
  const [priority, setPriority] = useState<'all' | Priority>('all')
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'overdue' | 'nodue'>('all')
  const [sort, setSort] = useState<'due' | 'priority' | 'created'>('due')

  const filtered = useMemo(() => {
    const result = tasks.filter((task) => {
      const haystack = `${task.title} ${task.description ?? ''}`.toLowerCase()
      if (search && !haystack.includes(search.toLowerCase())) return false
      if (status !== 'all' && task.status !== status) return false
      if (categoryId !== 'all' && task.categoryId !== categoryId) return false
      if (priority !== 'all' && task.priority !== priority) return false
      if (dateFilter === 'today' && !isDueToday(task.dueAt, now)) return false
      if (dateFilter === 'overdue' && !isTaskOverdue(task, now)) return false
      if (dateFilter === 'nodue' && task.dueAt) return false
      return true
    })
    const rank: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 }
    return [...result].sort((a, b) => {
      if (sort === 'priority') return rank[a.priority] - rank[b.priority]
      if (sort === 'created') return b.createdAt.localeCompare(a.createdAt)
      if (!a.dueAt && !b.dueAt) return b.createdAt.localeCompare(a.createdAt)
      if (!a.dueAt) return 1
      if (!b.dueAt) return -1
      return a.dueAt.localeCompare(b.dueAt)
    })
  }, [tasks, search, status, categoryId, priority, dateFilter, sort, now])

  return (
    <div className="page">
      <div className="page-header"><div><p className="eyebrow">Task list</p><h1>My Tasks</h1></div><div className="page-actions"><button className="button secondary" onClick={() => setSpreadsheetOpen(true)}><Upload size={18} />Import spreadsheet</button><button className="button primary" onClick={onCreate}><Plus size={18} />New task</button></div></div>
      <div className="filters">
        <label className="search-box"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks" /></label>
        <select value={status} onChange={(event) => setStatus(event.target.value as 'all' | TaskStatus)}><option value="all">All statuses</option><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="completed">Completed</option></select>
        <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="all">All categories</option>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select>
        <select value={priority} onChange={(event) => setPriority(event.target.value as 'all' | Priority)}><option value="all">All priorities</option><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>
        <select value={dateFilter} onChange={(event) => setDateFilter(event.target.value as typeof dateFilter)}><option value="all">All dates</option><option value="today">Due today</option><option value="overdue">Overdue</option><option value="nodue">No due date</option></select>
        <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}><option value="due">Due date</option><option value="priority">Priority</option><option value="created">Created date</option></select>
      </div>
      {filtered.length ? <div className="task-table">
        {filtered.map((task) => (
          <div className="task-table-row" key={task.id}>
            <button className={`check-button ${task.status === 'completed' ? 'checked' : ''}`} onClick={() => onToggleComplete(task)} aria-label={task.status === 'completed' ? 'Reopen task' : 'Complete task'} />
            <button className="task-main" onClick={() => onEdit(task)}>
              <strong>{task.title}</strong>
              {task.description && <span>{task.description}</span>}
            </button>
            <span className={`badge priority-${task.priority}`}>{task.priority}</span>
            <span className="task-due">{task.dueAt ? formatDueDate(task.dueAt, timeFormat) : 'No due date'}{isTaskOverdue(task, now) && <b>Overdue</b>}</span>
            <select className="status-select" value={task.status} onChange={(event) => onChangeStatus(task, event.target.value as TaskStatus)} aria-label={`Status for ${task.title}`}>
              <option value="pending">Pending</option><option value="in_progress">In progress</option><option value="completed">Completed</option>
            </select>
            <button className="icon-button danger" onClick={() => onDelete(task)} aria-label={`Delete ${task.title}`}><Trash2 size={17} /></button>
          </div>
        ))}
      </div> : <div className="empty-state large"><strong>No tasks match</strong><p>Try changing filters or create a new task.</p></div>}
      {spreadsheetOpen && <SpreadsheetImportModal categories={categories} existingTasks={tasks} onClose={() => setSpreadsheetOpen(false)} onImport={onSpreadsheetImport} />}
    </div>
  )
}
