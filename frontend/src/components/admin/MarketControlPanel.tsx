import { useState, useEffect, useRef } from 'react'
import {
  Pause,
  Play,
  RotateCcw,
  Info,
  X,
  AlertTriangle,
  CheckCircle2,
  Clock,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  adminApi,
  createIdempotencyKey,
  type AdminOperationDTO,
} from '../../api/admin'
import type { Market, MarketOverview } from '../../api/market'

export interface ManagedMarket {
  id: string
  symbol: string
  baseAsset: string
  quoteAsset: string
  status: string
  volume24h?: string
  quoteVolume24h?: string
  tickSize?: string
  lotSize?: string
  minQuantity?: string
  createdAt?: string
  updatedAt?: string
  rawMarket?: Market
  rawOverview?: MarketOverview
}

interface MarketControlPanelProps {
  market: ManagedMarket | null
  initialAction?: 'halt' | 'resume'
  onClose?: () => void
  onActionSuccess?: () => void
}

type PanelTab = 'control' | 'info' | 'history'

const ASSET_NAMES: Record<string, string> = {
  BTC: 'Bitcoin',
  ETH: 'Ethereum',
  SOL: 'Solana',
  USDT: 'Tether',
}

export function CryptoAssetIcon({ asset, size = 'md' }: { asset: string; size?: 'sm' | 'md' }) {
  const sym = asset.toUpperCase()
  const dim = size === 'sm' ? 'w-7 h-7 text-[11px]' : 'w-9 h-9 text-xs'
  const palette: Record<string, string> = {
    BTC: 'bg-amber-500/20 text-amber-400 border-amber-500/40',
    ETH: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
    SOL: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  }
  const glyph: Record<string, string> = {
    BTC: '₿',
    ETH: 'Ξ',
    SOL: '◎',
  }
  return (
    <span
      className={`${dim} rounded-full border font-bold inline-flex items-center justify-center shrink-0 ${
        palette[sym] ?? 'bg-white/[0.06] text-slate-200 border-white/[0.12]'
      }`}
    >
      {glyph[sym] ?? sym.slice(0, 2)}
    </span>
  )
}

export function normalizeMarketStatus(status: string): string {
  const s = (status || 'UNKNOWN').toUpperCase()
  if (s === 'MARKET_STATUS_ACTIVE' || s === 'ACTIVE' || s === 'LIVE') return 'ACTIVE'
  if (s === 'MARKET_STATUS_HALTED' || s === 'HALTED') return 'HALTED'
  if (s === 'MARKET_STATUS_RECONCILIATION' || s === 'RECONCILIATION') return 'RECONCILIATION'
  return s
}

export function getMarketStatusBadge(status: string): { label: string; cls: string; dotCls: string } {
  const s = normalizeMarketStatus(status)
  if (s === 'ACTIVE') {
    return {
      label: 'ACTIVE',
      cls: 'bg-[#00C995]/15 text-[#00C995] border-[#00C995]/30',
      dotCls: 'bg-[#00C995]',
    }
  }
  if (s === 'HALTED') {
    return {
      label: 'HALTED',
      cls: 'bg-red-500/15 text-red-400 border-red-500/30',
      dotCls: 'bg-red-400',
    }
  }
  if (s === 'RECONCILIATION') {
    return {
      label: 'RECONCILIATION',
      cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
      dotCls: 'bg-amber-400',
    }
  }
  return {
    label: s,
    cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    dotCls: 'bg-slate-400',
  }
}

