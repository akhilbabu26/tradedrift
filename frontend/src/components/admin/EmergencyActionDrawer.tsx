import { useState, useEffect } from 'react'
import { AlertTriangle, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import SlideOverDrawer from '../common/SlideOverDrawer'
import { adminApi, createIdempotencyKey } from '../../api/admin'

export type EmergencyActionType = 'halt_market' | 'suspend_user'

interface EmergencyActionDrawerProps {
  isOpen: boolean
  actionType: EmergencyActionType | null
  onClose: () => void
  onSuccess: () => void
}

const MARKET_OPTIONS = ['BTC-USDT', 'ETH-USDT', 'SOL-USDT']

/**
 * Confirmation + required-reason drawer for emergency admin mutations.
 * Preserves the exact same Idempotency-Key across retries of the same logical operation.
 */
export default function EmergencyActionDrawer({
  isOpen,
  actionType,
  onClose,
  onSuccess,
}: EmergencyActionDrawerProps) {
  const [target, setTarget] = useState('')
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState('')

  // Reset form & mint a fresh Idempotency-Key only when opening a new logical operation
  useEffect(() => {
    if (!isOpen || !actionType) return
    setTarget(actionType === 'halt_market' ? 'BTC-USDT' : '')
    setReason('')
    setConfirmed(false)
    setError('')
    setIdempotencyKey(createIdempotencyKey())
  }, [isOpen, actionType])

  // Mint a new key if the admin switches the target or action
  const handleTargetChange = (val: string) => {
    setTarget(val)
    setError('')
    setIdempotencyKey(createIdempotencyKey())
  }

  const isHalt = actionType === 'halt_market'
  const title = isHalt ? 'Halt Market' : 'Suspend User'
  const subtitle = isHalt
    ? 'Immediately pause matching engine loop for a trading pair'
    : 'Block user account and revoke all active sessions'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    const cleanTarget = target.trim()
    const cleanReason = reason.trim()

    if (!cleanTarget) {
      setError(isHalt ? 'Select a market pair.' : 'Enter the target User UUID.')
      return
    }
    if (cleanReason.length < 3) {
      setError('A clear reason (at least 3 characters) is required for the audit log.')
      return
    }
    if (!confirmed) {
      setError('Please check the confirmation box before executing this action.')
      return
    }

    setSubmitting(true)
    try {
      // Reuse the exact same idempotencyKey if this is a retry after a failure
      const key = idempotencyKey || createIdempotencyKey()
      if (!idempotencyKey) setIdempotencyKey(key)

      if (isHalt) {
        await adminApi.haltMarket(cleanTarget, cleanReason, key)
        toast.success(`Market ${cleanTarget} halted`)
      } else {
        await adminApi.suspendUser(cleanTarget, cleanReason, key)
        toast.success(`User ${cleanTarget} suspended`)
      }
      onSuccess()
      onClose()
    } catch (err: unknown) {
      const apiErr = err as { response?: { data?: { message?: string; error?: string } }; message?: string }
      const msg =
        apiErr?.response?.data?.message ||
        apiErr?.response?.data?.error ||
        apiErr?.message ||
        'Operation failed — you can safely retry with the same Idempotency-Key.'
      setError(msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <SlideOverDrawer isOpen={isOpen} onClose={onClose} title={title} subtitle={subtitle}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-200 leading-relaxed">
          <AlertTriangle size={16} className="text-amber-400 flex-shrink-0 mt-0.5" />
          <span>
            This action is recorded in the immutable admin audit log and takes effect immediately.
          </span>
        </div>

        {isHalt ? (
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Target Market
            </label>
            <select
              value={target}
              onChange={(e) => handleTargetChange(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[#090d10] border border-[#252d32] text-sm text-white focus:outline-none focus:border-[#00C995]"
            >
              {MARKET_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              Target User ID (UUID)
            </label>
            <input
              type="text"
              value={target}
              onChange={(e) => handleTargetChange(e.target.value)}
              placeholder="e.g. 0195f1e2-..."
              className="w-full h-10 px-3 rounded-xl bg-[#090d10] border border-[#252d32] text-sm text-white placeholder-slate-600 focus:outline-none focus:border-[#00C995]"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            Reason (Required for Audit Trail)
          </label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              isHalt
                ? 'e.g. Abnormal volatility / matching engine maintenance'
                : 'e.g. Suspected market manipulation or security hold'
            }
            className="w-full p-3 rounded-xl bg-[#090d10] border border-[#252d32] text-sm text-white placeholder-slate-600 focus:outline-none focus:border-[#00C995]"
          />
        </div>

        <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 rounded border-[#252d32] bg-[#090d10] text-[#00C995]"
          />
          <span>
            I confirm I want to {isHalt ? `halt ${target}` : `suspend ${target || 'this user'}`}.
          </span>
        </label>

        {idempotencyKey && (
          <div className="text-[11px] font-mono text-slate-500 truncate">
            Idempotency-Key: {idempotencyKey}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400">
            {error}
          </div>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="flex-1 h-10 rounded-xl border border-[#252d32] text-sm font-medium text-slate-300 hover:text-white hover:bg-white/[0.04] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="flex-1 h-10 rounded-xl bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            {submitting && <Loader2 size={15} className="animate-spin" />}
            <span>{submitting ? 'Executing...' : isHalt ? 'Confirm Halt' : 'Confirm Suspend'}</span>
          </button>
        </div>
      </form>
    </SlideOverDrawer>
  )
}
