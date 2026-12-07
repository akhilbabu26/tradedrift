import { useOrdersPageData } from '../../hooks/useOrdersPageData'
import OrdersHeader from '../../components/orders/OrdersHeader'
import OrdersStats from '../../components/orders/OrdersStats'
import OrderHistorySection from '../../components/orders/OrderHistorySection'
import TradeFillsSection from '../../components/orders/TradeFillsSection'
import GlobalFooter from '../../components/layout/GlobalFooter'

export default function OrdersPage() {
  const {
    openOrders,
    orderHistory,
    tradeFills,
    kpis,
    loading,
    error,
    isDemoData,
    cancellingId,
    wsStatus,
    handleCancelOrder,
    refetch,
  } = useOrdersPageData()

  return (
    <div className="flex-1 overflow-y-auto min-h-0 bg-[#0a0b0e] text-[#f5f7fa] flex flex-col justify-between">
      <div className="w-full px-2 py-6 flex flex-col gap-6">
        {/* Authentic Error State Notice when order API is unreachable */}
        {error && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-4 py-3 flex items-center justify-between text-xs text-red-400">
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-400" />
              Failed to load orders: {error}
            </span>
            <button
              onClick={() => refetch()}
              className="px-3 py-1 bg-red-500/20 hover:bg-red-500/30 text-red-300 rounded font-medium transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Subtle Demo State Notice when running in dev without backend */}
        {isDemoData && (
          <div className="bg-[#111318] border border-amber-500/30 rounded-lg px-4 py-2.5 flex items-center justify-between text-xs text-amber-400 select-none">
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              Viewing paper trading order history. Connect to the TradeDrift API backend for live account persistence.
            </span>
          </div>
        )}

        {/* 1. Page Header */}
        <OrdersHeader wsStatus={wsStatus} />

        {/* 2. 4 KPI Metric Cards */}
        <OrdersStats kpis={kpis} loading={loading} />

        {/* 3. Order History & Open Orders Section */}
        <OrderHistorySection
          history={orderHistory}
          openOrders={openOrders}
          cancellingId={cancellingId}
          onCancel={handleCancelOrder}
        />

        {/* 5. Trade Fills Section */}
        <TradeFillsSection fills={tradeFills} />
      </div>

      <GlobalFooter />
    </div>
  )
}
