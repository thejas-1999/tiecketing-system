import { useState } from 'react'
import type { PersonBrief } from '../../types'

const SEARCH_FROM = 8 // a short list doesn't need a search box

// Tick one or more people
export default function PeoplePicker({ people, selected, onChange, error }: {
  people: PersonBrief[]
  selected: number[]
  onChange: (ids: number[]) => void
  error?: string
}) {
  const [search, setSearch] = useState('')
  const text = search.trim().toLowerCase()
  const shown = people.filter((p) => `${p.name} ${p.position ?? ''}`.toLowerCase().includes(text))
  const allShown = shown.length > 0 && shown.every((p) => selected.includes(p.id))

  const toggle = (id: number) => onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id])
  const toggleShown = () => {
    const ids = shown.map((p) => p.id)
    onChange(allShown ? selected.filter((s) => !ids.includes(s)) : [...new Set([...selected, ...ids])])
  }

  return (
    <fieldset aria-describedby={error ? 'task-people-error' : undefined}>
      <legend className="mb-1.5 block text-sm font-medium text-slate-900">Assign to</legend>
      <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500">
        <span aria-live="polite">{selected.length === 0 ? 'Tick one or more people' : `${selected.length} ${selected.length === 1 ? 'person' : 'people'} chosen`}</span>
        {shown.length > 1 && (
          <button type="button" className="font-medium text-indigo-600 hover:text-indigo-500" onClick={toggleShown}>
            {allShown ? 'Clear all' : 'Select all'}
          </button>
        )}
      </div>
      {people.length >= SEARCH_FROM && (
        <input
          type="search" aria-label="Search people" placeholder="Search people…" value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} // don't create the task by accident
          className="mb-1.5 block w-full rounded-lg border-0 px-3 py-2 text-sm shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600"
        />
      )}
      <div className={`max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg ring-1 ring-inset ${error ? 'ring-rose-400' : 'ring-slate-300'}`}>
        {shown.map((p) => (
          <label key={p.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-slate-50">
            <input type="checkbox" className="size-4 shrink-0 accent-indigo-600" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />
            <span className="min-w-0 truncate text-slate-900">{p.name}{p.position && <span className="text-slate-500"> — {p.position}</span>}</span>
          </label>
        ))}
        {shown.length === 0 && <p className="px-3 py-2 text-sm text-slate-500">{people.length ? 'Nobody matches that search' : 'Nobody to choose yet'}</p>}
      </div>
      {error && <p id="task-people-error" className="mt-1 text-xs text-rose-600">{error}</p>}
      {selected.length > 1 && (
        <p className="mt-1.5 text-xs text-slate-500">Each person gets their own copy and marks it complete themselves.</p>
      )}
    </fieldset>
  )
}
