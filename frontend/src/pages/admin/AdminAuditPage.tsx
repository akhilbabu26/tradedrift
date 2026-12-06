import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Layers,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Search,
  Download,
  ChevronLeft,
  ChevronRight,
  Eye,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  adminApi,
  type AdminOperationDTO,
  type OperationsOverviewResponse,
} from '../../api/admin'
import Sparkline from '../../components/dashboard/shared/Sparkline'
import OperationDetailsPanel, {
  getOperationMeta,
  getOperationStatusBadge,
} from '../../components/admin/OperationDetailsPanel'

const PAGE_SIZE = 10
const EXPORT_BATCH_SIZE = 100
const MAX_EXPORT_ROWS = 5000

type DateRangeKey = '24h' | '7d' | '30d' | 'all'

const ACTION_TYPE_OPTIONS = [
  { value: '', label: 'Action Type: All' },
  { value: 'HALT_MARKET', label: 'Halt Market' },
  { value: 'RESUME_MARKET', label: 'Resume Market' },
  { value: 'SUSPEND_USER', label: 'Suspend User' },
  { value: 'UNSUSPEND_USER', label: 'Unsuspend User' },
  { value: 'FREEZE_WALLET', label: 'Freeze Wallet' },
  { value: 'UNFREEZE_WALLET', label: 'Unfreeze Wallet' },
]

