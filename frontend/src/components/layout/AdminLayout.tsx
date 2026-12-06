import { useState, useEffect, useCallback, Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import AppSidebar from './AppSidebar'
import AppHeader from './AppHeader'
import PageLoadingFallback from '../common/PageLoadingFallback'

/**
 * Shared authenticated Admin Control Plane layout.
 * Reuses AppSidebar (variant="admin") and AppHeader (variant="admin")
 * without duplicating navigation or header logic.
 */
export default function AdminLayout() {
  const { pathname } = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)

  const handleOpenMobile = useCallback(() => setMobileOpen(true), [])
  const handleCloseMobile = useCallback(() => setMobileOpen(false), [])

  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  return (
    <div className="flex h-screen bg-[#08090B] text-white overflow-hidden">
      <AppSidebar
        variant="admin"
        mobileOpen={mobileOpen}
        onCloseMobile={handleCloseMobile}
      />

      <div className="flex flex-col flex-1 min-w-0 h-screen overflow-hidden">
        <AppHeader variant="admin" onOpenMobile={handleOpenMobile} />

        <main className="flex-1 overflow-y-auto overflow-x-hidden bg-[#08090B] p-4 sm:p-6">
          <Suspense fallback={<PageLoadingFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
