import { useState } from 'react'
import ChangePasswordModal from './ChangePasswordModal'
import type { ComponentType, SVGProps } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { ROLE_LABEL } from '../lib/format'
import type { Role } from '../types'
import { ChartIcon, ClockIcon, CloseIcon, HomeIcon, KeyIcon, LogoutIcon, MenuIcon, TasksIcon, UsersIcon } from './icons'
import { cx } from '../lib/styles'
import { initials } from '../lib/userRules'
import NotificationBell from './NotificationBell'
import { APP_INITIAL, APP_NAME, PROJECT_CREDIT } from '../lib/credits'

interface NavItem {
  to: string
  label: string | ((role: Role) => string)
  icon: ComponentType<SVGProps<SVGSVGElement>>
  roles: Role[]
}

// What each role sees in the menu
const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: HomeIcon, roles: ['admin', 'manager', 'employee'] },
  { to: '/tasks', label: (r) => (r === 'employee' ? 'My Tasks' : 'Tasks'), icon: TasksIcon, roles: ['admin', 'manager', 'employee'] },
  { to: '/users', label: (r) => (r === 'admin' ? 'Users' : 'My Team'), icon: UsersIcon, roles: ['admin', 'manager'] },
  { to: '/attendance', label: (r) => (r === 'employee' ? 'My Attendance' : 'Attendance'), icon: ClockIcon, roles: ['admin', 'manager', 'employee'] },
  { to: '/reports', label: 'Reports', icon: ChartIcon, roles: ['admin', 'manager', 'employee'] },
]


function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth()
  const [changingPassword, setChangingPassword] = useState(false)
  if (!user) return null
  const items = NAV.filter((n) => n.roles.includes(user.role))

  return (
    <div className="flex h-full flex-col bg-slate-900 text-slate-300">
      <div className="flex h-16 items-center gap-2.5 px-5">
        <span className="grid size-8 place-items-center rounded-lg bg-indigo-500 font-bold text-white">{APP_INITIAL}</span>
        <span className="text-base font-semibold text-white">{APP_NAME}</span>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Main">
        {items.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={onNavigate}
            className={({ isActive }) => cx(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
              isActive ? 'bg-slate-800 text-white' : 'hover:bg-slate-800/60 hover:text-white',
            )}
          >
            <Icon />
            {typeof label === 'function' ? label(user.role) : label}
          </NavLink>
        ))}
      </nav>

      <p className="px-5 pb-2 text-[11px] leading-snug text-slate-500">{PROJECT_CREDIT}</p>
      <div className="border-t border-slate-800 p-3">
        <div className="flex items-center gap-2 rounded-lg px-1 py-2">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-slate-700 text-sm font-semibold text-white">
            {initials(user.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white" title={user.name}>{user.name}</p>
            <p className="truncate text-xs text-slate-400">{user.position || ROLE_LABEL[user.role]}</p>
          </div>
          <button
            onClick={() => setChangingPassword(true)}
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            title="Change password"
            aria-label="Change password"
          >
            <KeyIcon />
          </button>
          <button
            onClick={() => logout()}
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            title="Log out"
            aria-label="Log out"
          >
            <LogoutIcon />
          </button>
        </div>
      </div>
      {changingPassword && <ChangePasswordModal onClose={() => setChangingPassword(false)} />}
    </div>
  )
}

export default function Layout() {
  const location = useLocation()
  // The phone menu remembers which page it was opened on, so it closes by itself when the
  // page changes (link click or the browser's Back button)
  const [menuOpenOn, setMenuOpenOn] = useState<string | null>(null)
  const menuOpen = menuOpenOn === location.pathname
  const setMenuOpen = (open: boolean) => setMenuOpenOn(open ? location.pathname : null)

  return (
    <div className="min-h-full">
      {/* Desktop: fixed sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        <Sidebar />
      </aside>

      {/* Phone / tablet: slide-out menu */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMenuOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85%] shadow-xl">
            <button
              onClick={() => setMenuOpen(false)}
              className="absolute right-3 top-4 z-10 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Close menu"
            >
              <CloseIcon />
            </button>
            <Sidebar onNavigate={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        {/* Top bar: menu button + name on phones/tablets, notification bell everywhere */}
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6 lg:px-8">
          <button
            onClick={() => setMenuOpen(true)}
            className="-ml-1 rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            aria-label="Open menu"
          >
            <MenuIcon />
          </button>
          <span className="font-semibold text-slate-900 lg:hidden">{APP_NAME}</span>
          <div className="ml-auto">
            <NotificationBell />
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
