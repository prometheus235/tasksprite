import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import type { Category, Task } from '../types/models'

interface Props {
  categories: Category[]
  tasks: Task[]
  onCreate: (name: string) => void
  onRename: (category: Category, name: string) => void
  onDelete: (category: Category) => void
}

export function CategoriesPage({ categories, tasks, onCreate, onRename, onDelete }: Props) {
  const [name, setName] = useState('')
  const [editingId, setEditingId] = useState<string>()
  const [editingName, setEditingName] = useState('')

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    onCreate(name.trim())
    setName('')
  }

  function saveRename(category: Category) {
    if (!editingName.trim()) return
    onRename(category, editingName.trim())
    setEditingId(undefined)
  }

  return (
    <div className="page narrow">
      <div className="page-header"><div><p className="eyebrow">Organization</p><h1>Categories</h1></div></div>
      <form className="inline-form" onSubmit={submit}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New category name" aria-label="New category name" />
        <button className="button primary" type="submit"><Plus size={17} />Add category</button>
      </form>
      <div className="category-grid">
        {categories.map((category) => (
          <div className="category-card" key={category.id}>
            {editingId === category.id ? (
              <input className="category-edit" value={editingName} onChange={(event) => setEditingName(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && saveRename(category)} autoFocus />
            ) : <strong>{category.name}</strong>}
            <span>{tasks.filter((task) => task.categoryId === category.id).length} tasks</span>
            <div className="category-actions">
              {editingId === category.id ? (
                <button className="text-button" onClick={() => saveRename(category)}>Save</button>
              ) : <button className="icon-button" onClick={() => { setEditingId(category.id); setEditingName(category.name) }} aria-label={`Rename ${category.name}`}><Pencil size={16} /></button>}
              {category.id !== 'general' && <button className="icon-button danger" onClick={() => onDelete(category)} aria-label={`Delete ${category.name}`}><Trash2 size={16} /></button>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
