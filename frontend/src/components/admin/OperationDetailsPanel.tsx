import { useState } from 'react'
import {
  CheckCircle2,
  XCircle,
  Clock,
  Pause,
  Play,
  Ban,
  Snowflake,
  ShieldCheck,
  FileText,
  Copy,
  Check,
  X,
  Layers,
  User as UserIcon,
  Code2,
} from 'lucide-react'
import toast from 'react-hot-toast'
import type { AdminOperationDTO } from '../../api/admin'

interface OperationDetailsPanelProps {
  operation: AdminOperationDTO | null
  onClose?: () => void
}

export function getOperationMeta(opType: string): {
  label: string
  icon: typeof Pause
  iconCls: string
} {
  switch (opType.toUpperCase()) {
    case 'HALT_MARKET':
      return { label: 'Halt Market', icon: Pause, iconCls: 'text-red-400' }
    case 'RESUME_MARKET':
      return { label: 'Resume Market', icon: Play, iconCls: 'text-[#00C995]' }
    case 'SUSPEND_USER':
      return { label: 'Suspend User', icon: Ban, iconCls: 'text-red-400' }
    case 'UNSUSPEND_USER':
      return { label: 'Unsuspend User', icon: ShieldCheck, iconCls: 'text-[#00C995]' }
    case 'FREEZE_WALLET':
      return { label: 'Freeze Wallet', icon: Snowflake, iconCls: 'text-sky-400' }
    case 'UNFREEZE_WALLET':
      return { label: 'Unfreeze Wallet', icon: Play, iconCls: 'text-[#00C995]' }
    default:
      return {
        label: opType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        icon: FileText,
        iconCls: 'text-slate-300',
      }
  }
}

export function getOperationStatusBadge(status: string): {
  label: string
  cls: string
  dotCls: string
  isSuccess: boolean
  isFailed: boolean
} {
  const s = (status || 'UNKNOWN').toUpperCase()
  if (s === 'COMPLETED' || s === 'SUCCESS') {
    return {
      label: 'Success',
      cls: 'bg-[#00C995]/15 text-[#00C995] border-[#00C995]/30',
      dotCls: 'bg-[#00C995]',
      isSuccess: true,
      isFailed: false,
    }
  }
  if (s === 'FAILED') {
    return {
      label: 'Failed',
      cls: 'bg-red-500/15 text-red-400 border-red-500/30',
      dotCls: 'bg-red-400',
      isSuccess: false,
      isFailed: true,
    }
  }
  return {
    label: s.charAt(0) + s.slice(1).toLowerCase(),
    cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    dotCls: 'bg-amber-400',
    isSuccess: false,
    isFailed: false,
  }
}

function formatDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

function formatResultPayload(response: AdminOperationDTO['response']): string | null {
  if (response === undefined || response === null) return null
  if (typeof response === 'string') return response
  if (typeof response === 'object') {
    if ('message' in response && typeof response.message === 'string') {
      return response.message
    }
    if ('error' in response && typeof response.error === 'string') {
      return response.error
    }
    return JSON.stringify(response)
  }
  return String(response)
}

function getTransitionContext(op: AdminOperationDTO): {
  label: string
  from: string
  to: string
} | null {
  if (op.status.toUpperCase() !== 'COMPLETED') return null
  switch (op.operation_type.toUpperCase()) {
    case 'HALT_MARKET':
      return { label: 'Market Status', from: 'ACTIVE', to: 'HALTED' }
    case 'RESUME_MARKET':
      return { label: 'Market Status', from: 'HALTED', to: 'ACTIVE' }
    case 'SUSPEND_USER':
      return { label: 'Account Status', from: 'VERIFIED', to: 'SUSPENDED' }
    case 'UNSUSPEND_USER':
      return { label: 'Account Status', from: 'SUSPENDED', to: 'VERIFIED' }
    case 'FREEZE_WALLET':
      return { label: 'Wallet Status', from: 'ACTIVE', to: 'FROZEN' }
    case 'UNFREEZE_WALLET':
      return { label: 'Wallet Status', from: 'FROZEN', to: 'ACTIVE' }
    default:
      return null
  }
}

