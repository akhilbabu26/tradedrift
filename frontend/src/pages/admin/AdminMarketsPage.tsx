import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Layers,
  Play,
  Pause,
  RotateCcw,
  RefreshCw,
  Search,
  MoreVertical,
} from 'lucide-react'
import toast from 'react-hot-toast'
import { marketApi, type Market, type MarketOverview } from '../../api/market'
import MarketControlPanel, {
  CryptoAssetIcon,
  getMarketStatusBadge,
  normalizeMarketStatus,
  type ManagedMarket,
} from '../../components/admin/MarketControlPanel'

const ALLOWED_MARKETS = ['BTC-USDT', 'ETH-USDT', 'SOL-USDT'] as const

function normalizeSymbol(base: string, quote: string): string {
  return `${base.toUpperCase()}-${quote.toUpperCase()}`
}

function formatVolume(val?: string): string {
  if (!val) return '—'
  const num = Number(val)
  if (Number.isNaN(num)) return val
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function formatHeaderTime(date: Date | null): string {
  if (!date) return '—'
  return date.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

export default function AdminMarketsPage() {
  const [markets, setMarkets] = useState<ManagedMarket[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState<'Spot'>('Spot')

  const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null)
  const [panelActionHint, setPanelActionHint] = useState<'halt' | 'resume' | undefined>(undefined)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  const fetchMarkets = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true)
    setError(null)

    try {
      const [marketsRes, overviewRes] = await Promise.allSettled([
        marketApi.getMarkets(),
        marketApi.getMarketsOverview('1m', 30),
      ])

      if (marketsRes.status === 'rejected' && overviewRes.status === 'rejected') {
        setError('Failed to fetch trading markets from /api/v1/markets')
        if (manual) toast.error('Failed to refresh markets')
        return
      }

      const rawMarkets: Market[] = marketsRes.status === 'fulfilled' ? marketsRes.value : []
      const rawOverviews: MarketOverview[] =
        overviewRes.status === 'fulfilled' ? overviewRes.value : []

      const overviewById = new Map<string, MarketOverview>()
      for (const ov of rawOverviews) {
        const key = ov.market_id || ov.symbol || normalizeSymbol(ov.base_asset, ov.quote_asset)
        overviewById.set(key.toUpperCase(), ov)
        if (ov.symbol) overviewById.set(ov.symbol.toUpperCase(), ov)
      }

      const merged: ManagedMarket[] = []
      const seenSymbols = new Set<string>()

      for (const m of rawMarkets) {
        const sym = normalizeSymbol(m.base_asset, m.quote_asset)
        if (!ALLOWED_MARKETS.includes(sym as (typeof ALLOWED_MARKETS)[number])) continue
        if (seenSymbols.has(sym)) continue
        seenSymbols.add(sym)

        const ov = overviewById.get(m.id.toUpperCase()) ?? overviewById.get(sym)
        merged.push({
          id: m.id,
          symbol: sym,
          baseAsset: m.base_asset.toUpperCase(),
          quoteAsset: m.quote_asset.toUpperCase(),
          status: normalizeMarketStatus(m.status || 'ACTIVE'),
          volume24h: ov?.volume_24h,
          quoteVolume24h: ov?.quote_volume_24h,
          tickSize: m.tick_size,
          lotSize: m.lot_size,
          minQuantity: m.min_quantity,
          createdAt: m.created_at,
          updatedAt: m.updated_at,
          rawMarket: m,
          rawOverview: ov,
        })
      }

      // Sort strictly in BTC-USDT, ETH-USDT, SOL-USDT order
      merged.sort(
        (a, b) =>
          ALLOWED_MARKETS.indexOf(a.symbol as (typeof ALLOWED_MARKETS)[number]) -
          ALLOWED_MARKETS.indexOf(b.symbol as (typeof ALLOWED_MARKETS)[number])
      )

      setMarkets(merged)
      setLastUpdated(new Date())
      setSelectedMarketId((prev) => {
        if (prev && merged.some((m) => m.id === prev)) return prev
        return merged[0]?.id ?? null
      })

      if (manual) toast.success('Markets refreshed')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void fetchMarkets(false)
  }, [fetchMarkets])

  useEffect(() => {
    if (!openMenuId) return
    const close = () => setOpenMenuId(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [openMenuId])

  const filteredMarkets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return markets.filter((m) => {
      if (statusFilter && m.status !== statusFilter) return false
      if (q && !m.symbol.toLowerCase().includes(q) && !m.baseAsset.toLowerCase().includes(q)) {
        return false
      }
      return true
    })
  }, [markets, searchQuery, statusFilter])

  const activeCount = useMemo(
    () => markets.filter((m) => m.status === 'ACTIVE' || m.status === 'LIVE').length,
    [markets]
  )
  const haltedCount = useMemo(
    () => markets.filter((m) => m.status === 'HALTED').length,
    [markets]
  )
  const reconCount = useMemo(
    () => markets.filter((m) => m.status === 'RECONCILIATION').length,
    [markets]
  )

  const selectedMarket = useMemo(
    () => markets.find((m) => m.id === selectedMarketId) ?? null,
    [markets, selectedMarketId]
  )

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Market Controls</h1>
          <p className="text-sm text-slate-400 mt-1">
            Halt, resume, and manage trading markets
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchMarkets(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white transition-colors self-start sm:self-auto"
        >
          <span>Last updated: {formatHeaderTime(lastUpdated)}</span>
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#00C995]' : ''}`} />
        </button>
      </div>

      {/* Error Banner (preserves previously loaded markets if refresh failed) */}
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchMarkets(true)}
            className="px-2.5 py-1 rounded bg-red-500/20 hover:bg-red-500/30 text-red-200 font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {/* Four KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/[0.05] text-slate-300 flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Total Markets</p>
              <p className="text-2xl font-bold text-white mt-1">
                {loading && markets.length === 0 ? '—' : markets.length}
              </p>
              <p className="text-xs text-slate-400 mt-1">All trading pairs</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#00C995]/15 text-[#00C995] flex items-center justify-center shrink-0">
              <Play className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Active Markets</p>
              <p className="text-2xl font-bold text-white mt-1">
                {loading && markets.length === 0 ? '—' : activeCount}
              </p>
              <p className="text-xs text-[#00C995] mt-1">Accepting orders</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-red-500/15 text-red-400 flex items-center justify-center shrink-0">
              <Pause className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Halted Markets</p>
              <p className="text-2xl font-bold text-white mt-1">
                {loading && markets.length === 0 ? '—' : haltedCount}
              </p>
              <p className="text-xs text-red-400 mt-1">Trading paused</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Reconciliation</p>
              <p className="text-2xl font-bold text-white mt-1">
                {loading && markets.length === 0 ? '—' : reconCount}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {reconCount === 0 ? 'No markets in recovery' : `${reconCount} awaiting approval`}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Markets Table (Left) + Market Control Panel (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-7 rounded-xl border border-white/[0.08] bg-[#11161D] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-white">Markets</h2>
                <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-xs font-medium text-slate-300">
                  {markets.length} markets
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                All trading pairs with current status and controls.
              </p>
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search markets..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0B0F14] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00C995]/50"
              />
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              <option value="">Status: All</option>
              <option value="ACTIVE">Status: Active</option>
              <option value="HALTED">Status: Halted</option>
              <option value="RECONCILIATION">Status: Reconciliation</option>
            </select>

            <select
              aria-label="Filter by market type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'Spot')}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              <option value="Spot">Type: Spot</option>
            </select>
          </div>

          {/* Markets Table */}
          {loading && markets.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading markets...</div>
          ) : filteredMarkets.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No supported markets match the current filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">Market</th>
                    <th className="py-2.5 px-3">Base / Quote</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">24h Volume</th>
                    <th className="py-2.5 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-xs">
                  {filteredMarkets.map((m) => {
                    const isSelected = m.id === selectedMarketId
                    const badge = getMarketStatusBadge(m.status)
                    const isHalted = m.status === 'HALTED'
                    const isRecon = m.status === 'RECONCILIATION'

                    return (
                      <tr
                        key={m.id}
                        onClick={() => {
                          setSelectedMarketId(m.id)
                          setPanelActionHint(undefined)
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-white/[0.05] outline outline-1 outline-[#00C995]/40'
                            : 'hover:bg-white/[0.025]'
                        }`}
                      >
                        <td className="py-3.5 pr-3">
                          <div className="flex items-center gap-2.5">
                            <CryptoAssetIcon asset={m.baseAsset} size="sm" />
                            <span className="font-semibold text-white">{m.symbol}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-slate-300">
                          {m.baseAsset} / {m.quoteAsset}
                        </td>
                        <td className="py-3.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${badge.cls}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${badge.dotCls}`} />
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 font-mono text-slate-200">
                          {formatVolume(m.quoteVolume24h ?? m.volume24h)}
                        </td>
                        <td className="py-3.5 pl-3 text-right relative">
                          <div className="inline-flex items-center gap-1.5">
                            {isRecon ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedMarketId(m.id)
                                  setPanelActionHint(undefined)
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300 hover:bg-amber-500/25 text-xs font-medium"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Recover</span>
                              </button>
                            ) : isHalted ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedMarketId(m.id)
                                  setPanelActionHint('resume')
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#161B22] border border-white/[0.1] text-white hover:bg-white/[0.08] text-xs font-medium"
                              >
                                <Play className="w-3 h-3" />
                                <span>Resume</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setSelectedMarketId(m.id)
                                  setPanelActionHint('halt')
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#161B22] border border-white/[0.1] text-white hover:bg-white/[0.08] text-xs font-medium"
                              >
                                <Pause className="w-3 h-3" />
                                <span>Halt</span>
                              </button>
                            )}

                            <button
                              type="button"
                              aria-label={`More actions for ${m.symbol}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                setOpenMenuId((prev) => (prev === m.id ? null : m.id))
                              }}
                              className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.06]"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>
                          </div>

                          {openMenuId === m.id && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-11 z-20 w-40 rounded-lg bg-[#161B22] border border-white/[0.1] shadow-xl py-1 text-left"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedMarketId(m.id)
                                  setPanelActionHint(undefined)
                                  setOpenMenuId(null)
                                }}
                                className="w-full px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06] text-left"
                              >
                                Open Control Panel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuId(null)
                                  void fetchMarkets(true)
                                }}
                                className="w-full px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06] text-left"
                              >
                                Refresh Status
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="pt-2 border-t border-white/[0.06] text-xs text-slate-400">
            Showing {filteredMarkets.length} of {markets.length} markets
          </div>
        </section>

        {/* Right: Market Details & Control Panel */}
        <div className="xl:col-span-5">
          <MarketControlPanel
            market={selectedMarket}
            initialAction={panelActionHint}
            onClose={() => setSelectedMarketId(null)}
            onActionSuccess={() => void fetchMarkets(false)}
          />
        </div>
      </div>
    </div>
  )
}
