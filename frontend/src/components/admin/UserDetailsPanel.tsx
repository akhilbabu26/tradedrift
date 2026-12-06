import { useState, useEffect, useMemo, useRef } from 'react'
import {
  Mail,
  Users,
  Calendar,
  Clock,
  Ban,
  CheckCircle2,
  Snowflake,
  Play,
  X,
  AlertTriangle,
  User as UserIcon,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  adminApi,
  createIdempotencyKey,
  type AdminUserSummary,
  type AdminOperationDTO,
} from '../../api/admin'
import { CryptoAssetIcon } from './MarketControlPanel'

export const SUPPORTED_WALLET_ASSETS = ['USDT', 'BTC', 'ETH', 'SOL'] as const
export type SupportedWalletAsset = (typeof SUPPORTED_WALLET_ASSETS)[number]

type UserTab = 'overview' | 'wallets' | 'activity'

type PendingMutation =
  | { kind: 'suspend' }
  | { kind: 'unsuspend' }
  | { kind: 'freeze_wallet'; asset: SupportedWalletAsset }
  | { kind: 'unfreeze_wallet'; asset: SupportedWalletAsset }

interface UserDetailsPanelProps {
  user: AdminUserSummary | null
  onClose?: () => void
  onMutationSuccess?: () => void
}

export function getUserStatusBadge(status: string): { label: string; cls: string; dotCls: string } {
  const s = (status || 'UNKNOWN').toUpperCase()
  if (s === 'VERIFIED' || s === 'ACTIVE') {
    return {
      label: s === 'VERIFIED' ? 'Active' : 'Active',
      cls: 'bg-[#00C995]/15 text-[#00C995] border-[#00C995]/30',
      dotCls: 'bg-[#00C995]',
    }
  }
  if (s === 'SUSPENDED' || s === 'BANNED') {
    return {
      label: s === 'BANNED' ? 'Banned' : 'Suspended',
      cls: 'bg-red-500/15 text-red-400 border-red-500/30',
      dotCls: 'bg-red-400',
    }
  }
  return {
    label: s.replace(/_/g, ' '),
    cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    dotCls: 'bg-amber-400',
  }
}

