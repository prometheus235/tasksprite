import { useEffect, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import type { Category, Priority, Task, TaskStatus } from '../../types/models'
import { fromLocalInputValue, toLocalInputValue } from '../../utils/date'

interface TaskModalProps {
  task?: Task
  categories: Category[]
  onClose: () => void
  onSave: (task: Omit<Task, 'id' | 'createdAt' | 'updatedAt'> & Partial<Pick<Task, 'id' | 'createdAt'>>) => void
}

export function TaskModal({ task, categories, onClose, onSave }: TaskModalProps) {
  const [title, setTitle] = useState(task?.title ?? '')
  const [description, setDescription] = useState(task?.description ?? '')
  const [categoryId, setCategoryId] = useState(task?.categoryId ?? 'general')
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'medium')
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? 'pending')
  const [dueAt, setDueAt] = useState(toLocalInputValue(task?.dueAt))

  useEffect(() => {
    const handler = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  function submitForm(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return
    const now = new Date().toISOString()
    onSave({
      id: task?.id,
      createdAt: task?.createdAt,
      title: title.trim(),
      description: description.trim() || undefined,
      categoryId: categoryId || undefined,
      priority,
      status,
      dueAt: fromLocalInputValue(dueAt),
      completedAt: status === 'completed' ? (task?.completedAt ?? now) : undefined,
    })
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="task-modal-title">
        <div className="modal-header">
          <h2 id="task-modal-title">{task ? 'Edit task' : 'Create task'}</h2>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <form onSubmit={submitForm} className="form-grid">
          <label className="field">Title
            <input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={120} placeholder="What needs to be done?" />
          </label>
          <label className="field">Description
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1000} rows={3} placeholder="Optional details" />
          </label>
          <div className="form-row">
            <label className="field">Category
              <select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
                <option value="">Uncategorized</option>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>
            <label className="field">Priority
              <select value={priority} onChange={(event) => setPriority(event.target.value as Priority)}>
                <option value="low">Low</option><option value="medium">Medium</option>
                <option value="high">High</option><option value="urgent">Urgent</option>
              </select>
            </label>
          </div>
          <div className="form-row">
            <label className="field">Status
              <select value={status} onChange={(event) => setStatus(event.target.value as TaskStatus)}>
                <option value="pending">Pending</option><option value="in_progress">In progress</option>
                <option value="completed">Completed</option>
              </select>
            </label>
            <label className="field">Due date and time
              <input type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} />
            </label>
          </div>
          <div className="modal-actions">
            <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="button primary" disabled={!title.trim()}>{task ? 'Save changes' : 'Create task'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
