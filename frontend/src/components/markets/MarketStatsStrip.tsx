import { Layers, BarChart2, Wifi } from 'lucide-react'
import type { MarketStats } from '../../types/markets'
import StatusIndicator from '../dashboard/shared/StatusIndicator'

interface MarketStatsStripProps {
  stats: MarketStats
}

/**
 * Three-item summary strip shown in the top-right area of the Markets page header.
 * Mirrors the reference screenshot layout: Markets Listed | 24h Volume | Live Data.
 */
export default function MarketStatsStrip({ stats }: MarketStatsStripProps) {
  return (
    <div className="grid grid-cols-3 sm:flex sm:items-center gap-2 sm:gap-0 sm:divide-x divide-[#1e2530]">
      {/* Markets Listed */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 sm:pr-6 min-w-0">
        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded bg-[#111318] border border-[#1e2530] flex items-center justify-center flex-shrink-0">
          <Layers size={12} className="text-[#10b981]" />
        </div>
        <div className="flex flex-col leading-tight min-w-0">
          <span className="text-xs sm:text-sm font-bold text-[#f5f7fa] font-mono tabular-nums truncate">
            {stats.marketsListed}
          </span>
          <span className="text-[9px] sm:text-[10px] text-slate-500 font-medium uppercase tracking-wider truncate">
            Markets Listed
          </span>
        </div>
      </div>

      {/* 24h Volume */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 sm:px-6 min-w-0">
        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded bg-[#111318] border border-[#1e2530] flex items-center justify-center flex-shrink-0">
          <BarChart2 size={12} className="text-[#10b981]" />
        </div>
        <div className="flex flex-col leading-tight min-w-0">
          <span className="text-xs sm:text-sm font-bold text-[#f5f7fa] font-mono tabular-nums truncate">
            {stats.volume24h}
          </span>
          <span className="text-[9px] sm:text-[10px] text-slate-500 font-medium uppercase tracking-wider truncate">
            24h Volume (USDT)
          </span>
        </div>
      </div>

      {/* Live Data */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 sm:pl-6 min-w-0">
        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded bg-[#111318] border border-[#1e2530] flex items-center justify-center flex-shrink-0">
          <Wifi size={12} className="text-[#10b981]" />
        </div>
        <div className="flex flex-col leading-tight min-w-0">
          <div className="flex items-center gap-1 sm:gap-1.5">
            <StatusIndicator
              status={stats.wsStatus ?? 'live'}
              showPing={stats.wsStatus === 'live' || stats.wsStatus === 'online' || !stats.wsStatus}
            />
            <span className="text-xs sm:text-sm font-bold text-[#f5f7fa] truncate">
              {stats.wsStatus === 'offline' ? 'Offline' : stats.wsStatus === 'connecting' ? 'Connecting' : 'Live Data'}
            </span>
          </div>
          <span className="text-[10px] text-slate-500 font-medium">
            {stats.liveDataLabel}
          </span>
        </div>
      </div>
    </div>
  )
}
