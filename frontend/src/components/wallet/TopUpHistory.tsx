import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { TopUpHistoryItem } from '../../api/topup'
import { RaisedSurface } from '../common/Surface'

interface TopUpHistoryProps {
  history: TopUpHistoryItem[]
}

export default function TopUpHistory({ history }: TopUpHistoryProps) {
  const [page, setPage] = useState(1)
  const PAGE_SIZE = 6
  const totalPages = Math.max(1, Math.ceil(history.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * PAGE_SIZE
  const pagedHistory = history.slice(start, start + PAGE_SIZE)

  return (
    <RaisedSurface variant="raised-subtle" noPadding className="overflow-hidden flex flex-col">
      {/* Header */}
      <div className="p-4 sm:p-5 border-b border-[#202225]">
        <h2 className="text-base font-bold text-[#F2F3F5]">
          Top-Up History
        </h2>
        <p className="text-[11px] text-[#777E87] mt-0.5">
          Record of real INR to virtual USDT transactions
        </p>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[#202225] text-[#777E87] uppercase tracking-wider text-[11px] font-semibold bg-[#111316]/40">
              <th className="py-3 px-4 sm:px-5">
                <span className="flex items-center gap-1">
                  Order ID <ChevronDown size={12} className="text-[#777E87]" />
                </span>
              </th>
              <th className="py-3 px-4 sm:px-5">Amount Paid (INR)</th>
              <th className="py-3 px-4 sm:px-5">USDT Credited</th>
              <th className="py-3 px-4 sm:px-5">Payment Mode</th>
              <th className="py-3 px-4 sm:px-5">Status</th>
              <th className="py-3 px-4 sm:px-5">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#202225]/60">
            {history.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-[#777E87]">
                  No top-up transactions yet
                </td>
              </tr>
            ) : (
              pagedHistory.map((item) => {
                const isCredited = item.status === 'Credited'
                const isCompleted = item.status === 'Completed'
                const isFailed = item.status === 'Failed'
                const statusDotColor = isCompleted
                  ? 'bg-[#10B981]'
                  : isCredited
                  ? 'bg-[#14B8A6]'
                  : isFailed
                  ? 'bg-[#EF4444]'
                  : 'bg-amber-400'
                const statusTextColor = isCompleted
                  ? 'text-[#10B981]'
                  : isCredited
                  ? 'text-[#14B8A6]'
                  : isFailed
                  ? 'text-[#EF4444]'
                  : 'text-amber-400'

                return (
                  <tr
                    key={item.id}
                    className="hover:bg-white/[0.02] transition-colors"
                  >
                    {/* Order ID */}
                    <td className="py-3 px-4 sm:px-5 font-mono font-medium text-[#A7ADB5] whitespace-nowrap">
                      {item.orderId}
                    </td>

                    {/* Amount Paid */}
                    <td className="py-3 px-4 sm:px-5 font-mono text-[#F2F3F5] whitespace-nowrap">
                      {item.amountInr > 0 ? `₹${item.amountInr.toFixed(2)}` : '—'}
                    </td>

                    {/* USDT Credited */}
                    <td className="py-3 px-4 sm:px-5 font-mono font-semibold text-[#10B981] whitespace-nowrap">
                      {item.usdtCredited}
                    </td>

                    {/* Payment Mode */}
                    <td className="py-3 px-4 sm:px-5 text-[#A7ADB5] whitespace-nowrap">
                      {item.paymentMode}
                    </td>

                    {/* Status */}
                    <td className="py-3 px-4 sm:px-5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-medium text-[#A7ADB5]">
                        <span className={`w-1.5 h-1.5 rounded-full ${statusDotColor}`} />
                        <span className={statusTextColor}>{item.status}</span>
                      </span>
                    </td>

                    {/* Date */}
                    <td className="py-3 px-4 sm:px-5 font-mono text-[#777E87] whitespace-nowrap text-[11px]">
                      {item.date}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {history.length > 0 && (
        <div className="flex items-center justify-between px-4 sm:px-5 py-2.5 border-t border-[#202225] text-[11px] text-[#777E87]">
          <span>
            Showing {start + 1}–{Math.min(start + PAGE_SIZE, history.length)} of {history.length}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded bg-[#14171c] border border-[#222831] text-slate-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Previous
            </button>
            <span className="tabular-nums text-slate-300">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded bg-[#14171c] border border-[#222831] text-slate-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </RaisedSurface>
  )
}
