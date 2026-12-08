import { useEffect, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { useAuthStore } from './store/authStore'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'
import MainLayout from './components/layout/MainLayout'
import AdminLayout from './components/layout/AdminLayout'
import PageLoadingFallback from './components/common/PageLoadingFallback'

// Public & Auth Pages (Deferred Chunks)
const LandingPage = lazy(() => import('./pages/LandingPage'))
const LoginPage = lazy(() => import('./pages/auth/LoginPage'))
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage'))
const VerifyEmailPage = lazy(() => import('./pages/auth/VerifyEmailPage'))
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage'))
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage'))

// Authenticated Core Pages (Deferred Chunks)
const DashboardPage = lazy(() => import('./pages/dashboard/DashboardPage'))
const TradePage = lazy(() => import('./pages/trade/TradePage'))
const MarketsPage = lazy(() => import('./pages/markets/MarketsPage'))
const PortfolioPage = lazy(() => import('./pages/portfolio/PortfolioPage'))
const WalletPage = lazy(() => import('./pages/wallet/WalletPage'))
const OrdersPage = lazy(() => import('./pages/orders/OrdersPage'))
const AnalyticsPage = lazy(() => import('./pages/analytics/AnalyticsPage'))

// Dedicated Account & Settings Pages (Deferred Chunks)
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage'))
const NotificationsPage = lazy(() => import('./pages/notifications/NotificationsPage'))
const ProfilePage = lazy(() => import('./pages/profile/ProfilePage'))

// Admin Control Plane Pages (Deferred Chunks)
const AdminCommandCenterPage = lazy(() => import('./pages/admin/AdminCommandCenterPage'))
const AdminSystemHealthPage = lazy(() => import('./pages/admin/AdminSystemHealthPage'))
const AdminIncidentsPage = lazy(() => import('./pages/admin/AdminIncidentsPage'))
const AdminMarketsPage = lazy(() => import('./pages/admin/AdminMarketsPage'))
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersPage'))
const AdminAuditPage = lazy(() => import('./pages/admin/AdminAuditPage'))

export default function App() {
  const hydrate = useAuthStore((s) => s.hydrate)

  // Restore session from localStorage on first load
  useEffect(() => { hydrate() }, [hydrate])

  return (
    <BrowserRouter>
      <Toaster
        position="top-center"
        containerStyle={{ top: 64 }}
        toastOptions={{
          duration: 3500,
          style: {
            background: 'rgba(17, 19, 24, 0.65)',
            backdropFilter: 'blur(12px)',
            color: '#F2F3F5',
            border: '1px solid rgba(41, 44, 48, 0.8)',
            borderRadius: '10px',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06)',
            fontSize: '12px',
            fontWeight: 500,
            padding: '8px 14px',
          },
          success: {
            style: { borderColor: 'rgba(16, 185, 129, 0.35)' },
            iconTheme: { primary: '#10b981', secondary: '#08090B' },
          },
          error: {
            style: { borderColor: 'rgba(239, 68, 68, 0.35)' },
            iconTheme: { primary: '#ef4444', secondary: '#F2F3F5' },
          },
        }}
      />
      <Suspense fallback={<PageLoadingFallback />}>
        <Routes>
          {/* Public / Landing */}
          <Route path="/" element={<LandingPage />} />

          {/* Auth Pages */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify" element={<VerifyEmailPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          {/*
           * Application Pages — shared MainLayout
           *
           * MainLayout provides the shared navigation sidebar, header, and shell.
           * /trade and /markets are publicly explorable in Guest Mode without session creation.
           * Private account and trading execution pages are strictly guarded by ProtectedRoute.
           */}
          <Route element={<MainLayout />}>
            {/* Publicly Explorable Guest Routes */}
            <Route path="/trade" element={<TradePage />} />
            <Route path="/markets" element={<MarketsPage />} />

            {/* Strictly Protected Authenticated Routes */}
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <DashboardPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/portfolio"
              element={
                <ProtectedRoute>
                  <PortfolioPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/wallet"
              element={
                <ProtectedRoute>
                  <WalletPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/orders"
              element={
                <ProtectedRoute>
                  <OrdersPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/analytics"
              element={
                <ProtectedRoute>
                  <AnalyticsPage />
                </ProtectedRoute>
              }
            />

            {/* Dedicated Account & Setting Pages */}
            <Route
              path="/settings"
              element={
                <ProtectedRoute>
                  <SettingsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/notifications"
              element={
                <ProtectedRoute>
                  <NotificationsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/profile"
              element={
                <ProtectedRoute>
                  <ProfilePage />
                </ProtectedRoute>
              }
            />
          </Route>

          {/* Admin Control Plane — Protected by AdminRoute (backend also enforces role == admin) */}
          <Route
            path="/admin"
            element={
              <AdminRoute>
                <AdminLayout />
              </AdminRoute>
            }
          >
            <Route index element={<AdminCommandCenterPage />} />
            <Route
              path="health"
              element={<AdminSystemHealthPage />}
            />
            <Route
              path="incidents"
              element={<AdminIncidentsPage />}
            />
            <Route
              path="markets"
              element={<AdminMarketsPage />}
            />
            <Route
              path="users"
              element={<AdminUsersPage />}
            />
            <Route
              path="audit"
              element={<AdminAuditPage />}
            />
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