export default function OperationDetailsPanel({
  operation,
  onClose,
}: OperationDetailsPanelProps) {
  const [copiedKey, setCopiedKey] = useState(false)

  if (!operation) {
    return (
      <aside className="rounded-xl border border-white/[0.08] bg-[#11161D] p-6 text-center text-xs text-slate-400">
        Select an operation from the table to inspect its immutable audit trail.
      </aside>
    )
  }

  const meta = getOperationMeta(operation.operation_type)
  const ActionIcon = meta.icon
  const badge = getOperationStatusBadge(operation.status)
  const resultText = formatResultPayload(operation.response)
  const transition = getTransitionContext(operation)
  const idemKey = operation.idempotency_key

  const handleCopyKey = async () => {
    if (!idemKey || typeof navigator === 'undefined' || !navigator.clipboard) return
    try {
      await navigator.clipboard.writeText(idemKey)
      setCopiedKey(true)
      toast.success('Idempotency key copied')
      window.setTimeout(() => setCopiedKey(false), 1800)
    } catch {
      toast.error('Failed to copy idempotency key')
    }
  }

  return (
    <aside className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5 flex flex-col gap-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
        <h3 className="text-base font-semibold text-white">Operation Details</h3>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close operation details"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Operation Summary */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
              badge.isFailed
                ? 'bg-red-500/15 text-red-400'
                : badge.isSuccess
                  ? 'bg-[#00C995]/15 text-[#00C995]'
                  : 'bg-amber-500/15 text-amber-400'
            }`}
          >
            {badge.isFailed ? (
              <XCircle className="w-5 h-5" />
            ) : badge.isSuccess ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : (
              <Clock className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-white truncate">{meta.label}</h4>
            <p className="text-xs font-mono text-slate-400 truncate">{operation.operation_id}</p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border shrink-0 ${badge.cls}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${badge.dotCls}`} />
          {badge.label}
        </span>
      </div>

      {/* Metadata Fields */}
      <div className="space-y-2.5 text-xs pt-1">
        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-400">Action Type</span>
          <span className="inline-flex items-center gap-1.5 text-white font-medium">
            <ActionIcon className={`w-3.5 h-3.5 ${meta.iconCls}`} />
            {meta.label}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-400">Target</span>
          <span className="inline-flex items-center gap-1.5 text-white font-mono">
            <Layers className="w-3.5 h-3.5 text-slate-400" />
            {operation.target_id}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-400">Performed By</span>
          <span className="inline-flex items-center gap-1.5 text-slate-200 font-mono">
            <UserIcon className="w-3.5 h-3.5 text-slate-400" />
            {operation.admin_email || operation.admin_id}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-400">Timestamp</span>
          <span className="inline-flex items-center gap-1.5 text-slate-200">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            {formatDateTime(operation.created_at)}
          </span>
        </div>

        <div className="flex items-start justify-between gap-3">
          <span className="text-slate-400 shrink-0">Reason</span>
          <span className="text-slate-200 text-right break-words">
            {operation.reason || '—'}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-slate-400">Idempotency Key</span>
          {idemKey ? (
            <span className="inline-flex items-center gap-1.5 font-mono text-slate-200">
              <Code2 className="w-3.5 h-3.5 text-slate-400" />
              <span>{idemKey.length > 16 ? `${idemKey.slice(0, 14)}…` : idemKey}</span>
              <button
                type="button"
                onClick={() => void handleCopyKey()}
                aria-label="Copy idempotency key"
                className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/[0.06]"
              >
                {copiedKey ? (
                  <Check className="w-3.5 h-3.5 text-[#00C995]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </span>
          ) : (
            <span className="text-slate-500">Not exposed by API</span>
          )}
        </div>
      </div>

      {/* Result Section */}
      <div className="pt-3 border-t border-white/[0.06] space-y-2">
        <h4 className="text-xs font-semibold text-white">Result</h4>
        {resultText ? (
          <div
            className={`rounded-lg border px-3 py-2.5 text-xs flex items-start gap-2 ${
              badge.isFailed
                ? 'border-red-500/30 bg-red-500/10 text-red-300'
                : 'border-[#00C995]/30 bg-[#00C995]/10 text-[#00C995]'
            }`}
          >
            {badge.isFailed ? (
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="break-words">{resultText}</span>
          </div>
        ) : (
          <div className="rounded-lg border border-white/[0.06] bg-[#0D1218] px-3 py-2.5 text-xs text-slate-500">
            No response payload recorded for this operation.
          </div>
        )}
      </div>

      {/* Related Context Section */}
      <div className="pt-3 border-t border-white/[0.06] space-y-2">
        <h4 className="text-xs font-semibold text-white">Related Context</h4>

        {transition && (
          <div className="rounded-lg border border-white/[0.06] bg-[#0D1218] px-3 py-2.5 flex items-center justify-between text-xs">
            <span className="text-slate-300">{transition.label}</span>
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
              <span className="text-[#00C995]">{transition.from}</span>
              <span className="text-slate-500">→</span>
              <span className="text-red-400">{transition.to}</span>
            </span>
          </div>
        )}

        <div className="rounded-lg border border-white/[0.06] bg-[#0D1218] px-3 py-2.5 flex items-center justify-between text-xs">
          <div>
            <p className="text-white font-medium">Audit Log Entry</p>
            <p className="text-[11px] text-slate-500">Recorded and immutable</p>
          </div>
          <span className="px-2 py-0.5 rounded bg-white/[0.05] text-[10px] font-medium text-slate-400">
            Read-Only
          </span>
        </div>
      </div>
    </aside>
  )
}
