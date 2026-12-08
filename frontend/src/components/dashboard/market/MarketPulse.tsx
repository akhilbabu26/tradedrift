import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { MarketRow } from '../../../types/dashboard'
import { formatPrice, formatPercentage } from '../../../utils/formatters'
import DashboardCard from '../shared/DashboardCard'
import SectionHeader from '../shared/SectionHeader'
import Sparkline from '../shared/Sparkline'

interface MarketPulseProps {
  rows: MarketRow[]
}

type MarketTab = 'Watchlist' | 'Gainers' | 'Losers' | 'Volume'
const TABS: MarketTab[] = ['Watchlist', 'Gainers', 'Losers', 'Volume']

/**
 * Market Pulse card — Watchlist/Gainers/Losers/Volume tabs.
 * Only BTC/USDT, ETH/USDT, SOL/USDT rows — never BNB/XRP.
 */
export default function MarketPulse({ rows }: MarketPulseProps) {
  const [activeTab, setActiveTab] = useState<MarketTab>('Watchlist')

  const sortedRows = [...rows].sort((a, b) => {
    if (activeTab === 'Gainers') {
      const aVal = (a.positive ? 1 : -1) * parseFloat(a.change24h || '0')
      const bVal = (b.positive ? 1 : -1) * parseFloat(b.change24h || '0')
      return bVal - aVal
    }
    if (activeTab === 'Losers') {
      const aVal = (a.positive ? 1 : -1) * parseFloat(a.change24h || '0')
      const bVal = (b.positive ? 1 : -1) * parseFloat(b.change24h || '0')
      return aVal - bVal
    }
    if (activeTab === 'Volume') {
      return (b.quoteVolume || 0) - (a.quoteVolume || 0)
    }
    return 0 // Watchlist: retain default market order
  })

  return (
    <DashboardCard>
      {/* Header */}
      <SectionHeader
        title="Market Pulse"
        action={
          <Link to="/markets" className="flex items-center gap-0.5 text-xs text-[#777E87] hover:text-[#F2F3F5] transition-colors">
            View All Markets <ArrowRight size={11} />
          </Link>
        }
      />

      {/* Tabs */}
      <div
        className="flex items-center gap-1 bg-[#090A0C] rounded-xl border border-[#292C30] p-1 mb-3 w-fit shadow-[inset_0_2px_4px_rgba(0,0,0,0.5)]"
        role="tablist"
        aria-label="Market filter"
      >
        {TABS.map((tab) => (
          <button
            key={tab}
            role="tab"
            aria-selected={activeTab === tab}
            onClick={() => setActiveTab(tab)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all duration-150 ${
              activeTab === tab
                ? 'bg-gradient-to-b from-[#FFFFFF] to-[#D9DCE0] text-[#090B0D] shadow-[0_2px_6px_rgba(0,0,0,0.4)]'
                : 'text-[#777E87] hover:text-[#F2F3F5]'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] sm:min-w-full text-xs">
          <thead>
            <tr className="text-slate-500 text-[10px] uppercase tracking-wider border-b border-[#1e2530]">
              <th className="text-left pb-2 pr-2 font-medium whitespace-nowrap">Pair</th>
              <th className="text-right pb-2 px-2 font-medium whitespace-nowrap">Price</th>
              <th className="text-right pb-2 px-2 font-medium whitespace-nowrap">24h Change</th>
              <th className="text-right pb-2 px-2 font-medium whitespace-nowrap">Trend</th>
              <th className="text-right pb-2 pl-2 font-medium whitespace-nowrap">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1e2530]/40">
            {sortedRows.map((row) => {
              const numChange = parseFloat(row.change24h || '0')
              const isZero = isNaN(numChange) || numChange === 0
              const changeColor = isZero ? 'text-slate-400' : row.positive ? 'text-[#10b981]' : 'text-[#ef4444]'
              const signPrefix = isZero ? '' : row.positive ? '+' : '-'
              const formattedChange = `${signPrefix}${formatPercentage(row.change24h, false)}`
              const hasPoints = row.sparklinePoints && row.sparklinePoints.length > 0
              const trendAccessibleLabel = hasPoints
                ? (row.trendLabel ? `${row.pair} ${row.trendLabel}` : `${row.pair} price trend`)
                : 'No trend data available'

              return (
                <tr key={row.pair} className="hover:bg-white/[0.02] transition-colors">
                  {/* Pair */}
                  <td className="py-2.5 pr-2 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-6 h-6 rounded-full border flex items-center justify-center text-[11px] font-bold flex-shrink-0 ${row.iconBg}`}
                      >
                        {row.iconLabel}
                      </span>
                      <span className="font-medium text-[#f5f7fa]">{row.pair}</span>
                    </div>
                  </td>
                  {/* Price */}
                  <td className="py-2.5 px-2 text-right font-mono text-slate-200 whitespace-nowrap">
                    {formatPrice(row.price)}
                  </td>
                  {/* 24h Change */}
                  <td className={`py-2.5 px-2 text-right font-mono font-semibold whitespace-nowrap ${changeColor}`}>
                    {formattedChange}
                  </td>
                  {/* Trend Sparkline */}
                  <td className="py-2.5 px-2 text-right">
                    <div
                      className="flex items-center justify-end"
                      title={trendAccessibleLabel}
                    >
                      <Sparkline
                        data={row.sparklinePoints}
                        width={72}
                        height={26}
                        ariaLabel={trendAccessibleLabel}
                      />
                    </div>
                  </td>

                  {/* Trade button */}
                  <td className="py-2.5 text-right pl-2">
                    <Link
                      to={`/trade?market=${row.pair.replace('/', '-')}`}
                      className="inline-block px-3 py-1 rounded-md bg-[#10b981]/10 border border-[#10b981]/30 text-[#10b981] text-xs font-semibold hover:bg-[#10b981]/20 transition-colors"
                    >
                      Trade
                    </Link>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </DashboardCard>
  )
}
