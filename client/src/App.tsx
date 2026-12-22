import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router'
import { useAuth } from './auth/useAuth'
import Layout from './components/Layout'
import { PageLoader } from './components/ui'
import DashboardPage from './pages/DashboardPage'
import AttendancePage from './pages/AttendancePage'
import LoginPage from './pages/LoginPage'
import ReportsPage from './pages/ReportsPage'
import TasksPage from './pages/tasks/TasksPage'
import UsersPage from './pages/users/UsersPage'
import type { Role } from './types'

// Only logged-in users (and optionally only some roles) may see the page
export function RequireAuth({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <PageLoader label="Checking your session…" />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />
  return <>{children}</>
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<DashboardPage />} />
        <Route path="tasks" element={<TasksPage />} />
        <Route path="users" element={<RequireAuth roles={['admin', 'manager']}><UsersPage /></RequireAuth>} />
        <Route path="attendance" element={<AttendancePage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
