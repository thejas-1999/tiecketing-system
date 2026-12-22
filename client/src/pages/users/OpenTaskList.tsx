import { useState } from 'react'
import { formatDateTime } from '../../lib/format'
import { cx } from '../../lib/styles'
import type { OpenTask } from '../../types'
import { OverdueBadge, PriorityBadge, StatusBadge } from '../tasks/TaskBadges'

// A person's unfinished tasks — optionally with checkboxes (for "Move open tasks")
export default function OpenTaskList({ tasks, selected, onToggle }: {
  tasks: OpenTask[]
  selected?: Set<number>
  onToggle?: (id: number) => void
}) {
  const [now] = useState(() => new Date().toISOString()) // read the clock once, not on every render
  return (
    <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg ring-1 ring-slate-200">
      {tasks.map((t) => {
        const overdue = t.deadline < now
        const body = (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-900">{t.title}</span>
              <span className={cx('block text-xs', overdue ? 'text-rose-600' : 'text-slate-500')}>Due {formatDateTime(t.deadline)}</span>
            </span>
            <span className="flex shrink-0 flex-wrap justify-end gap-1">
              {overdue ? <OverdueBadge /> : <StatusBadge status={t.status} />}
              <PriorityBadge priority={t.priority} />
            </span>
          </>
        )
        return (
          <li key={t.id}>
            {onToggle ? (
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-slate-50">
                <input
                  type="checkbox" className="size-4 shrink-0 rounded border-slate-300 text-indigo-600"
                  checked={selected?.has(t.id) ?? false} onChange={() => onToggle(t.id)}
                />
                {body}
              </label>
            ) : (
              <div className="flex items-center gap-3 px-3 py-2">{body}</div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
