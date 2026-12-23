import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '../../auth/useAuth'
import { UsersIcon } from '../../components/icons'
import { ConfirmDialog } from '../../components/Modal'
import { Alert, Button, Card, EmptyState, PageHeader, PageLoader, SelectField } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { cx } from '../../lib/styles'
import { useToast } from '../../lib/toast'
import { useApi } from '../../lib/useApi'
import { canManagePeople, userActions } from '../../lib/userRules'
import type { JobRole, User } from '../../types'
import DeactivateModal from './DeactivateModal'
import MoveTasksModal from './MoveTasksModal'
import ResetPasswordModal from './ResetPasswordModal'
import { ActiveBadge, Avatar, RoleBadge } from './UserBits'
import UserDetailModal from './UserDetailModal'
import type { UserDialog } from './UserDetailModal'
import UserFormModal from './UserFormModal'
import AvailabilityList from './AvailabilityList'
import OrgTree from './OrgTree'
import RolesModal from './RolesModal'

const TABS = [
  { key: 'active', label: 'Active' },
  { key: 'tree', label: 'Organisation' },
  { key: 'free', label: 'No tasks' },
  { key: 'pending', label: 'Waiting for approval' },
  { key: 'inactive', label: 'Deactivated' },
  { key: 'all', label: 'All' },
] as const
type TabKey = (typeof TABS)[number]['key']
const SEARCH_DELAY_MS = 300

