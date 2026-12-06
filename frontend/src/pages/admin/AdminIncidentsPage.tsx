import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Timer,
  Search,
  Plus,
  ChevronLeft,
  ChevronRight,
  Eye,
} from 'lucide-react'
import {
  adminApi,
  type AdminIncident,
  type IncidentStatsResponse,
  type CorrelatedIncidentResponse,
  type TopologyNode,
} from '../../api/admin'
import Sparkline from '../../components/dashboard/shared/Sparkline'
import IncidentDetailsPanel from '../../components/admin/IncidentDetailsPanel'

type TimeframeKey = '24H' | '7D' | '30D' | '90D'

const TIMEFRAME_HOURS: Record<TimeframeKey, number> = {
  '24H': 24,
  '7D': 168,
  '30D': 720,
  '90D': 2160,
}

const PAGE_SIZE = 10

const SERVICE_OPTIONS = [
  { value: '', label: 'All Services' },
  { value: 'trade', label: 'Matching / Trade Engine' },
  { value: 'auth', label: 'Auth Service' },
  { value: 'wallet', label: 'Wallet Service' },
  { value: 'portfolio', label: 'Portfolio Service' },
  { value: 'liquidity_engine', label: 'Liquidity Engine' },
  { value: 'notification', label: 'Notification Service' },
  { value: 'admin', label: 'Admin Service' },
]

function formatDurationSeconds(seconds?: number | null): string {
  if (seconds === undefined || seconds === null || Number.isNaN(seconds)) return 'N/A'
  const total = Math.max(0, Math.round(seconds))
  const mins = Math.floor(total / 60)
  const secs = total % 60
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60)
    const remMin = mins % 60
    return `${hrs}h ${remMin}m`
  }
  if (mins > 0) return `${mins}m ${secs}s`
  return `${secs}s`
}

