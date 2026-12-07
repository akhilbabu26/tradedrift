import { useState, useEffect, memo } from 'react'
import type { OrderSide, OrderType, Market, Balance, CreateOrderRequest } from '../../types/trade'
import OrderForm from './OrderForm'

interface OrderEntryProps {
  market: Market
  lastPrice: string
  bestAsk?: string
  bestBid?: string
  selectedPrice?: string | null
  quoteBalance: Balance
  baseBalance: Balance
  submitting: boolean
  onSubmit: (req: CreateOrderRequest) => Promise<boolean>
  initialSide?: OrderSide
}

const SIDES: { key: OrderSide; label: string }[] = [
  { key: 'BUY',  label: 'Buy'  },
  { key: 'SELL', label: 'Sell' },
]

const ORDER_TYPES: { key: OrderType; label: string }[] = [
  { key: 'LIMIT',  label: 'Limit'  },
  { key: 'MARKET', label: 'Market' },
]

function OrderEntry({
  market,
  lastPrice,
  bestAsk,
  bestBid,
  selectedPrice,
  quoteBalance,
  baseBalance,
  submitting,
  onSubmit,
  initialSide,
}: OrderEntryProps) {
  const [side,      setSide]      = useState<OrderSide>(initialSide || 'BUY')
  const [orderType, setOrderType] = useState<OrderType>('LIMIT')
  const [hoveredType, setHoveredType] = useState<OrderType | null>(null)
  const [cursorPos, setCursorPos] = useState({ x: 0, y: 0 })

  // Sync side if external quick-action sets it
  useEffect(() => {
    if (initialSide) {
      setSide(initialSide)
    }
  }, [initialSide])

  // When a price is clicked from the Order Book, automatically switch to LIMIT tab
  useEffect(() => {
    if (selectedPrice) {
      setOrderType('LIMIT')
    }
  }, [selectedPrice])

  return (
    /*
     * h-full: fills the grid cell
     * flex flex-col: stacks tabs → form vertically
     * min-h-0: allows shrinking within grid cell
     * overflow-hidden: form itself scrolls internally
     */
    <div className="h-full flex flex-col min-h-0 overflow-hidden lg:border-l border-[#1e2530] bg-[#111318]">

      {/* ── Buy / Sell tab ────────────────────────────────────────────────── */}
      <div className="flex border-b border-[#1e2530] flex-shrink-0" role="tablist" aria-label="Order side">
        {SIDES.map(({ key, label }) => {
          const active   = side === key
          const isBuyBtn = key === 'BUY'
          return (
            <button
              key={key}
              role="tab"
              aria-selected={active}
              onClick={() => setSide(key)}
              className={`flex-1 py-2.5 text-sm font-bold transition-colors border-b-2 ${
                active
                  ? isBuyBtn
                    ? 'text-[#10b981] border-[#10b981] bg-[#10b981]/5'
                    : 'text-[#ef4444] border-[#ef4444] bg-[#ef4444]/5'
                  : 'text-slate-500 border-transparent hover:text-[#f5f7fa]'
              }`}
            >
              {label}
            </button>
          )
        })}
      </div>

      {/* ── Limit / Market tab ────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-1.5 px-3 py-2 border-b border-[#1e2530] flex-shrink-0" role="tablist" aria-label="Order type">
        {ORDER_TYPES.map(({ key, label }) => {
          const active = orderType === key
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setOrderType(key)}
              onMouseEnter={(e) => {
                setHoveredType(key)
                setCursorPos({ x: e.clientX, y: e.clientY })
              }}
              onMouseMove={(e) => setCursorPos({ x: e.clientX, y: e.clientY })}
              onMouseLeave={() => setHoveredType(null)}
              className={`w-full py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0a0b0e] text-[#f5f7fa] border border-[#2a3342] shadow-sm'
                  : 'text-slate-400 hover:text-[#f5f7fa] hover:bg-[#14171c] border border-transparent'
              }`}
            >
              {label}
            </button>
          )
        })}
      </div>

      {hoveredType && (
        <div
          role="tooltip"
          style={{
            left: typeof window !== 'undefined' ? Math.min(cursorPos.x + 12, window.innerWidth - 260) : cursorPos.x + 12,
            top: cursorPos.y + 16,
          }}
          className="fixed z-50 pointer-events-none w-60 rounded-lg bg-[#181A1E] border border-[#2C3038] px-3 py-2 text-[11px] leading-relaxed text-[#E4E7EC] shadow-xl"
        >
          <p className="font-semibold text-[#10b981] mb-0.5">
            {hoveredType === 'LIMIT' ? 'Limit Order' : 'Market Order'}
          </p>
          <p className="text-[#A7ADB5]">
            {hoveredType === 'LIMIT'
              ? 'Set your own price. Executes only when the market reaches your limit price.'
              : 'Executes immediately at the best available current market price.'}
          </p>
        </div>
      )}

      {/* ── Order Form — scrolls internally when content overflows ─────────── */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <OrderForm
          key={market.id}
          side={side}
          orderType={orderType}
          market={market}
          lastPrice={lastPrice}
          bestAsk={bestAsk}
          bestBid={bestBid}
          selectedPrice={selectedPrice}
          availableQuote={quoteBalance}
          availableBase={baseBalance}
          submitting={submitting}
          onSubmit={onSubmit}
        />
      </div>
    </div>
  )
}

export default memo(OrderEntry)
