import { useState } from 'react'
import { UsersIcon } from '../../components/icons'
import { Alert, Card, EmptyState, PageLoader } from '../../components/ui'
import { cx } from '../../lib/styles'
import { buildTree } from '../../lib/userRules'
import type { TreeNode } from '../../lib/userRules'
import type { User } from '../../types'
import { Avatar, RoleBadge } from './UserBits'

// The "Organisation" tab: who is below whom, any number of levels.
// Admin: the whole office · Manager: themselves and everyone below them.
export default function OrgTree({ me, users, error, loading, onRetry, onOpen }: {
  me: User
  users: User[] | null
  error: string | null
  loading: boolean
  onRetry: () => void
  onOpen: (id: number) => void
}) {
  if (error && !users) return <Alert>{error} <button className="ml-2 font-semibold underline" onClick={onRetry}>Try again</button></Alert>
  if (!users) return loading ? <PageLoader label="Loading the organisation…" /> : null
  const root = buildTree(me, users)
  if (root.children.length === 0) {
    return <Card><EmptyState icon={<UsersIcon />} title="Nobody below you yet" description="People appear here once they report to someone." /></Card>
  }
  return (
    <div className="overflow-x-auto rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <ul aria-label="Organisation">
        <Branch node={root} me={me} onOpen={onOpen} />
      </ul>
    </div>
  )
}

function Branch({ node, me, onOpen }: { node: TreeNode; me: User; onOpen: (id: number) => void }) {
  const [open, setOpen] = useState(true)
  const { user, children, below } = node
  const self = user.id === me.id
  const details = (
    <>
      <Avatar user={user} />
      <span className="min-w-0">
        <span className="block font-medium text-slate-900">{user.name}{self && <span className="font-normal text-slate-500"> (you)</span>}</span>
        <span className="block text-xs text-slate-500">{user.position || '—'}{below > 0 && ` · ${below} below`}</span>
      </span>
      <RoleBadge role={user.role} />
    </>
  )
  return (
    <li>
      <div className="flex items-center gap-1 whitespace-nowrap py-1">
        {children.length > 0 ? (
          <button
            onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} the people below ${user.name}`}
            className="grid size-7 shrink-0 place-items-center rounded text-slate-500 hover:bg-slate-100"
          >
            <span aria-hidden="true" className={cx('transition-transform', open && 'rotate-90')}>›</span>
          </button>
        ) : <span className="size-7 shrink-0" />}
        {self
          ? <div className="flex items-center gap-3 px-2 py-1">{details}</div>
          : <button onClick={() => onOpen(user.id)} className="flex items-center gap-3 rounded-lg px-2 py-1 text-left hover:bg-slate-50">{details}</button>}
      </div>
      {open && children.length > 0 && (
        <ul className="ml-3.5 border-l border-slate-200 pl-4">
          {children.map((c) => <Branch key={c.user.id} node={c} me={me} onOpen={onOpen} />)}
        </ul>
      )}
    </li>
  )
}