export default function MarketControlPanel({
  market,
  initialAction,
  onClose,
  onActionSuccess,
}: MarketControlPanelProps) {
  const [activeTab, setActiveTab] = useState<PanelTab>('control')
  const [selectedAction, setSelectedAction] = useState<'halt' | 'resume'>('halt')
  const [reason, setReason] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  // Reconciliation state
  const [reconConfirmOpen, setReconConfirmOpen] = useState(false)
  const [reconGeneration, setReconGeneration] = useState('')
  const [reconChecksum, setReconChecksum] = useState('')
  const [reconSubmitting, setReconSubmitting] = useState(false)
  const [reconError, setReconError] = useState<string | null>(null)

  // History tab state
  const [history, setHistory] = useState<AdminOperationDTO[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)

  // Idempotency key tracking: reused across retries of the same logical operation
  const idempotencyKeyRef = useRef<string | null>(null)
  const opSignatureRef = useRef<string>('')

  useEffect(() => {
    if (!market) return
    const st = market.status.toUpperCase()
    if (initialAction) {
      setSelectedAction(initialAction)
    } else {
      setSelectedAction(st === 'HALTED' ? 'resume' : 'halt')
    }
    setReason('')
    setSubmitError(null)
    setReconError(null)
    idempotencyKeyRef.current = null
    opSignatureRef.current = ''
  }, [market?.id, market?.status, initialAction])

  useEffect(() => {
    if (activeTab !== 'history' || !market) return
    let cancelled = false
    setLoadingHistory(true)
    setHistoryError(null)
    adminApi
      .getOperations({ target_id: market.id, limit: 20 })
      .then((res) => {
        if (!cancelled) {
          setHistory(res.data.operations ?? [])
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHistoryError('Failed to load market operation history from /api/v1/admin/operations')
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeTab, market?.id])

  if (!market) {
    return (
      <aside className="rounded-xl border border-white/[0.08] bg-[#11161D] p-6 text-center text-xs text-slate-400">
        Select a trading pair from the Markets table to manage controls.
      </aside>
    )
  }

  const normalizedStatus = normalizeMarketStatus(market.status)
  const isAlreadyActive = normalizedStatus === 'ACTIVE'
  const isAlreadyHalted = normalizedStatus === 'HALTED'
  const isReconciliation = normalizedStatus === 'RECONCILIATION'
  const statusBadge = getMarketStatusBadge(market.status)

  const trimmedReason = reason.trim()
  const isReasonTooLong = reason.length > 250
  const isActionAllowed =
    (selectedAction === 'halt' && !isAlreadyHalted) ||
    (selectedAction === 'resume' && !isAlreadyActive)
  const canSubmit = trimmedReason.length > 0 && !isReasonTooLong && isActionAllowed && !submitting

  const getOrCreateKey = () => {
    const sig = `${market.id}:${selectedAction}:${trimmedReason}`
    if (!idempotencyKeyRef.current || opSignatureRef.current !== sig) {
      idempotencyKeyRef.current = createIdempotencyKey()
      opSignatureRef.current = sig
    }
    return idempotencyKeyRef.current
  }

  const handleConfirmSubmit = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    setSubmitError(null)
    const key = getOrCreateKey()

    try {
      if (selectedAction === 'halt') {
        await adminApi.haltMarket(market.id, trimmedReason, key)
        toast.success(`${market.symbol} halted`)
      } else {
        await adminApi.resumeMarket(market.id, trimmedReason, key)
        toast.success(`${market.symbol} resumed`)
      }
      idempotencyKeyRef.current = null
      opSignatureRef.current = ''
      setReason('')
      setConfirmOpen(false)
      onActionSuccess?.()
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string; message?: string } } })?.response?.data
          ?.error ||
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        `Failed to ${selectedAction} market`
      setSubmitError(msg)
      toast.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  const handleApproveReconciliation = async () => {
    if (reconSubmitting) return
    setReconSubmitting(true)
    setReconError(null)
    try {
      await adminApi.approveReconciliation(market.id, {
        generation: reconGeneration.trim() || undefined,
        manifest_checksum: reconChecksum.trim() || undefined,
      })
      toast.success(`Reconciliation approved for ${market.symbol}`)
      setReconConfirmOpen(false)
      setReconGeneration('')
      setReconChecksum('')
      onActionSuccess?.()
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { reason?: string; error?: string; message?: string } } })
          ?.response?.data?.reason ||
        (err as { response?: { data?: { error?: string; message?: string } } })?.response?.data
          ?.error ||
        'Reconciliation approval failed'
      setReconError(msg)
      toast.error(msg)
    } finally {
      setReconSubmitting(false)
    }
  }

  return (
    <>
      <aside className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5 flex flex-col gap-4">
        {/* Panel Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <CryptoAssetIcon asset={market.baseAsset} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-white">{market.symbol}</h3>
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${statusBadge.cls}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dotCls}`} />
                  {statusBadge.label}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {ASSET_NAMES[market.baseAsset] ?? market.baseAsset} /{' '}
                {ASSET_NAMES[market.quoteAsset] ?? market.quoteAsset}
              </p>
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close market panel"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/[0.08] text-xs font-medium">
          {(
            [
              { id: 'control', label: 'Market Control' },
              { id: 'info', label: 'Market Info' },
              { id: 'history', label: 'History' },
            ] as { id: PanelTab; label: string }[]
          ).map((tab) => {
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2 border-b-2 transition-colors ${
                  active
                    ? 'border-[#00C995] text-white'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* Tab 1: Market Control */}
        {activeTab === 'control' && (
          <div className="space-y-4">
            {/* Reconciliation Recovery Banner (only when status is RECONCILIATION) */}
            {isReconciliation && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <RotateCcw className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-amber-300">
                      Reconciliation Required
                    </p>
                    <p className="text-[11px] text-amber-200/80 mt-0.5">
                      Market is in RECONCILIATION mode. Approve recovery via the authenticated gateway proxy.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReconError(null)
                    setReconConfirmOpen(true)
                  }}
                  className="w-full py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F14] text-xs font-semibold transition-colors"
                >
                  Approve Reconciliation
                </button>
              </div>
            )}

            {/* Action Radio Cards */}
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={isAlreadyHalted}
                onClick={() => setSelectedAction('halt')}
                className={`w-full text-left rounded-xl border p-3.5 transition-colors flex items-center justify-between gap-3 ${
                  selectedAction === 'halt' && !isAlreadyHalted
                    ? 'border-[#00C995]/50 bg-[#00C995]/[0.07]'
                    : 'border-white/[0.08] bg-[#0D1218] hover:border-white/[0.15]'
                } ${isAlreadyHalted ? 'opacity-45 cursor-not-allowed' : ''}`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-9 h-9 rounded-lg bg-[#00C995]/15 text-[#00C995] flex items-center justify-center shrink-0">
                    <Pause className="w-4 h-4" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-white">Halt Market</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Stop trading for this pair (new orders will be rejected).
                    </p>
                  </div>
                </div>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    selectedAction === 'halt' && !isAlreadyHalted
                      ? 'border-[#00C995]'
                      : 'border-slate-600'
                  }`}
                >
                  {selectedAction === 'halt' && !isAlreadyHalted && (
                    <span className="w-2 h-2 rounded-full bg-[#00C995]" />
                  )}
                </span>
              </button>

              <button
                type="button"
                disabled={isAlreadyActive}
                onClick={() => setSelectedAction('resume')}
                className={`w-full text-left rounded-xl border p-3.5 transition-colors flex items-center justify-between gap-3 ${
                  selectedAction === 'resume' && !isAlreadyActive
                    ? 'border-[#00C995]/50 bg-[#00C995]/[0.07]'
                    : 'border-white/[0.08] bg-[#0D1218] hover:border-white/[0.15]'
                } ${isAlreadyActive ? 'opacity-45 cursor-not-allowed' : ''}`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-9 h-9 rounded-lg bg-white/[0.05] text-slate-300 flex items-center justify-center shrink-0">
                    <Play className="w-4 h-4" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-white">Resume Market</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Resume trading for this pair.
                    </p>
                  </div>
                </div>
                <span
                  className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                    selectedAction === 'resume' && !isAlreadyActive
                      ? 'border-[#00C995]'
                      : 'border-slate-600'
                  }`}
                >
                  {selectedAction === 'resume' && !isAlreadyActive && (
                    <span className="w-2 h-2 rounded-full bg-[#00C995]" />
                  )}
                </span>
              </button>
            </div>

            {/* Required Reason Field */}
            <div>
              <label
                htmlFor="market-control-reason"
                className="block text-xs font-medium text-white mb-1.5"
              >
                Reason <span className="text-red-400">*</span>
              </label>
              <textarea
                id="market-control-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  selectedAction === 'halt'
                    ? 'Enter reason for halting this market...'
                    : 'Enter reason for resuming this market...'
                }
                className="w-full rounded-lg bg-[#0B0F14] border border-white/[0.1] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00C995]/50"
              />
              <div className="mt-1 flex items-center justify-between text-[11px]">
                <span className={isReasonTooLong ? 'text-red-400' : 'text-slate-500'}>
                  {isReasonTooLong
                    ? 'Reason must be 250 characters or fewer.'
                    : trimmedReason.length === 0
                      ? 'Reason is required before submitting.'
                      : 'Ready to submit'}
                </span>
                <span className={isReasonTooLong ? 'text-red-400' : 'text-slate-500'}>
                  {reason.length} / 250
                </span>
              </div>
            </div>

            {/* Idempotency Info */}
            <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>This action is idempotent and will be recorded in the audit log.</span>
            </p>

            {/* Primary Submit Button */}
            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => {
                setSubmitError(null)
                setConfirmOpen(true)
              }}
              className="w-full py-2.5 px-4 rounded-lg bg-[#00C995] hover:bg-[#00b384] disabled:bg-[#00C995]/25 disabled:text-[#00C995]/60 text-[#071014] text-xs font-semibold transition-colors inline-flex items-center justify-center gap-2"
            >
              {selectedAction === 'halt' ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>Halt Market</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Resume Market</span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Tab 2: Market Info */}
        {activeTab === 'info' && (
          <div className="rounded-lg border border-white/[0.06] bg-[#0D1218] p-4 space-y-2.5 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-400">Market Symbol</span>
              <span className="text-white font-medium">{market.symbol}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Market ID</span>
              <span className="text-white font-mono">{market.id}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Base / Quote</span>
              <span className="text-white">
                {market.baseAsset} / {market.quoteAsset}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Trading Status</span>
              <span className="text-white">{market.status}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">24h Quote Volume</span>
              <span className="text-white font-mono">
                {market.quoteVolume24h ?? market.volume24h ?? '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Tick Size</span>
              <span className="text-white font-mono">{market.tickSize ?? '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Lot Size</span>
              <span className="text-white font-mono">{market.lotSize ?? '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Min Quantity</span>
              <span className="text-white font-mono">{market.minQuantity ?? '—'}</span>
            </div>
          </div>
        )}

        {/* Tab 3: History */}
        {activeTab === 'history' && (
          <div className="space-y-2.5 text-xs">
            {loadingHistory ? (
              <div className="py-8 text-center text-slate-400">Loading market history...</div>
            ) : historyError ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-300">
                {historyError}
              </div>
            ) : history.length === 0 ? (
              <div className="py-8 text-center text-slate-500">
                No admin operations recorded for {market.symbol} yet.
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {history.map((op) => (
                  <div
                    key={op.operation_id}
                    className="rounded-lg border border-white/[0.06] bg-[#0D1218] p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">{op.operation_type}</span>
                      <span className="text-[11px] text-[#00C995]">{op.status}</span>
                    </div>
                    {op.reason && <p className="text-slate-300">{op.reason}</p>}
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Admin: {op.admin_id.slice(0, 8)}</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(op.created_at).toLocaleString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Halt / Resume Confirmation Modal */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Market Action"
        >
          <div className="w-full max-w-md rounded-xl border border-white/[0.1] bg-[#11161D] p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-semibold text-white">
              Confirm {selectedAction === 'halt' ? 'Halt Market' : 'Resume Market'}
            </h3>
            <div className="rounded-lg border border-white/[0.08] bg-[#0D1218] p-3.5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Market</span>
                <span className="font-semibold text-white">{market.symbol}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Action</span>
                <span className="font-semibold text-white uppercase">{selectedAction}</span>
              </div>
              <div>
                <span className="text-slate-400 block mb-1">Reason</span>
                <p className="text-slate-200">{trimmedReason}</p>
              </div>
            </div>

            {submitError && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="px-3.5 py-2 rounded-lg bg-[#161B22] border border-white/[0.1] text-xs font-medium text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmSubmit()}
                className="px-4 py-2 rounded-lg bg-[#00C995] hover:bg-[#00b384] disabled:opacity-50 text-[#071014] text-xs font-semibold"
              >
                {submitting ? 'Submitting...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reconciliation Approval Modal */}
      {reconConfirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Reconciliation Approval"
        >
          <div className="w-full max-w-md rounded-xl border border-white/[0.1] bg-[#11161D] p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-white">Approve Reconciliation</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Market: <span className="text-white font-semibold">{market.symbol}</span>
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 mb-1">Generation (if required)</label>
                <input
                  type="text"
                  value={reconGeneration}
                  onChange={(e) => setReconGeneration(e.target.value)}
                  placeholder="e.g. gen-BTC-USDT"
                  className="w-full rounded-lg bg-[#0B0F14] border border-white/[0.1] px-3 py-2 text-white placeholder:text-slate-500"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">Manifest Checksum (if required)</label>
                <input
                  type="text"
                  value={reconChecksum}
                  onChange={(e) => setReconChecksum(e.target.value)}
                  placeholder="SHA-256 hex checksum"
                  className="w-full rounded-lg bg-[#0B0F14] border border-white/[0.1] px-3 py-2 text-white font-mono placeholder:text-slate-500"
                />
              </div>
            </div>

            {reconError && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {reconError}
              </div>
            )}

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                disabled={reconSubmitting}
                onClick={() => setReconConfirmOpen(false)}
                className="px-3.5 py-2 rounded-lg bg-[#161B22] border border-white/[0.1] text-xs font-medium text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reconSubmitting}
                onClick={() => void handleApproveReconciliation()}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0B0F14] text-xs font-semibold"
              >
                {reconSubmitting ? 'Approving...' : 'Confirm Approval'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