function formatCreatedAt(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function formatSeverityBadge(sev: string): { label: string; cls: string } {
  switch (sev.toUpperCase()) {
    case 'P1_CRITICAL':
      return { label: 'Critical', cls: 'bg-red-500/15 text-red-400 border-red-500/30' }
    case 'P2_HIGH':
      return { label: 'High', cls: 'bg-red-500/15 text-red-400 border-red-500/30' }
    case 'P3_MODERATE':
      return { label: 'Medium', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' }
    default:
      return { label: sev, cls: 'bg-sky-500/15 text-sky-400 border-sky-500/30' }
  }
}

function formatStatusBadge(status: string): { label: string; cls: string } {
  switch (status.toUpperCase()) {
    case 'OPEN':
      return { label: 'Open', cls: 'bg-red-500/15 text-red-400 border-red-500/30' }
    case 'INVESTIGATING':
      return { label: 'Investigating', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' }
    case 'RESOLVED':
      return { label: 'Resolved', cls: 'bg-[#00C995]/15 text-[#00C995] border-[#00C995]/30' }
    default:
      return { label: status, cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' }
  }
}

export default function AdminIncidentsPage() {
  const [timeframe, setTimeframe] = useState<TimeframeKey>('7D')
  const [statusFilter, setStatusFilter] = useState('')
  const [severityFilter, setSeverityFilter] = useState('')
  const [serviceFilter, setServiceFilter] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [page, setPage] = useState(0)

  const [stats, setStats] = useState<IncidentStatsResponse | null>(null)
  const [incidents, setIncidents] = useState<AdminIncident[]>([])
  const [topologyNodes, setTopologyNodes] = useState<TopologyNode[]>([])

  const [loadingStats, setLoadingStats] = useState(true)
  const [loadingList, setLoadingList] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [statsError, setStatsError] = useState<string | null>(null)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedIncident, setSelectedIncident] = useState<AdminIncident | null>(null)
  const [loadingDetails, setLoadingDetails] = useState(false)
  const [detailsError, setDetailsError] = useState<string | null>(null)

  const [correlated, setCorrelated] = useState<CorrelatedIncidentResponse | null>(null)
  const [loadingCorrelated, setLoadingCorrelated] = useState(false)
  const [correlatedError, setCorrelatedError] = useState<string | null>(null)

  const sinceIso = useMemo(
    () => new Date(Date.now() - TIMEFRAME_HOURS[timeframe] * 3600_000).toISOString(),
    [timeframe]
  )

  const loadStatsAndList = useCallback(async () => {
    setLoadingStats(true)
    setLoadingList(true)
    setListError(null)
    setStatsError(null)

    const [statsRes, listRes, topoRes] = await Promise.allSettled([
      adminApi.getIncidentStats(sinceIso),
      adminApi.getIncidents({
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
        service: serviceFilter || undefined,
        since: sinceIso,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      }),
      adminApi.getTopology(),
    ])

    const isUnauthorized = (err: unknown) => {
      const status = (err as { response?: { status?: number } })?.response?.status
      return status === 401 || status === 403
    }

    if (
      (statsRes.status === 'rejected' && isUnauthorized(statsRes.reason)) ||
      (listRes.status === 'rejected' && isUnauthorized(listRes.reason))
    ) {
      setAuthError('Admin authorization required. Your session lacks admin privileges or has expired.')
      setLoadingStats(false)
      setLoadingList(false)
      return
    }

    setAuthError(null)

    if (statsRes.status === 'fulfilled') {
      setStats(statsRes.value.data)
    } else {
      setStatsError('Failed to load incident statistics')
    }
    setLoadingStats(false)

    if (listRes.status === 'fulfilled') {
      const rows = listRes.value.data.incidents ?? []
      setIncidents(rows)
      setSelectedId((prev) => {
        if (prev && rows.some((r) => r.id === prev)) return prev
        return rows[0]?.id ?? null
      })
    } else {
      setListError('Failed to load incidents from /api/v1/admin/incidents')
    }
    setLoadingList(false)

    if (topoRes.status === 'fulfilled') {
      setTopologyNodes(topoRes.value.data.nodes ?? [])
    }
  }, [sinceIso, statusFilter, severityFilter, serviceFilter, page])

  useEffect(() => {
    void loadStatsAndList()
  }, [loadStatsAndList])

  const loadIncidentInvestigation = useCallback(async (id: string) => {
    setLoadingDetails(true)
    setLoadingCorrelated(true)
    setDetailsError(null)
    setCorrelatedError(null)

    const [detRes, corrRes] = await Promise.allSettled([
      adminApi.getIncidentById(id),
      adminApi.getCorrelatedIncident(id),
    ])

    if (detRes.status === 'fulfilled') {
      setSelectedIncident(detRes.value.data)
    } else {
      setDetailsError('Failed to load incident details')
    }
    setLoadingDetails(false)

    if (corrRes.status === 'fulfilled') {
      setCorrelated(corrRes.value.data)
    } else {
      setCorrelated(null)
      setCorrelatedError('Failed to load correlated blast-radius services')
    }
    setLoadingCorrelated(false)
  }, [])

  useEffect(() => {
    if (!selectedId) {
      setSelectedIncident(null)
      setCorrelated(null)
      return
    }
    void loadIncidentInvestigation(selectedId)
  }, [selectedId, loadIncidentInvestigation])

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return incidents
    return incidents.filter(
      (inc) =>
        inc.id.toLowerCase().includes(q) ||
        inc.title.toLowerCase().includes(q) ||
        inc.service_name.toLowerCase().includes(q)
    )
  }, [incidents, searchQuery])

  // Daily bucket counts from loaded incidents for sparklines (only rendered if >= 2 points)
  const sparklineBuckets = useMemo(() => {
    const openByDay = new Map<string, number>()
    const resolvedByDay = new Map<string, number>()
    for (const inc of incidents) {
      const day = inc.created_at.slice(0, 10)
      if (inc.status === 'RESOLVED') {
        resolvedByDay.set(day, (resolvedByDay.get(day) ?? 0) + 1)
      } else {
        openByDay.set(day, (openByDay.get(day) ?? 0) + 1)
      }
    }
    const keys = Array.from(new Set([...openByDay.keys(), ...resolvedByDay.keys()])).sort()
    return {
      open: keys.map((k) => openByDay.get(k) ?? 0),
      resolved: keys.map((k) => resolvedByDay.get(k) ?? 0),
    }
  }, [incidents])

  const openCount = stats ? (stats.open_incidents ?? stats.open_count ?? 0) : null
  const resolvedCount = stats ? (stats.resolved_incidents ?? stats.resolved_count ?? 0) : null
  const totalCount = stats?.total_incidents ?? incidents.length
  const resolutionRate =
    !stats || resolvedCount === null
      ? 'Stats unavailable'
      : totalCount > 0
        ? `${Math.round((resolvedCount / totalCount) * 100)}% resolved`
        : 'No incidents'

  const handleResolved = (updated: AdminIncident) => {
    setSelectedIncident(updated)
    setIncidents((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
    void loadStatsAndList()
    if (selectedId) {
      void loadIncidentInvestigation(selectedId)
    }
  }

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
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Incidents &amp; Blast Radius
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Track, investigate, and resolve platform incidents.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start md:self-auto">
          {/* Timeframe Selector */}
          <div className="inline-flex rounded-lg bg-[#11161D] border border-white/[0.08] p-1">
            {(['24H', '7D', '30D', '90D'] as TimeframeKey[]).map((tf) => {
              const active = timeframe === tf
              return (
                <button
                  key={tf}
                  type="button"
                  onClick={() => {
                    setTimeframe(tf)
                    setPage(0)
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    active
                      ? 'bg-white text-[#0B0F14] shadow-sm'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tf}
                </button>
              )
            })}
          </div>

          {/* Create Incident (Not exposed by backend) */}
          <button
            type="button"
            disabled
            title="POST /api/v1/admin/incidents is not exposed by backend; incidents are created autonomously by HealthWorker."
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#00C995]/20 border border-[#00C995]/30 text-xs font-semibold text-[#00C995]/70 cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Incident</span>
          </button>
        </div>
      </div>

      {/* Stats Error Banner */}
      {statsError && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
          {statsError}
        </div>
      )}

      {/* Four KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Open Incidents */}
        <div className="rounded-xl border border-red-500/25 bg-gradient-to-br from-red-500/[0.08] to-[#11161D] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-500/15 text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400">Open Incidents</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {openCount === null ? '—' : openCount}
                </p>
                <p className="text-xs text-red-400 mt-1">
                  Active in {timeframe} window
                </p>
              </div>
            </div>
            <div className="w-16 h-9 shrink-0 self-end">
              {sparklineBuckets.open.length >= 2 && (
                <Sparkline data={sparklineBuckets.open} color="#EF4444" height={34} />
              )}
            </div>
          </div>
        </div>

        {/* Card 2: Resolved Incidents */}
        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-[#00C995]/15 text-[#00C995] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-slate-400">Resolved Incidents</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {resolvedCount === null ? '—' : resolvedCount}
                </p>
                <p className="text-xs text-[#00C995] mt-1">{resolutionRate}</p>
              </div>
            </div>
            <div className="w-16 h-9 shrink-0 self-end">
              {sparklineBuckets.resolved.length >= 2 && (
                <Sparkline data={sparklineBuckets.resolved} color="#00C995" height={34} />
              )}
            </div>
          </div>
        </div>

        {/* Card 3: MTTD */}
        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/[0.05] text-slate-300 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">MTTD</p>
              <p className="text-2xl font-bold text-white mt-1">
                {loadingStats && !stats
                  ? '—'
                  : formatDurationSeconds(stats?.average_mttd_seconds)}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {stats?.average_mttd_seconds != null
                  ? 'Mean time to detect'
                  : 'Autonomous probe detection'}
              </p>
            </div>
          </div>
        </div>

        {/* Card 4: MTTR */}
        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/[0.05] text-slate-300 flex items-center justify-center shrink-0">
              <Timer className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-400">MTTR</p>
              <p className="text-2xl font-bold text-white mt-1">
                {loadingStats && !stats
                  ? '—'
                  : formatDurationSeconds(stats?.average_mttr_seconds)}
              </p>
              <p className="text-xs text-slate-400 mt-1">Mean time to resolve</p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Incidents Table (Left) + Incident Details & Blast Radius (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Incidents Table */}
        <section className="xl:col-span-7 rounded-xl border border-white/[0.08] bg-[#11161D] p-5 space-y-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-white">Incidents</h2>
              <span className="px-2 py-0.5 rounded-full bg-white/[0.06] text-xs font-medium text-slate-300">
                {totalCount}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              All platform incidents with status, severity, and affected services.
            </p>
          </div>

          {/* Search & Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID or title..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#0B0F14] border border-white/[0.08] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00C995]/50"
              />
            </div>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(0)
              }}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              <option value="">All Statuses</option>
              <option value="OPEN">Open</option>
              <option value="INVESTIGATING">Investigating</option>
              <option value="RESOLVED">Resolved</option>
            </select>

            <select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) => {
                setSeverityFilter(e.target.value)
                setPage(0)
              }}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              <option value="">All Severities</option>
              <option value="P1_CRITICAL">Critical (P1)</option>
              <option value="P2_HIGH">High (P2)</option>
              <option value="P3_MODERATE">Medium (P3)</option>
            </select>

            <select
              aria-label="Filter by service"
              value={serviceFilter}
              onChange={(e) => {
                setServiceFilter(e.target.value)
                setPage(0)
              }}
              className="rounded-lg bg-[#0B0F14] border border-white/[0.08] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#00C995]/50"
            >
              {SERVICE_OPTIONS.map((opt) => (
                <option key={opt.value || 'all'} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Table */}
          {loadingList ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Loading incidents...
            </div>
          ) : listError ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-300 flex items-center justify-between">
              <span>{listError}</span>
              <button
                type="button"
                onClick={() => void loadStatsAndList()}
                className="px-2.5 py-1 rounded bg-red-500/20 hover:bg-red-500/30 text-red-200 font-medium"
              >
                Retry
              </button>
            </div>
          ) : filteredIncidents.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No incidents match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">ID</th>
                    <th className="py-2.5 px-3">Title</th>
                    <th className="py-2.5 px-3">Service</th>
                    <th className="py-2.5 px-3">Severity</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Created At</th>
                    <th className="py-2.5 pl-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-xs">
                  {filteredIncidents.map((inc) => {
                    const isSelected = inc.id === selectedId
                    const sev = formatSeverityBadge(inc.severity)
                    const st = formatStatusBadge(inc.status)
                    return (
                      <tr
                        key={inc.id}
                        onClick={() => setSelectedId(inc.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-white/[0.06] border-l-2 border-l-[#00C995]'
                            : 'hover:bg-white/[0.025]'
                        }`}
                      >
                        <td className="py-3 pr-3 font-mono text-slate-300 whitespace-nowrap">
                          {inc.id.slice(0, 8)}
                        </td>
                        <td className="py-3 px-3 text-white font-medium max-w-[190px] truncate">
                          {inc.title}
                        </td>
                        <td className="py-3 px-3 text-slate-300 whitespace-nowrap">
                          {inc.service_name}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium border ${sev.cls}`}
                          >
                            {sev.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium border ${st.cls}`}
                          >
                            {st.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-400 whitespace-nowrap">
                          {formatCreatedAt(inc.created_at)}
                        </td>
                        <td className="py-3 pl-2 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setSelectedId(inc.id)
                            }}
                            aria-label={`Inspect incident ${inc.id}`}
                            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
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

          {/* Server-Side Pagination Controls */}
          <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-xs text-slate-400">
            <span>
              Page {page + 1} · Showing {filteredIncidents.length} record(s)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page === 0 || loadingList}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#161B22] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-40 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={incidents.length < PAGE_SIZE || loadingList}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#161B22] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-40 transition-colors"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* Right: Incident Details & Blast Radius Panel */}
        <div className="xl:col-span-5">
          <IncidentDetailsPanel
            incident={selectedIncident}
            loadingDetails={loadingDetails}
            detailsError={detailsError}
            correlated={correlated}
            loadingCorrelated={loadingCorrelated}
            correlatedError={correlatedError}
            topologyNodes={topologyNodes}
            onResolved={handleResolved}
            onRetryCorrelated={() => {
              if (selectedId) void loadIncidentInvestigation(selectedId)
            }}
          />
        </div>
      </div>
    </div>
  )
}