export default function UsersPage() {
  const { user: me } = useAuth() as { user: User }
  const toast = useToast()
  const isAdmin = me.role === 'admin'
  const [params, setParams] = useSearchParams()

  // ---- Filters in the URL ----
  const tab = (TABS.some((t) => t.key === params.get('show')) ? params.get('show') : 'active') as TabKey
  const jobRoleId = params.get('role') || '' // one of the admin's own roles
  const managerId = params.get('managerId') || ''
  const search = params.get('search') || ''
  function updateParams(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setParams(next, { replace: true })
  }

  const [searchInput, setSearchInput] = useState(search)
  const timer = useRef<number | undefined>(undefined)
  function onSearch(value: string) {
    setSearchInput(value)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => updateParams({ search: value.trim() || null }), SEARCH_DELAY_MS)
  }

  const query = new URLSearchParams()
  if (tab === 'active' || tab === 'inactive') query.set('active', String(tab === 'active'))
  if (tab === 'pending') query.set('pending', 'true')
  if (jobRoleId) query.set('jobRoleId', jobRoleId)
  if (managerId) query.set('managerId', managerId)
  if (search) query.set('search', search)
  // The tree ignores the filters: with some people missing, others would lose their boss
  const { data, error, loading, reload } = useApi<{ users: User[] }>(tab === 'free' ? null : tab === 'tree' ? '/users?active=true' : `/users?${query}`)

  // Managers, for the admin's "Reports to" dropdown and filter
  const managersApi = useApi<{ users: User[] }>(isAdmin ? '/users?role=manager' : null)
  const allManagers = managersApi.data?.users ?? []
  const activeManagers = allManagers.filter((m) => m.isActive)
  // The role names, for the form, the filter and the Roles window
  const rolesApi = useApi<{ roles: JobRole[] }>('/roles')
  const roles = rolesApi.data?.roles ?? []
  // Requests waiting for the admin (managers' new team members)
  const pendingApi = useApi<{ users: User[] }>('/users?pending=true')
  const pendingCount = pendingApi.data?.users.length ?? 0
  const reloadAll = () => { reload(); pendingApi.reload(); rolesApi.reload(); if (isAdmin) managersApi.reload() }

  // ---- Dialogs ----
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [dialog, setDialog] = useState<{ kind: UserDialog | 'create' | 'roles'; user?: User } | null>(null)
  const [reactivating, setReactivating] = useState(false)
  const [deciding, setDeciding] = useState(false)

  const users = data?.users ?? []
  const selected = users.find((u) => u.id === selectedId) ?? null
  const filtersActive = tab !== 'active' || jobRoleId || managerId || search

  function onAction(kind: UserDialog) {
    if (!selected) return
    setSelectedId(null)
    if (kind === 'approve') { decide(selected, 'approve'); return }
    setDialog({ kind, user: selected })
  }

  // Admin: approve or decline someone a manager added
  async function decide(u: User, action: 'approve' | 'reject') {
    setDeciding(true)
    try {
      const res = await api.post<{ message: string }>(`/users/${u.id}/${action}`)
      toast.show(res.message)
      reloadAll()
      setDialog(null)
    } catch (err) {
      toast.show(errorMessage(err), 'error')
    } finally {
      setDeciding(false)
    }
  }

  async function reactivate(u: User) {
    setReactivating(true)
    try {
      await api.patch(`/users/${u.id}`, { isActive: true })
      toast.show(`${u.name} can log in again.`)
      reloadAll()
      setDialog(null)
    } catch (err) {
      toast.show(errorMessage(err), 'error')
    } finally {
      setReactivating(false)
    }
  }

  const close = () => setDialog(null)
  const d = dialog

  return (
    <>
      <PageHeader
        title={isAdmin ? 'Users' : 'My team'}
        description={isAdmin ? 'Everyone who can log in, their roles and who they report to.' : 'Everyone below you, at every level.'}
        actions={canManagePeople(me) && (
          <div className="flex gap-2">
            {isAdmin && <Button variant="secondary" onClick={() => setDialog({ kind: 'roles' })}>Roles</Button>}
            <Button onClick={() => setDialog({ kind: 'create' })}>{isAdmin ? '+ Add person' : '+ Add team member'}</Button>
          </div>
        )}
      />

      {isAdmin && pendingCount > 0 && tab !== 'pending' && (
        <div className="mb-4">
          <Alert tone="amber">
            <strong>{pendingCount} {pendingCount === 1 ? 'person is' : 'people are'} waiting for your approval.</strong>{' '}
            Managers asked to add them to their teams.
            <button className="ml-2 font-semibold underline" onClick={() => updateParams({ show: 'pending' })}>Review</button>
          </Alert>
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <nav className="flex w-max max-w-full gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1" aria-label="Filter by status">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => updateParams({ show: t.key === 'active' ? null : t.key })}
              aria-pressed={tab === t.key}
              className={cx('whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition', tab === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
            >
              {t.label}
              {t.key === 'pending' && pendingCount > 0 && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-xs text-amber-800">{pendingCount}</span>}
            </button>
          ))}
        </nav>
        {tab !== 'tree' && <div className={cx('grid flex-1 gap-3', isAdmin && 'sm:grid-cols-[1fr_auto_auto]')}>
          <div>
            <label htmlFor="user-search" className="sr-only">Search people</label>
            <input
              id="user-search" type="search" value={searchInput} onChange={(e) => onSearch(e.target.value)} placeholder="Search by name or email…"
              className="block w-full rounded-lg border-0 px-3 py-2 text-sm shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600"
            />
          </div>
          {isAdmin && (
            <>
              <SelectField id="filter-role" aria-label="Role" value={jobRoleId} onChange={(e) => updateParams({ role: e.target.value || null })}>
                <option value="">All roles</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </SelectField>
              <SelectField id="filter-manager" aria-label="Team" value={managerId} onChange={(e) => updateParams({ managerId: e.target.value || null })}>
                <option value="">All teams</option>
                {allManagers.map((m) => <option key={m.id} value={m.id}>{m.name}'s team{m.isActive ? '' : ' (inactive)'}</option>)}
              </SelectField>
            </>
          )}
        </div>}
      </div>

      {tab === 'tree' ? (
        <OrgTree me={me} users={data?.users ?? null} error={error} loading={loading} onRetry={reload} onOpen={setSelectedId} />
      ) : tab === 'free' ? (
        <AvailabilityList me={me} jobRoleId={jobRoleId} managerId={managerId} search={search} />
      ) : (
      <>
      {error && <div className="mb-4"><Alert>{error} <button className="ml-2 font-semibold underline" onClick={reload}>Try again</button></Alert></div>}

      {loading && !data ? (
        <PageLoader label="Loading people…" />
      ) : users.length === 0 ? (
        <Card>
          <EmptyState
            icon={<UsersIcon />}
            title={tab === 'pending' ? 'No requests waiting' : filtersActive ? 'Nobody matches these filters' : isAdmin ? 'No people yet' : 'Nobody is in your team yet'}
            description={tab === 'pending' ? (isAdmin ? 'When a manager adds someone to their team, it shows up here for you to approve.' : "People you add wait here until the admin approves them.") : filtersActive ? 'Try another tab or clear the search.' : canManagePeople(me) ? 'Add someone with the button above.' : 'The admin or your manager adds people to your team.'}
          />
        </Card>
      ) : (
        <>
          <p className="mb-2 text-xs text-slate-500">{users.length} {users.length === 1 ? 'person' : 'people'}{loading && ' · updating…'}</p>

          {/* Phones: cards */}
          <ul className="space-y-3 md:hidden">
            {users.map((u) => (
              <li key={u.id}>
                <button onClick={() => setSelectedId(u.id)} className={cx('flex w-full items-center gap-3 rounded-xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200', !u.isActive && 'opacity-75')}>
                  <Avatar user={u} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-900">{u.name}{u.id === me.id && <span className="font-normal text-slate-500"> (you)</span>}</span>
                    <span className="block truncate text-xs text-slate-500">{u.role === 'admin' ? u.email : `Reports to ${u.reportsTo?.name ?? 'Admin'}`}</span>
                    <span className="mt-1.5 flex flex-wrap gap-1.5"><RoleBadge user={u} />{!u.isActive && <ActiveBadge active={false} pending={u.isApproved === false} />}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {/* Tablet / desktop: table */}
          <div className="hidden overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200 md:block">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Person</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Reports to</th>
                  <th className="px-4 py-3">Status</th>
                  {canManagePeople(me) && <th className="px-4 py-3"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className={cx('cursor-pointer hover:bg-slate-50', !u.isActive && 'text-slate-400')} onClick={() => setSelectedId(u.id)}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar user={u} />
                        <div className="min-w-0">
                          <p className={cx('truncate font-medium', u.isActive ? 'text-slate-900' : 'text-slate-500')}>{u.name}{u.id === me.id && <span className="font-normal text-slate-500"> (you)</span>}</p>
                          <p className="truncate text-xs text-slate-500">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3"><RoleBadge user={u} /></td>
                    <td className="px-4 py-3 text-slate-700">{u.role === 'admin' ? '—' : (u.reportsTo?.name ?? 'Admin')}</td>
                    <td className="px-4 py-3"><ActiveBadge active={u.isActive} pending={u.isApproved === false} /></td>
                    {canManagePeople(me) && (
                      <td className="px-4 py-3 text-right">
                        {userActions(me, u).edit && (
                          <Button variant="secondary" className="py-1.5" aria-label={`Edit ${u.name}`} onClick={(e) => { e.stopPropagation(); setDialog({ kind: 'edit', user: u }) }}>Edit</Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      </>
      )}

      {selected && <UserDetailModal me={me} user={selected} onClose={() => setSelectedId(null)} onAction={onAction} />}

      {d?.kind === 'create' && <UserFormModal me={me} managers={activeManagers} roles={roles} onClose={close} onSaved={reloadAll} />}
      {d?.kind === 'edit' && d.user && <UserFormModal me={me} user={d.user} managers={activeManagers} roles={roles} onClose={close} onSaved={reloadAll} />}
      {d?.kind === 'roles' && <RolesModal roles={roles} onClose={close} onChanged={reloadAll} />}
      {d?.kind === 'reset' && d.user && <ResetPasswordModal user={d.user} onClose={close} />}
      {d?.kind === 'move' && d.user && <MoveTasksModal user={d.user} onClose={close} onDone={reloadAll} />}
      {d?.kind === 'deactivate' && d.user && <DeactivateModal user={d.user} onClose={close} onDone={reloadAll} />}
      <ConfirmDialog
        open={d?.kind === 'reject'}
        title={`Decline ${d?.user?.name ?? ''}?`}
        message={<>The request is removed and {d?.user?.reportsTo?.name ?? 'the manager'} is told. They can ask again later.</>}
        confirmLabel="Decline"
        loading={deciding}
        onCancel={close}
        onConfirm={() => d?.user && decide(d.user, 'reject')}
      />
      <ConfirmDialog
        open={d?.kind === 'reactivate'}
        tone="primary"
        title={`Reactivate ${d?.user?.name ?? ''}?`}
        message={<>They'll be able to log in again with their old password, and can be given tasks. {d?.user && !d.user.reportsTo && 'They report to the admin; you can change that with Edit.'}</>}
        confirmLabel="Reactivate"
        loading={reactivating}
        onCancel={close}
        onConfirm={() => d?.user && reactivate(d.user)}
      />
    </>
  )
}