function formatDateTime(iso?: string): string {
  if (!iso) return 'Never'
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

export default function UserDetailsPanel({
  user,
  onClose,
  onMutationSuccess,
}: UserDetailsPanelProps) {
  const [activeTab, setActiveTab] = useState<UserTab>('overview')
  const [operations, setOperations] = useState<AdminOperationDTO[]>([])
  const [loadingOps, setLoadingOps] = useState(false)
  const [opsError, setOpsError] = useState<string | null>(null)

  const [pendingMutation, setPendingMutation] = useState<PendingMutation | null>(null)
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const idempotencyKeyRef = useRef<string | null>(null)
  const opSignatureRef = useRef<string>('')

  const fetchUserOperations = async (userId: string) => {
    setLoadingOps(true)
    setOpsError(null)
    try {
      const res = await adminApi.getOperations({ target_id: userId, limit: 25 })
      setOperations(res.data.operations ?? [])
    } catch {
      setOpsError('Failed to load user administrative activity from /api/v1/admin/operations')
    } finally {
      setLoadingOps(false)
    }
  }

  useEffect(() => {
    if (!user) {
      setOperations([])
      return
    }
    void fetchUserOperations(user.user_id)
  }, [user?.user_id])

  // Derive known per-asset wallet status from admin_operations (no GET wallets endpoint exists)
  const walletStatusByAsset = useMemo(() => {
    const map = new Map<SupportedWalletAsset, 'ACTIVE' | 'FROZEN' | 'UNKNOWN'>()
    for (const asset of SUPPORTED_WALLET_ASSETS) {
      map.set(asset, 'UNKNOWN')
    }
    // operations are ordered newest first; pick the latest WALLET_FREEZE / WALLET_UNFREEZE mentioning asset
    for (const op of operations) {
      const opType = op.operation_type.toUpperCase()
      if (opType !== 'WALLET_FREEZE' && opType !== 'WALLET_UNFREEZE') continue
      const text = `${op.reason ?? ''} ${op.target_id}`.toUpperCase()
      for (const asset of SUPPORTED_WALLET_ASSETS) {
        if (map.get(asset) !== 'UNKNOWN') continue
        if (text.includes(asset)) {
          map.set(asset, opType === 'WALLET_FREEZE' ? 'FROZEN' : 'ACTIVE')
        }
      }
    }
    return map
  }, [operations])

  if (!user) {
    return (
      <aside className="rounded-xl border border-white/[0.08] bg-[#11161D] p-6 text-center text-xs text-slate-400">
        Select a user from the Users table to manage account access and asset wallets.
      </aside>
    )
  }

  const normalizedStatus = user.status.toUpperCase()
  const isSuspended = normalizedStatus === 'SUSPENDED' || normalizedStatus === 'BANNED'
  const statusBadge = getUserStatusBadge(user.status)

  const trimmedReason = reason.trim()
  const isReasonValid = trimmedReason.length > 0 && reason.length <= 250

  const openMutationModal = (mut: PendingMutation) => {
    setPendingMutation(mut)
    setReason('')
    setSubmitError(null)
    idempotencyKeyRef.current = null
    opSignatureRef.current = ''
  }

  const getOrCreateKey = (mut: PendingMutation) => {
    const assetPart = 'asset' in mut ? mut.asset : ''
    const sig = `${user.user_id}:${mut.kind}:${assetPart}:${trimmedReason}`
    if (!idempotencyKeyRef.current || opSignatureRef.current !== sig) {
      idempotencyKeyRef.current = createIdempotencyKey()
      opSignatureRef.current = sig
    }
    return idempotencyKeyRef.current
  }

  const handleConfirmMutation = async () => {
    if (!pendingMutation || !isReasonValid || submitting) return
    setSubmitting(true)
    setSubmitError(null)
    const key = getOrCreateKey(pendingMutation)

    try {
      if (pendingMutation.kind === 'suspend') {
        await adminApi.suspendUser(user.user_id, trimmedReason, key)
        toast.success(`User ${user.username} suspended`)
      } else if (pendingMutation.kind === 'unsuspend') {
        await adminApi.unsuspendUser(user.user_id, trimmedReason, key)
        toast.success(`User ${user.username} unsuspended`)
      } else if (pendingMutation.kind === 'freeze_wallet') {
        await adminApi.freezeWallet(user.user_id, pendingMutation.asset, trimmedReason, key)
        toast.success(`${pendingMutation.asset} wallet frozen for ${user.username}`)
      } else if (pendingMutation.kind === 'unfreeze_wallet') {
        await adminApi.unfreezeWallet(user.user_id, pendingMutation.asset, trimmedReason, key)
        toast.success(`${pendingMutation.asset} wallet unfrozen for ${user.username}`)
      }

      idempotencyKeyRef.current = null
      opSignatureRef.current = ''
      setPendingMutation(null)
      setReason('')
      await fetchUserOperations(user.user_id)
      onMutationSuccess?.()
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string; message?: string } } })?.response?.data
          ?.error ||
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Operation failed'
      setSubmitError(msg)
      toast.error(msg)
    } finally {
      setSubmitting(false)
    }
  }

  const renderWalletsList = () => (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-white">Wallets (4 Assets)</h4>
        <span className="text-[11px] text-slate-500">Balances not exposed by admin API</span>
      </div>

      <div className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.06] bg-[#0D1218]">
        {SUPPORTED_WALLET_ASSETS.map((asset) => {
          const wStatus = walletStatusByAsset.get(asset) ?? 'UNKNOWN'
          return (
            <div
              key={asset}
              className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CryptoAssetIcon asset={asset} size="sm" />
                <div>
                  <span className="font-semibold text-white block">{asset}</span>
                  <span className="text-[11px] text-slate-500 font-mono">Balance: —</span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {wStatus === 'FROZEN' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-red-500/15 text-red-400 border-red-500/30">
                    <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                    Frozen
                  </span>
                ) : wStatus === 'ACTIVE' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-[#00C995]/15 text-[#00C995] border-[#00C995]/30">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#00C995]" />
                    Active
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border bg-slate-500/15 text-slate-400 border-slate-500/30">
                    Unverified
                  </span>
                )}

                {wStatus !== 'FROZEN' && (
                  <button
                    type="button"
                    onClick={() => openMutationModal({ kind: 'freeze_wallet', asset })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#161B22] border border-white/[0.1] text-slate-200 hover:text-white hover:bg-white/[0.06] text-[11px] font-medium"
                  >
                    <Snowflake className="w-3 h-3" />
                    <span>Freeze</span>
                  </button>
                )}
                {wStatus !== 'ACTIVE' && (
                  <button
                    type="button"
                    onClick={() => openMutationModal({ kind: 'unfreeze_wallet', asset })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#161B22] border border-white/[0.1] text-slate-200 hover:text-white hover:bg-white/[0.06] text-[11px] font-medium"
                  >
                    <Play className="w-3 h-3" />
                    <span>Unfreeze</span>
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )

  return (
    <>
      <aside className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5 flex flex-col gap-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-white/[0.06] border border-white/[0.1] flex items-center justify-center text-slate-300 shrink-0">
              <UserIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-white truncate">{user.username}</h3>
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${statusBadge.cls}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dotCls}`} />
                  {statusBadge.label}
                </span>
              </div>
              <p className="text-xs font-mono text-slate-400 truncate mt-0.5">{user.user_id}</p>
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close user details"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Tabs */}
        <div className="flex border-b border-white/[0.08] text-xs font-medium">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'wallets', label: 'Wallets' },
              { id: 'activity', label: 'Activity' },
            ] as { id: UserTab; label: string }[]
          ).map((tab) => {
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 border-b-2 transition-colors ${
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

        {/* Tab 1: Overview */}
        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="flex items-start gap-2.5">
                <Mail className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <span className="text-slate-500 block">Email</span>
                  <span className="text-slate-200 break-all">{user.email}</span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Users className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                <div>
                  <span className="text-slate-500 block">Role</span>
                  <span className="text-slate-200 capitalize">{user.role}</span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Calendar className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                <div>
                  <span className="text-slate-500 block">Joined</span>
                  <span className="text-slate-200">{formatDateTime(user.created_at)}</span>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Clock className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                <div>
                  <span className="text-slate-500 block">Last Login</span>
                  <span className="text-slate-200">{formatDateTime(user.last_login_at)}</span>
                </div>
              </div>
            </div>

            {/* Account Actions */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-white">Account Actions</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isSuspended}
                  onClick={() => openMutationModal({ kind: 'suspend' })}
                  className="rounded-lg border border-red-500/35 bg-red-500/10 hover:bg-red-500/15 disabled:opacity-40 disabled:cursor-not-allowed p-2.5 text-left transition-colors"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-400">
                    <Ban className="w-3.5 h-3.5" />
                    <span>Suspend User</span>
                  </span>
                  <span className="block text-[11px] text-slate-400 mt-0.5">
                    Block user access and revoke sessions.
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!isSuspended}
                  onClick={() => openMutationModal({ kind: 'unsuspend' })}
                  className="rounded-lg border border-[#00C995]/35 bg-[#00C995]/10 hover:bg-[#00C995]/15 disabled:opacity-40 disabled:cursor-not-allowed p-2.5 text-left transition-colors"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00C995]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Unsuspend User</span>
                  </span>
                  <span className="block text-[11px] text-slate-400 mt-0.5">
                    Restore user access.
                  </span>
                </button>
              </div>
            </div>

            {renderWalletsList()}
          </div>
        )}

        {/* Tab 2: Wallets */}
        {activeTab === 'wallets' && <div className="space-y-4">{renderWalletsList()}</div>}

        {/* Tab 3: Activity */}
        {activeTab === 'activity' && (
          <div className="space-y-3 text-xs">
            <div className="rounded-lg border border-white/[0.06] bg-[#0D1218] p-3 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-400">Account Created</span>
                <span className="text-slate-200">{formatDateTime(user.created_at)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Last Login</span>
                <span className="text-slate-200">{formatDateTime(user.last_login_at)}</span>
              </div>
            </div>

            <h4 className="text-xs font-semibold text-white">Administrative Operations</h4>
            {loadingOps ? (
              <div className="py-6 text-center text-slate-400">Loading user activity...</div>
            ) : opsError ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-300">
                {opsError}
              </div>
            ) : operations.length === 0 ? (
              <div className="py-6 text-center text-slate-500">
                No administrative operations recorded for this user.
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {operations.map((op) => (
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
                      <span>{formatDateTime(op.created_at)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Confirmation Modal */}
      {pendingMutation && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm User or Wallet Action"
        >
          <div className="w-full max-w-md rounded-xl border border-white/[0.1] bg-[#11161D] p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-semibold text-white">
              {pendingMutation.kind === 'suspend' && 'Confirm Suspend User'}
              {pendingMutation.kind === 'unsuspend' && 'Confirm Unsuspend User'}
              {pendingMutation.kind === 'freeze_wallet' && `Confirm Freeze ${pendingMutation.asset} Wallet`}
              {pendingMutation.kind === 'unfreeze_wallet' &&
                `Confirm Unfreeze ${pendingMutation.asset} Wallet`}
            </h3>

            <div className="rounded-lg border border-white/[0.08] bg-[#0D1218] p-3.5 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">Username</span>
                <span className="font-semibold text-white">{user.username}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">User ID</span>
                <span className="font-mono text-slate-300">{user.user_id}</span>
              </div>
              {'asset' in pendingMutation && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Asset</span>
                  <span className="font-semibold text-white">{pendingMutation.asset}</span>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="user-action-reason"
                className="block text-xs font-medium text-white mb-1.5"
              >
                Reason <span className="text-red-400">*</span>
              </label>
              <textarea
                id="user-action-reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Provide an audit-log reason (max 250 characters)..."
                className="w-full rounded-lg bg-[#0B0F14] border border-white/[0.1] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00C995]/50"
              />
              <div className="mt-1 flex justify-between text-[11px] text-slate-500">
                <span>
                  {reason.length > 250
                    ? 'Reason must be 250 characters or fewer.'
                    : trimmedReason.length === 0
                      ? 'Reason is required.'
                      : 'Idempotency-Key will be reused on retry.'}
                </span>
                <span>{reason.length} / 250</span>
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
                onClick={() => setPendingMutation(null)}
                className="px-3.5 py-2 rounded-lg bg-[#161B22] border border-white/[0.1] text-xs font-medium text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!isReasonValid || submitting}
                onClick={() => void handleConfirmMutation()}
                className="px-4 py-2 rounded-lg bg-[#00C995] hover:bg-[#00b384] disabled:opacity-50 text-[#071014] text-xs font-semibold"
              >
                {submitting ? 'Submitting...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
