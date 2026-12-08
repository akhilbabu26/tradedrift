import { Search, Star, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { MarketFilter } from '../../hooks/useMarkets'

interface MarketControlsProps {
  search: string
  onSearchChange: (v: string) => void
  filter: MarketFilter
  onFilterChange: (v: MarketFilter) => void
  quoteCurrency: string
  onQuoteCurrencyChange: (v: string) => void
}

/**
 * Controls row: search input, Favorites / All Markets toggle, Quote Currency selector.
 *
 * Quote Currency: currently USDT-only. The selector is built as a UI-ready control
 * for future multi-quote support — clicking it does nothing beyond visual state
 * until the backend supports additional quote assets.
 */
export default function MarketControls({
  search,
  onSearchChange,
  filter,
  onFilterChange,
  quoteCurrency,
}: MarketControlsProps) {
  return (
    <div className="flex flex-col md:flex-row md:items-center gap-3 mb-4">
      {/* Search */}
      <div className="relative w-full md:w-80 flex-shrink-0">
        <Search
          size={13}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
        />
        <input
          type="text"
          id="markets-search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search ticker or coin, e.g. BTC, ETH, SOL..."
          aria-label="Search markets"
          className="w-full pl-9 pr-3 py-2 bg-[#0a0b0e] border border-[#1e2530] rounded-md text-xs text-slate-300 placeholder-slate-600 focus:outline-none focus:border-[#10b981]/40 transition-colors"
        />
      </div>

      {/* Filter tabs + Quote Currency */}
      <div className="flex items-center justify-between gap-2 flex-wrap w-full md:flex-1">
        <div className="flex items-center gap-1.5">
        {/* Favorites */}
        <button
          type="button"
          id="markets-filter-favorites"
          onClick={() => onFilterChange(filter === 'favorites' ? 'all' : 'favorites')}
          aria-pressed={filter === 'favorites'}
          className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
            filter === 'favorites'
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
              : 'bg-[#0a0b0e] border-[#1e2530] text-slate-400 hover:text-[#f5f7fa] hover:border-slate-600'
          }`}
        >
          <Star
            size={12}
            className={filter === 'favorites' ? 'fill-amber-400 text-amber-400' : ''}
          />
          Favorites
        </button>

        {/* All Markets */}
        <button
          type="button"
          id="markets-filter-all"
          onClick={() => onFilterChange('all')}
          aria-pressed={filter === 'all'}
          className={`px-2.5 sm:px-3 py-2 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
            filter === 'all'
              ? 'bg-[#10b981]/10 border-[#10b981]/30 text-[#10b981]'
              : 'bg-[#0a0b0e] border-[#1e2530] text-slate-400 hover:text-[#f5f7fa] hover:border-slate-600'
          }`}
        >
          All Markets
        </button>
      </div>

      {/* Spacer */}
      <div className="hidden sm:block flex-1" />

      {/* Quote Currency + Top Up */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <span className="hidden sm:inline text-xs text-slate-500 font-medium">Quote Currency</span>
        <div className="relative group">
          <span
            id="markets-quote-currency"
            tabIndex={0}
            aria-label="Quote currency — USDT"
            className="inline-flex items-center px-2.5 sm:px-3 py-2 bg-[#10b981]/10 border border-[#10b981]/30 rounded-md text-xs font-semibold text-[#10b981] cursor-default focus:outline-none focus-visible:ring-1 focus-visible:ring-[#10b981]"
          >
            {quoteCurrency}
          </span>
          <div
            role="tooltip"
            className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute right-0 top-full mt-1.5 px-2.5 py-1.5 rounded bg-[#0a0b0e] border border-[#2a3342] text-[10px] text-slate-200 whitespace-nowrap shadow-lg z-40"
          >
            Quote currency used for trading on TradeDrift
          </div>
        </div>
        <Link
          to="/wallet"
          aria-label="Top up USDT in Wallet"
          className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#0a0b0e] border border-[#1e2530] hover:border-[#10b981]/40 rounded-md text-xs font-medium text-slate-300 hover:text-[#10b981] transition-colors whitespace-nowrap"
        >
          <Plus size={12} />
          <span>Top Up</span>
        </Link>
      </div>
      </div>
    </div>
  )
}
