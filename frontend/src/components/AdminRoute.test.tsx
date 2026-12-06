import { describe, it, expect, beforeEach, vi } from 'vitest'
import { renderToString } from 'react-dom/server'
import AdminRoute from './AdminRoute'

const mockAuthState = {
  user: null as { userId: string; email: string; username: string; role?: string } | null,
  accessToken: null as string | null,
  refreshToken: null as string | null,
  isAuthenticated: false,
}

vi.mock('../store/authStore', () => ({
  useAuthStore: (selector: (s: typeof mockAuthState) => unknown) => selector(mockAuthState),
  extractRoleFromJwt: (token: string | null) => {
    if (!token) return null
    try {
      const payload = JSON.parse(atob(token.split('.')[1]))
      return payload.role ?? null
    } catch {
      return null
    }
  },
}))

vi.mock('react-router-dom', () => ({
  Navigate: ({ to }: { to: string }) => <div data-navigate={to} />,
  useLocation: () => ({ pathname: '/admin', search: '' }),
}))

describe('AdminRoute', () => {
  beforeEach(() => {
    mockAuthState.user = null
    mockAuthState.accessToken = null
    mockAuthState.refreshToken = null
    mockAuthState.isAuthenticated = false
  })

  it('redirects unauthenticated users to /login', () => {
    const html = renderToString(
      <AdminRoute>
        <div>Admin Secret</div>
      </AdminRoute>
    )
    expect(html).toContain('data-navigate="/login?returnUrl=%2Fadmin"')
    expect(html).not.toContain('Admin Secret')
  })

  it('redirects regular non-admin users to /dashboard', () => {
    mockAuthState.isAuthenticated = true
    mockAuthState.user = { userId: 'u-1', email: 'user@example.com', username: 'trader', role: 'user' }
    mockAuthState.accessToken = 'token'
    mockAuthState.refreshToken = 'refresh'

    const html = renderToString(
      <AdminRoute>
        <div>Admin Secret</div>
      </AdminRoute>
    )
    expect(html).toContain('data-navigate="/dashboard"')
    expect(html).not.toContain('Admin Secret')
  })

  it('renders admin content when user has role admin', () => {
    mockAuthState.isAuthenticated = true
    mockAuthState.user = {
      userId: 'a-1',
      email: 'tradedrift.admin@gmail.com',
      username: 'admin',
      role: 'admin',
    }
    mockAuthState.accessToken = 'token'
    mockAuthState.refreshToken = 'refresh'

    const html = renderToString(
      <AdminRoute>
        <div>Admin Command Center</div>
      </AdminRoute>
    )
    expect(html).toContain('Admin Command Center')
  })
})
