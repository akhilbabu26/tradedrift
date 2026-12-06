import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore, extractRoleFromJwt } from '../store/authStore'
import type { ReactNode } from 'react'

interface AdminRouteProps {
  children: ReactNode
}

/**
 * Admin route guard — redirects unauthenticated users to /login and non-admin
 * users to /dashboard. Note: this is a client-side UX guard only; every
 * /api/v1/admin/* request is independently verified and enforced by the backend.
 */
export default function AdminRoute({ children }: AdminRouteProps) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const user = useAuthStore((s) => s.user)
  const accessToken = useAuthStore((s) => s.accessToken)
  const location = useLocation()

  if (!isAuthenticated) {
    const returnDestination = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?returnUrl=${returnDestination}`} replace />
  }

  const role = user?.role || extractRoleFromJwt(accessToken)
  if (role !== 'admin') {
    return <Navigate to="/dashboard" replace />
  }

  return <>{children}</>
}