function escapeCsvCell(val: string): string {
  const safe = val.replace(/"/g, '""')
  return `"${safe}"`
}

function formatShortTimestamp(iso: string): string {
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

export default function AdminAuditPage() {
  const [operations, setOperations] = useState<AdminOperationDTO[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)

  const [overview30d, setOverview30d] = useState<OperationsOverviewResponse | null>(null)
  const [overview24h, setOverview24h] = useState<OperationsOverviewResponse | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [dateRange, setDateRange] = useState<DateRangeKey>('7d')

  const [loadingList, setLoadingList] = useState(true)
  const [loadingStats, setLoadingStats] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)

  const [selectedOpId, setSelectedOpId] = useState<string | null>(null)
  const inFlightRef = useRef(false)

  const fetchAuditData = useCallback(
    async (manual = false) => {
      if (inFlightRef.current) return
      inFlightRef.current = true
      if (manual) setRefreshing(true)
      setListError(null)

      try {
        const [opsRes, ov30Res, ov24Res] = await Promise.allSettled([
          adminApi.getOperations({
            operation_type: actionFilter || undefined,
            status: statusFilter || undefined,
            limit: PAGE_SIZE,
            offset: page * PAGE_SIZE,
          }),
          adminApi.getAnalyticsOverview(720),
          adminApi.getAnalyticsOverview(24),
        ])

        const isUnauth = (err: unknown) => {
          const s = (err as { response?: { status?: number } })?.response?.status
          return s === 401 || s === 403
        }

        if (
          (opsRes.status === 'rejected' && isUnauth(opsRes.reason)) ||
          (ov30Res.status === 'rejected' && isUnauth(ov30Res.reason))
        ) {
          setAuthError('Admin authorization required. Your session lacks admin privileges or has expired.')
          return
        }

        setAuthError(null)
        let anySuccess = false

        if (opsRes.status === 'fulfilled') {
          const rows = opsRes.value.data.operations ?? []
          setOperations(rows)
          setTotal(opsRes.value.data.total ?? rows.length)
          setSelectedOpId((prev) => {
            if (prev && rows.some((r) => r.operation_id === prev)) return prev
            return rows[0]?.operation_id ?? null
          })
          anySuccess = true
        } else {
          setListError('Failed to fetch audit operations from /api/v1/admin/operations')
        }

        if (ov30Res.status === 'fulfilled') {
          setOverview30d(ov30Res.value.data)
          anySuccess = true
        }
        if (ov24Res.status === 'fulfilled') {
          setOverview24h(ov24Res.value.data)
          anySuccess = true
        }

        if (anySuccess) {
          setLastUpdated(new Date())
        }
        if (manual) {
          if (anySuccess) toast.success('Audit log refreshed')
          else toast.error('Failed to refresh audit log')
        }
      } finally {
        setLoadingList(false)
        setLoadingStats(false)
        setRefreshing(false)
        inFlightRef.current = false
      }
    },
    [actionFilter, statusFilter, page]
  )

  useEffect(() => {
    void fetchAuditData(false)
  }, [fetchAuditData])

  const filterOperationLocally = useCallback(
    (op: AdminOperationDTO): boolean => {
      if (dateRange !== 'all') {
        const hours = dateRange === '24h' ? 24 : dateRange === '7d' ? 168 : 720
        const cutoff = Date.now() - hours * 3600_000
        const ts = new Date(op.created_at).getTime()
        if (!Number.isNaN(ts) && ts < cutoff) return false
      }
      const q = searchQuery.trim().toLowerCase()
      if (q) {
        const match =
          op.operation_id.toLowerCase().includes(q) ||
          op.admin_id.toLowerCase().includes(q) ||
          (op.admin_email ?? '').toLowerCase().includes(q) ||
          op.target_id.toLowerCase().includes(q) ||
          (op.reason ?? '').toLowerCase().includes(q)
        if (!match) return false
      }
      return true
    },
    [dateRange, searchQuery]
  )

  const visibleOperations = useMemo(
    () => operations.filter(filterOperationLocally),
    [operations, filterOperationLocally]
  )

  const selectedOperation = useMemo(
    () => operations.find((op) => op.operation_id === selectedOpId) ?? null,
    [operations, selectedOpId]
  )

  const sparklineBuckets = useMemo(() => {
    const totalByDay = new Map<string, number>()
    const okByDay = new Map<string, number>()
    const failByDay = new Map<string, number>()
    for (const op of operations) {
      const day = op.created_at.slice(0, 10)
      totalByDay.set(day, (totalByDay.get(day) ?? 0) + 1)
      if (op.status.toUpperCase() === 'COMPLETED') {
        okByDay.set(day, (okByDay.get(day) ?? 0) + 1)
      } else if (op.status.toUpperCase() === 'FAILED') {
        failByDay.set(day, (failByDay.get(day) ?? 0) + 1)
      }
    }
    const keys = Array.from(totalByDay.keys()).sort()
    return {
      total: keys.map((k) => totalByDay.get(k) ?? 0),
      ok: keys.map((k) => okByDay.get(k) ?? 0),
      fail: keys.map((k) => failByDay.get(k) ?? 0),
    }
  }, [operations])

  const handleExportCsv = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const collected: AdminOperationDTO[] = []
      let offset = 0
      let expectedTotal = Infinity
      let truncated = false

      while (offset < expectedTotal) {
        if (collected.length >= MAX_EXPORT_ROWS) {
          truncated = true
          break
        }
        const res = await adminApi.getOperations({
          operation_type: actionFilter || undefined,
          status: statusFilter || undefined,
          limit: EXPORT_BATCH_SIZE,
          offset,
        })
        const batch = res.data.operations ?? []
        expectedTotal = res.data.total ?? collected.length + batch.length
        collected.push(...batch)
        if (batch.length < EXPORT_BATCH_SIZE) break
        offset += EXPORT_BATCH_SIZE
      }

      const filtered = collected.filter(filterOperationLocally)
      if (filtered.length === 0) {
        toast.error('No matching audit records to export')
        return
      }

      const headers = [
        'OPERATION_ID',
        'ADMIN_ID',
        'ACTION_TYPE',
        'TARGET_ID',
        'STATUS',
        'REASON',
        'TIMESTAMP',
      ]
      const lines = [
        headers.join(','),
        ...filtered.map((op) =>
          [
            escapeCsvCell(op.operation_id),
            escapeCsvCell(op.admin_id),
            escapeCsvCell(op.operation_type),
            escapeCsvCell(op.target_id),
            escapeCsvCell(op.status),
            escapeCsvCell(op.reason ?? ''),
            escapeCsvCell(op.created_at),
          ].join(',')
        ),
      ]

      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'tradedrift-audit-operations.csv'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      toast.success(
        truncated
          ? `Exported first ${filtered.length} matching audit records (5,000-row client export cap)`
          : `Exported ${filtered.length} audit record(s) to CSV`
      )
    } catch {
      toast.error('Failed to export audit records to CSV')
    } finally {
      setExporting(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  if (authError) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-red-300">
        <h2 className="text-base font-semibold text-white">Authorization Error</h2>
        <p className="text-sm mt-1">{authError}</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Audit &amp; Operations Log
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Immutable record of all administrative operations
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchAuditData(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white transition-colors self-start sm:self-auto"
        >
          <span>Last updated: {formatHeaderTime(lastUpdated)}</span>
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#00C995]' : ''}`} />
        </button>
      </div>

      {/* Four KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-white/[0.05] text-slate-300 flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400">Total Operations</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {loadingStats && !overview30d
                    ? '—'
                    : (overview30d?.total_operations ?? total).toLocaleString()}
                </p>
                <p className="text-xs text-slate-400 mt-1">30-day window</p>
              </div>
            </div>
            <div className="w-16 h-9 shrink-0 self-end">
              {sparklineBuckets.total.length >= 2 && (
                <Sparkline data={sparklineBuckets.total} color="#00C995" height={34} />
              )}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#00C995]/15 text-[#00C995] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400">Successful</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {!overview30d
                    ? '—'
                    : (overview30d.completed_operations ?? 0).toLocaleString()}
                </p>
                <p className="text-xs text-[#00C995] mt-1">
                  {overview30d
                    ? `${overview30d.success_rate_percent.toFixed(1)}% success rate`
                    : 'Completed'}
                </p>
              </div>
            </div>
            <div className="w-16 h-9 shrink-0 self-end">
              {sparklineBuckets.ok.length >= 2 && (
                <Sparkline data={sparklineBuckets.ok} color="#00C995" height={34} />
              )}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-500/15 text-red-400 flex items-center justify-center shrink-0">
                <XCircle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400">Failed</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {!overview30d
                    ? '—'
                    : (overview30d.failed_operations ?? 0).toLocaleString()}
                </p>
                <p className="text-xs text-red-400 mt-1">30-day failures</p>
              </div>
            </div>
            <div className="w-16 h-9 shrink-0 self-end">
              {sparklineBuckets.fail.length >= 2 && (
                <Sparkline data={sparklineBuckets.fail} color="#EF4444" height={34} />
              )}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#00C995]/15 text-[#00C995] flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">Last 24 Hours</p>
              <p className="text-2xl font-bold text-white mt-1">
                {!overview24h
                  ? '—'
                  : (overview24h.total_operations ?? 0).toLocaleString()}
              </p>
              <p className="text-xs text-[#00C995] mt-1">Recent 24h volume</p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Operations Table (Left) + Operation Details Panel (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-8 rounded-xl border border-white/[0.08] bg-[#11161D] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-white">Operations</h2>
                <span className="text-xs font-medium text-slate-400">
                  ({total.toLocaleString()})
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                All administrative actions with full audit trail
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={exporting || loadingList}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161B22] border border-white/[0.1] text-xs font-medium text-white hover:bg-white/[0.06] disabled:opacity-50 self-start sm:self-auto"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
            </button>
          </div>

          {/* Search & Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by operation ID, admin, or target..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0B0F14] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00C995]/50"
              />
            </div>

            <select
              aria-label="Filter by action type"
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value)
                setPage(0)
              }}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              {ACTION_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value || 'all'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(0)
              }}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              <option value="">Status: All</option>
              <option value="COMPLETED">Status: Success</option>
              <option value="FAILED">Status: Failed</option>
            </select>

            <select
              aria-label="Filter by date range"
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value as DateRangeKey)}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              <option value="24h">Last 24 Hours</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="all">All Time</option>
            </select>
          </div>

          {/* Operations Table */}
          {loadingList ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Loading audit operations...
            </div>
          ) : listError ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-300 flex items-center justify-between">
              <span>{listError}</span>
              <button
                type="button"
                onClick={() => void fetchAuditData(true)}
                className="px-2.5 py-1 rounded bg-red-500/20 hover:bg-red-500/30 text-red-200 font-medium"
              >
                Retry
              </button>
            </div>
          ) : visibleOperations.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No audit operations match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">Operation ID</th>
                    <th className="py-2.5 px-2.5">Admin</th>
                    <th className="py-2.5 px-2.5">Action Type</th>
                    <th className="py-2.5 px-2.5">Target</th>
                    <th className="py-2.5 px-2.5">Status</th>
                    <th className="py-2.5 px-2.5">Reason</th>
                    <th className="py-2.5 px-2.5">Timestamp</th>
                    <th className="py-2.5 pl-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-xs">
                  {visibleOperations.map((op) => {
                    const isSelected = op.operation_id === selectedOpId
                    const meta = getOperationMeta(op.operation_type)
                    const Icon = meta.icon
                    const badge = getOperationStatusBadge(op.status)

                    return (
                      <tr
                        key={op.operation_id}
                        onClick={() => setSelectedOpId(op.operation_id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#00C995]/[0.07] outline outline-1 outline-[#00C995]/40'
                            : 'hover:bg-white/[0.025]'
                        }`}
                      >
                        <td className="py-3 pr-3 font-mono text-slate-300 whitespace-nowrap">
                          {op.operation_id.slice(0, 10)}
                        </td>
                        <td className="py-3 px-2.5 font-mono text-slate-300 whitespace-nowrap">
                          {op.admin_email || op.admin_id.slice(0, 8)}
                        </td>
                        <td className="py-3 px-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-white font-medium">
                            <Icon className={`w-3.5 h-3.5 ${meta.iconCls}`} />
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-3 px-2.5 font-mono text-slate-200 whitespace-nowrap">
                          {op.target_id}
                        </td>
                        <td className="py-3 px-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${badge.cls}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${badge.dotCls}`} />
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3 px-2.5 text-slate-300 max-w-[150px] truncate">
                          {op.reason || '—'}
                        </td>
                        <td className="py-3 px-2.5 text-slate-400 whitespace-nowrap">
                          {formatShortTimestamp(op.created_at)}
                        </td>
                        <td className="py-3 pl-2 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setSelectedOpId(op.operation_id)
                            }}
                            aria-label={`Inspect operation ${op.operation_id}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.06]"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Server-Side Pagination */}
          <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              Showing {total === 0 ? 0 : page * PAGE_SIZE + 1}–
              {Math.min((page + 1) * PAGE_SIZE, total)} of {total.toLocaleString()} operations
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page === 0 || loadingList}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                aria-label="Previous page"
                className="p-1.5 rounded-md bg-[#161B22] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2.5 py-1 rounded-md bg-[#00C995] text-[#071014] font-semibold">
                {page + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page + 1 >= totalPages || loadingList}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Next page"
                className="p-1.5 rounded-md bg-[#161B22] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* Right: Read-Only Operation Details Panel */}
        <div className="xl:col-span-4">
          <OperationDetailsPanel
            operation={selectedOperation}
            onClose={() => setSelectedOpId(null)}
          />
        </div>
      </div>
    </div>
  )
}
