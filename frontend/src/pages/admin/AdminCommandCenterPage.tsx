import { useState, useEffect, useCallback, useMemo, useId } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  Layers,
  BarChart2,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Users,
  Zap,
  RefreshCw,
  Info,
  ArrowRight,
} from 'lucide-react'
import toast from 'react-hot-toast'
import client from '../../api/client'
import {
  adminApi,
  type SystemHealthResponse,
  type OperationsOverviewResponse,
  type RiskSignalsReport,
  type AdminIncident,
  type IncidentStatsResponse,
  type AdminOperationDTO,
} from '../../api/admin'
import Sparkline from '../../components/dashboard/shared/Sparkline'
import SlideOverDrawer from '../../components/common/SlideOverDrawer'
import EmergencyActionDrawer, {
  type EmergencyActionType,
} from '../../components/admin/EmergencyActionDrawer'

type TimeframeKey = '24H' | '7D' | '30D' | '90D'

const TIMEFRAME_HOURS: Record<TimeframeKey, number> = {
  '24H': 24,
  '7D': 168,
  '30D': 720,
  '90D': 720, // Backend /analytics/overview caps window at 720h (30 days)
}

function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime()
  if (Number.isNaN(ts)) return iso
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000))
  if (diffMin < 1) return 'just now'
  if (diffMin < 60) return `${diffMin} min ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  return `${Math.floor(diffHr / 24)}d ago`
}

function formatShortDateTime(iso: string): string {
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

function formatSeverityLabel(sev: string): { label: string; cls: string } {
  switch (sev) {
    case 'P1_CRITICAL':
      return { label: 'Critical', cls: 'bg-red-500/15 text-red-400 border-red-500/30' }
    case 'P2_HIGH':
      return { label: 'High', cls: 'bg-red-500/15 text-red-400 border-red-500/30' }
    case 'P3_MODERATE':
      return { label: 'Medium', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' }
    default:
      return { label: sev, cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' }
  }
}

function formatStatusLabel(status: string): { label: string; cls: string } {
  switch (status) {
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

export default function AdminCommandCenterPage() {
  const chartGradId = useId()
  const [timeframe, setTimeframe] = useState<TimeframeKey>('7D')
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)
  const [partialErrors, setPartialErrors] = useState<string[]>([])

  const [health, setHealth] = useState<SystemHealthResponse | null>(null)
  const [overview, setOverview] = useState<OperationsOverviewResponse | null>(null)
  const [riskReport, setRiskReport] = useState<RiskSignalsReport | null>(null)
  const [incidents, setIncidents] = useState<AdminIncident[]>([])
  const [incidentStats, setIncidentStats] = useState<IncidentStatsResponse | null>(null)
  const [operations, setOperations] = useState<AdminOperationDTO[]>([])
  const [haltedMarketsCount, setHaltedMarketsCount] = useState<number | null>(null)

  const [emergencyAction, setEmergencyAction] = useState<EmergencyActionType | null>(null)
  const [selectedIncident, setSelectedIncident] = useState<AdminIncident | null>(null)
  const [resolutionNote, setResolutionNote] = useState('')
  const [resolving, setResolving] = useState(false)

  const loadDashboard = useCallback(async () => {
    setLoading(true)
    setAuthError(null)
    const hours = TIMEFRAME_HOURS[timeframe]
    const errors: string[] = []

    const results = await Promise.allSettled([
      adminApi.getSystemHealth(),
      adminApi.getAnalyticsOverview(hours),
      adminApi.getRiskSignals(Math.min(hours * 60, 1440)),
      adminApi.getIncidents({ limit: 5 }),
      adminApi.getIncidentStats(),
      adminApi.getOperations({ limit: 100 }),
      client.get<{ markets?: Array<{ status?: string }> } | Array<{ status?: string }>>('/api/v1/markets'),
    ])

    const checkAuthErr = (reason: unknown) => {
      const status = (reason as { response?: { status?: number } })?.response?.status
      return status === 401 || status === 403
    }

    if (results[0].status === 'fulfilled') {
      setHealth(results[0].value.data)
    } else {
      if (checkAuthErr(results[0].reason)) setAuthError('Backend denied access (401/403). Admin role is required.')
      errors.push('System health unavailable')
    }

    if (results[1].status === 'fulfilled') {
      setOverview(results[1].value.data)
    } else {
      if (checkAuthErr(results[1].reason)) setAuthError('Backend denied access (401/403). Admin role is required.')
      errors.push('Operations overview unavailable')
    }

    if (results[2].status === 'fulfilled') {
      setRiskReport(results[2].value.data)
    } else {
      errors.push('Risk signals unavailable')
    }

    if (results[3].status === 'fulfilled') {
      setIncidents(results[3].value.data.incidents ?? [])
    } else {
      errors.push('Incidents list unavailable')
    }

    if (results[4].status === 'fulfilled') {
      setIncidentStats(results[4].value.data)
    } else {
      errors.push('Incident stats unavailable')
    }

    if (results[5].status === 'fulfilled') {
      setOperations(results[5].value.data.operations ?? [])
    } else {
      errors.push('Operations history unavailable')
    }

    if (results[6].status === 'fulfilled') {
      const payload = results[6].value.data
      const list = Array.isArray(payload) ? payload : payload?.markets ?? []
      const hasStatus = list.some((m) => typeof m.status === 'string')
      setHaltedMarketsCount(
        hasStatus
          ? list.filter((m) => {
              const st = String(m.status).toUpperCase()
              return st === 'HALTED' || st === 'MARKET_STATUS_HALTED'
            }).length
          : null
      )
    } else {
      setHaltedMarketsCount(null)
    }

    setPartialErrors(errors)
    setLoading(false)
  }, [timeframe])

  useEffect(() => {
    loadDashboard()
  }, [loadDashboard])

  // Compute real system health percentage from probed services
  const healthMetrics = useMemo(() => {
    if (!health?.services) return { pct: null as number | null, healthy: 0, total: 0 }
    const entries = Object.values(health.services)
    const total = entries.length
    if (total === 0) return { pct: null, healthy: 0, total: 0 }
    const healthy = entries.filter((s) => String(s.status).toUpperCase() === 'UP' || String(s.status).toUpperCase() === 'HEALTHY').length
    return {
      pct: Math.round((healthy / total) * 1000) / 10,
      healthy,
      total,
    }
  }, [health])

  // Bucket real operations by day for the Operations Overview chart
  const chartSeries = useMemo(() => {
    const days = timeframe === '24H' ? 1 : timeframe === '7D' ? 7 : 14
    const buckets: Array<{ label: string; count: number }> = []
    const now = new Date()
    const map = new Map<string, number>()

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now)
      d.setUTCDate(now.getUTCDate() - i)
      const key = d.toISOString().slice(0, 10)
      map.set(key, 0)
      buckets.push({
        label: d.toLocaleDateString('en-US', { month: 'short', day: '2-digit' }),
        count: 0,
      })
    }

    for (const op of operations) {
      const key = op.created_at?.slice(0, 10)
      if (key && map.has(key)) {
        map.set(key, (map.get(key) || 0) + 1)
      }
    }

    const keys = Array.from(map.keys())
    return buckets.map((b, idx) => ({
      label: b.label,
      count: map.get(keys[idx]) || 0,
    }))
  }, [operations, timeframe])

  const openIncidentsCount =
    incidentStats?.open_incidents ??
    incidentStats?.open_count ??
    incidents.filter((i) => i.status !== 'RESOLVED').length

  const handleResolveIncident = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!selectedIncident) return
    setResolving(true)
    try {
      await adminApi.resolveIncident(
        selectedIncident.id,
        resolutionNote.trim() || 'Resolved from Admin Command Center'
      )
      toast.success('Incident marked as resolved')
      setSelectedIncident(null)
      setResolutionNote('')
      loadDashboard()
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Failed to resolve incident'
      toast.error(msg)
    } finally {
      setResolving(false)
    }
  }

  // Build SVG path for Operations Overview chart from real bucketed counts
  const svgChart = useMemo(() => {
    const w = 640
    const h = 170
    const padX = 12
    const padY = 14
    const counts = chartSeries.map((c) => c.count)
    const maxVal = Math.max(...counts, 1)
    const pts = chartSeries.map((c, idx) => {
      const x =
        chartSeries.length === 1
          ? w / 2
          : padX + (idx / (chartSeries.length - 1)) * (w - padX * 2)
      const y = h - padY - (c.count / maxVal) * (h - padY * 2)
      return { x, y }
    })
    const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
    const area =
      pts.length > 0
        ? `${line} L${pts[pts.length - 1].x.toFixed(1)},${h} L${pts[0].x.toFixed(1)},${h} Z`
        : ''
    return { w, h, maxVal, line, area }
  }, [chartSeries])

  return (
    <div className="max-w-[1440px] mx-auto space-y-5">
      {/* ── Page Header & Timeframe Toggle ───────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Command Center
            </h1>
            <span className="px-2 py-0.5 rounded-md bg-[#00C995]/15 border border-[#00C995]/30 text-[#00C995] text-[10px] font-bold tracking-wider uppercase">
              ADMIN
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[#94A3B8] mt-0.5">
            Real-time platform operations, health, and control
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-xl bg-[#111418] border border-[#252d32]">
            {(['24H', '7D', '30D', '90D'] as TimeframeKey[]).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                title={tf === '90D' ? 'Backend analytics window caps at 30 days (720h)' : undefined}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  timeframe === tf
                    ? 'bg-white text-black shadow-sm'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            aria-label="Refresh dashboard"
            className="p-2 rounded-xl bg-[#111418] border border-[#252d32] text-[#94A3B8] hover:text-white transition-colors cursor-pointer"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* ── Auth / Partial Error Banners ─────────────────────────────────── */}
      {authError && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center justify-between gap-3">
          <span>{authError}</span>
          <button
            type="button"
            onClick={loadDashboard}
            className="px-3 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-200 font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {!authError && partialErrors.length > 0 && !loading && (
        <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center justify-between gap-3">
          <span>Partial telemetry unavailable: {partialErrors.join(' · ')}</span>
          <button
            type="button"
            onClick={loadDashboard}
            className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {/* ── Top 4 KPI Cards ──────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. System Health */}
        <div className="rounded-2xl bg-[#0e1215] border border-[#252d32] p-4 flex flex-col justify-between min-h-[132px]">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#00C995]/15 border border-[#00C995]/30 flex items-center justify-center text-[#00C995]">
              <Activity size={15} />
            </div>
            <span className="text-xs font-medium text-[#cbd5e1]">System Health</span>
          </div>
          <div className="flex items-end justify-between gap-2 my-2">
            <div className="text-2xl font-bold text-white tracking-tight">
              {loading && !health ? '—' : healthMetrics.pct !== null ? `${healthMetrics.pct}%` : '—'}
            </div>
            <Sparkline
              data={healthMetrics.pct !== null ? [healthMetrics.pct, healthMetrics.pct] : [1, 1]}
              positive={healthMetrics.pct !== null ? healthMetrics.pct >= 90 : undefined}
              width={84}
              height={30}
            />
          </div>
          <div className="text-[11px] text-[#00C995]">
            {health
              ? `${healthMetrics.healthy}/${healthMetrics.total} services healthy (${health.overall_status})`
              : 'Waiting for health probe'}
          </div>
        </div>

        {/* 2. Open Incidents */}
        <div className="rounded-2xl bg-[#0e1215] border border-[#252d32] p-4 flex flex-col justify-between min-h-[132px]">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400">
              <AlertTriangle size={15} />
            </div>
            <span className="text-xs font-medium text-[#cbd5e1]">Open Incidents</span>
          </div>
          <div className="flex items-end justify-between gap-2 my-2">
            <div className="text-2xl font-bold text-white tracking-tight">
              {loading && !incidentStats ? '—' : openIncidentsCount}
            </div>
            <Sparkline
              data={openIncidentsCount > 0 ? [openIncidentsCount, openIncidentsCount + 1] : [1, 1]}
              positive={openIncidentsCount === 0}
              width={84}
              height={30}
            />
          </div>
          <div className="text-[11px] text-red-400">
            {incidentStats
              ? `Total: ${incidentStats.total_incidents ?? openIncidentsCount + (incidentStats.resolved_incidents ?? 0)} · Resolved: ${incidentStats.resolved_incidents ?? incidentStats.resolved_count ?? 0}`
              : 'Live incident count'}
          </div>
        </div>

        {/* 3. Operations */}
        <div className="rounded-2xl bg-[#0e1215] border border-[#252d32] p-4 flex flex-col justify-between min-h-[132px]">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#00C995]/15 border border-[#00C995]/30 flex items-center justify-center text-[#00C995]">
              <Layers size={15} />
            </div>
            <span className="text-xs font-medium text-[#cbd5e1]">
              {timeframe === '24H' ? '24h Operations' : `${timeframe} Operations`}
            </span>
          </div>
          <div className="flex items-end justify-between gap-2 my-2">
            <div className="text-2xl font-bold text-white tracking-tight">
              {loading && !overview ? '—' : overview ? overview.total_operations.toLocaleString() : '—'}
            </div>
            <Sparkline
              data={chartSeries.map((c) => c.count || 0.1)}
              positive={true}
              width={84}
              height={30}
            />
          </div>
          <div className="text-[11px] text-[#00C995]">
            {overview
              ? `${overview.success_rate_percent.toFixed(1)}% success (${overview.completed_operations} completed)`
              : 'Operations summary'}
          </div>
        </div>

        {/* 4. Halted Markets */}
        <div className="rounded-2xl bg-[#0e1215] border border-[#252d32] p-4 flex flex-col justify-between min-h-[132px]">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-slate-500/15 border border-slate-500/30 flex items-center justify-center text-slate-300">
              <BarChart2 size={15} />
            </div>
            <span className="text-xs font-medium text-[#cbd5e1]">Halted Markets</span>
          </div>
          <div className="flex items-end justify-between gap-2 my-2">
            <div className="text-2xl font-bold text-white tracking-tight">
              {haltedMarketsCount !== null ? haltedMarketsCount : '—'}
            </div>
            <Sparkline
              data={[1, 1]}
              color="#64748b"
              showGradient={false}
              width={84}
              height={30}
            />
          </div>
          <div className="text-[11px] text-[#94A3B8]">
            {haltedMarketsCount !== null
              ? haltedMarketsCount === 0
                ? 'All markets active'
                : `${haltedMarketsCount} pair(s) paused`
              : 'Market status field not exposed'}
          </div>
        </div>
      </div>

      {/* ── Middle Row: Operations Overview & Live Risk Signals ─────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Operations Overview */}
        <div className="lg:col-span-7 rounded-2xl bg-[#0e1215] border border-[#252d32] p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <span>Operations Overview</span>
                <span title="Derived from /api/v1/admin/analytics/overview and /api/v1/admin/operations">
                  <Info size={13} className="text-[#64748b]" />
                </span>
              </div>
              <div className="flex items-baseline gap-2.5 mt-1">
                <span className="text-2xl font-bold text-white">
                  {overview ? overview.total_operations.toLocaleString() : '0'}
                </span>
                {overview && (
                  <span className="text-xs text-[#00C995] font-medium">
                    {overview.completed_operations} completed · {overview.failed_operations} failed
                  </span>
                )}
              </div>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-[#14181d] border border-[#252d32] text-xs font-medium text-slate-200">
              Operations
            </div>
          </div>

          {operations.length === 0 && !loading ? (
            <div className="h-[190px] flex flex-col items-center justify-center text-center border border-dashed border-[#252d32] rounded-xl bg-[#090d10]/60">
              <Layers size={22} className="text-slate-500 mb-2" />
              <div className="text-xs font-medium text-slate-300">
                No admin operations recorded in this window
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Actions like Halt Market or Suspend User will appear here.
              </div>
            </div>
          ) : (
            <div>
              <svg
                viewBox={`0 0 ${svgChart.w} ${svgChart.h}`}
                className="w-full h-[170px] overflow-visible"
                role="img"
                aria-label="Operations over time"
              >
                <defs>
                  <linearGradient id={chartGradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#00C995" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#00C995" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                {[0.25, 0.5, 0.75, 1].map((ratio) => {
                  const y = svgChart.h - 14 - ratio * (svgChart.h - 28)
                  return (
                    <line
                      key={ratio}
                      x1="0"
                      x2={svgChart.w}
                      y1={y}
                      y2={y}
                      stroke="#1e2530"
                      strokeDasharray="3 3"
                    />
                  )
                })}
                {svgChart.area && <path d={svgChart.area} fill={`url(#${chartGradId})`} />}
                {svgChart.line && (
                  <path
                    d={svgChart.line}
                    fill="none"
                    stroke="#00C995"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </svg>
              <div className="flex items-center justify-between text-[11px] text-[#64748b] pt-2 px-1">
                {chartSeries.map((pt, i) => (
                  <span key={`${pt.label}-${i}`}>{pt.label}</span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Live Risk Signals */}
        <div className="lg:col-span-5 rounded-2xl bg-[#0e1215] border border-[#252d32] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldAlert size={16} className="text-[#00C995]" />
              <span>Live Risk Signals</span>
            </div>
            <Link
              to="/admin/audit"
              className="text-xs font-medium text-[#00C995] hover:underline flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight size={12} />
            </Link>
          </div>

          {loading && !riskReport ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-12 rounded-xl bg-white/[0.03] animate-pulse" />
              ))}
            </div>
          ) : !riskReport?.signals || riskReport.signals.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center border border-dashed border-[#252d32] rounded-xl bg-[#090d10]/60">
              <ShieldCheck size={24} className="text-[#00C995] mb-2" />
              <div className="text-xs font-medium text-slate-300">
                No active risk signals detected
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Overall risk: {riskReport?.overall_risk || 'LOW'}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {riskReport.signals.slice(0, 4).map((sig, idx) => {
                const isHigh = sig.severity === 'HIGH'
                const isMed = sig.severity === 'MEDIUM'
                return (
                  <div
                    key={`${sig.signal_type}-${idx}`}
                    className="flex items-start justify-between gap-3 p-2.5 rounded-xl bg-[#090d10]/60 border border-[#1e2530]"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 border ${
                          isHigh
                            ? 'bg-red-500/10 border-red-500/30 text-red-400'
                            : isMed
                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                              : 'bg-[#00C995]/10 border-[#00C995]/30 text-[#00C995]'
                        }`}
                      >
                        {isHigh ? <AlertTriangle size={15} /> : <ShieldCheck size={15} />}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {sig.signal_type.replace(/_/g, ' ')}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] truncate">
                          {sig.description}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] text-[#64748b] whitespace-nowrap flex-shrink-0">
                      {formatRelativeTime(sig.detected_at)}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* ── Bottom Row: Recent Incidents & Quick Emergency Actions ─────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Recent Incidents */}
        <div className="lg:col-span-7 rounded-2xl bg-[#0e1215] border border-[#252d32] p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <AlertTriangle size={16} className="text-slate-300" />
              <span>Recent Incidents</span>
            </div>
            <Link
              to="/admin/incidents"
              className="text-xs font-medium text-[#00C995] hover:underline flex items-center gap-1"
            >
              <span>View All</span>
              <ArrowRight size={12} />
            </Link>
          </div>

          {loading && incidents.length === 0 ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-10 rounded-xl bg-white/[0.03] animate-pulse" />
              ))}
            </div>
          ) : incidents.length === 0 ? (
            <div className="py-8 text-center border border-dashed border-[#252d32] rounded-xl bg-[#090d10]/60">
              <div className="text-xs font-medium text-slate-300">No incidents recorded</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                All probed services are operating normally.
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="text-[10px] font-semibold uppercase tracking-wider text-[#64748b] border-b border-[#1e2530]">
                    <th className="pb-2.5 pr-3">ID</th>
                    <th className="pb-2.5 pr-3">Title</th>
                    <th className="pb-2.5 pr-3">Service</th>
                    <th className="pb-2.5 pr-3">Severity</th>
                    <th className="pb-2.5 pr-3">Status</th>
                    <th className="pb-2.5">Created At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e2530]/70 text-xs">
                  {incidents.slice(0, 5).map((inc) => {
                    const sev = formatSeverityLabel(inc.severity)
                    const st = formatStatusLabel(inc.status)
                    return (
                      <tr
                        key={inc.id}
                        onClick={() => setSelectedIncident(inc)}
                        className="hover:bg-white/[0.03] transition-colors cursor-pointer"
                      >
                        <td className="py-3 pr-3 font-mono text-slate-300 whitespace-nowrap">
                          {inc.id.slice(0, 8)}
                        </td>
                        <td className="py-3 pr-3 text-white font-medium max-w-[200px] truncate">
                          {inc.title}
                        </td>
                        <td className="py-3 pr-3 text-slate-300 whitespace-nowrap">
                          {inc.service_name}
                        </td>
                        <td className="py-3 pr-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${sev.cls}`}>
                            {sev.label}
                          </span>
                        </td>
                        <td className="py-3 pr-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${st.cls}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="py-3 text-[#94A3B8] whitespace-nowrap">
                          {formatShortDateTime(inc.created_at)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Quick Emergency Actions */}
        <div className="lg:col-span-5 rounded-2xl bg-[#0e1215] border border-[#252d32] p-5 flex flex-col justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white mb-4">
            <Zap size={16} className="text-slate-300" />
            <span>Quick Emergency Actions</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
            <button
              type="button"
              onClick={() => setEmergencyAction('halt_market')}
              className="rounded-xl bg-[#12161b] hover:bg-[#171c22] border border-[#252d32] hover:border-[#00C995]/40 p-4 flex flex-col items-center justify-center text-center transition-all cursor-pointer group"
            >
              <div className="w-10 h-10 rounded-xl bg-[#00C995]/10 border border-[#00C995]/25 flex items-center justify-center text-[#00C995] mb-3 group-hover:scale-105 transition-transform">
                <Sliders size={18} />
              </div>
              <div className="text-xs font-semibold text-white">Halt Market</div>
              <div className="text-[11px] text-[#94A3B8] mt-1">Pause a trading pair</div>
            </button>

            <button
              type="button"
              onClick={() => setEmergencyAction('suspend_user')}
              className="rounded-xl bg-[#12161b] hover:bg-[#171c22] border border-[#252d32] hover:border-[#00C995]/40 p-4 flex flex-col items-center justify-center text-center transition-all cursor-pointer group"
            >
              <div className="w-10 h-10 rounded-xl bg-[#00C995]/10 border border-[#00C995]/25 flex items-center justify-center text-[#00C995] mb-3 group-hover:scale-105 transition-transform">
                <Users size={18} />
              </div>
              <div className="text-xs font-semibold text-white">Suspend User</div>
              <div className="text-[11px] text-[#94A3B8] mt-1">Block user &amp; revoke sessions</div>
            </button>

            <Link
              to="/admin/incidents"
              className="rounded-xl bg-[#12161b] hover:bg-[#171c22] border border-[#252d32] hover:border-[#00C995]/40 p-4 flex flex-col items-center justify-center text-center transition-all group"
            >
              <div className="w-10 h-10 rounded-xl bg-[#00C995]/10 border border-[#00C995]/25 flex items-center justify-center text-[#00C995] mb-3 group-hover:scale-105 transition-transform">
                <ShieldCheck size={18} />
              </div>
              <div className="text-xs font-semibold text-white">View Incidents</div>
              <div className="text-[11px] text-[#94A3B8] mt-1">Investigate &amp; resolve</div>
            </Link>
          </div>
        </div>
      </div>

      {/* ── Emergency Action Slide-Over Drawer ───────────────────────────── */}
      <EmergencyActionDrawer
        isOpen={emergencyAction !== null}
        actionType={emergencyAction}
        onClose={() => setEmergencyAction(null)}
        onSuccess={loadDashboard}
      />

      {/* ── Incident Detail & Resolve Slide-Over Drawer ──────────────────── */}
      <SlideOverDrawer
        isOpen={selectedIncident !== null}
        onClose={() => setSelectedIncident(null)}
        title={selectedIncident?.title || 'Incident Details'}
        subtitle={selectedIncident ? `${selectedIncident.service_name} · ${selectedIncident.id}` : undefined}
      >
        {selectedIncident && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#090d10] border border-[#252d32]">
              <div>
                <div className="text-[#64748b] uppercase text-[10px] font-semibold">Severity</div>
                <div className="text-white font-semibold mt-0.5">{selectedIncident.severity}</div>
              </div>
              <div>
                <div className="text-[#64748b] uppercase text-[10px] font-semibold">Status</div>
                <div className="text-white font-semibold mt-0.5">{selectedIncident.status}</div>
              </div>
              <div>
                <div className="text-[#64748b] uppercase text-[10px] font-semibold">Triggered</div>
                <div className="text-slate-300 mt-0.5">{formatShortDateTime(selectedIncident.triggered_at)}</div>
              </div>
              <div>
                <div className="text-[#64748b] uppercase text-[10px] font-semibold">Failures</div>
                <div className="text-slate-300 mt-0.5">{selectedIncident.probe_failure_count}</div>
              </div>
            </div>

            {selectedIncident.root_cause && (
              <div className="p-3.5 rounded-xl bg-[#090d10] border border-[#252d32]">
                <div className="text-[#64748b] uppercase text-[10px] font-semibold mb-1">Root Cause</div>
                <div className="text-slate-200">{selectedIncident.root_cause}</div>
              </div>
            )}

            {selectedIncident.status !== 'RESOLVED' && (
              <form onSubmit={handleResolveIncident} className="space-y-3 pt-2 border-t border-[#1e2530]">
                <label className="block text-xs font-semibold text-slate-300">
                  Resolution Note
                </label>
                <textarea
                  rows={3}
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="Describe what fixed the incident..."
                  className="w-full p-3 rounded-xl bg-[#090d10] border border-[#252d32] text-sm text-white placeholder-slate-600 focus:outline-none focus:border-[#00C995]"
                />
                <button
                  type="submit"
                  disabled={resolving}
                  className="w-full h-10 rounded-xl bg-[#00C995] hover:bg-[#00b585] disabled:opacity-50 text-[#050B0B] text-sm font-bold cursor-pointer"
                >
                  {resolving ? 'Resolving...' : 'Mark Incident Resolved'}
                </button>
              </form>
            )}
          </div>
        )}
      </SlideOverDrawer>
    </div>
  )
}
