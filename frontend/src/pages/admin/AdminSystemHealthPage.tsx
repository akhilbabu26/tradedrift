import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Activity,
  Layers,
  Database,
  Share2,
  RefreshCw,
  ShieldCheck,
  Zap,
  BarChart2,
  Server,
  Wallet,
  Bell,
  MoreVertical,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  adminApi,
  type SystemHealthResponse,
  type PlatformTopology,
  type ServiceProbeStatus,
  type TopologyNode,
} from '../../api/admin'
import Sparkline from '../../components/dashboard/shared/Sparkline'
import SlideOverDrawer from '../../components/common/SlideOverDrawer'
import ServiceTopologyGraph from '../../components/admin/ServiceTopologyGraph'

const REFRESH_INTERVAL_SEC = 30
const MAX_LATENCY_HISTORY = 12

interface ServiceRow {
  key: string
  displayName: string
  status: string
  latencyMs?: number
  httpStatus?: number
  error?: string
  lastProbe?: string
}

const SERVICE_DISPLAY_MAP: Record<string, { label: string; icon: typeof Server }> = {
  admin: { label: 'Admin Service', icon: Server },
  auth: { label: 'Auth Service', icon: ShieldCheck },
  wallet: { label: 'Wallet Service', icon: Wallet },
  trade: { label: 'Matching / Trade Engine', icon: Zap },
  portfolio: { label: 'Portfolio Service', icon: Layers },
  liquidity_engine: { label: 'Liquidity Engine', icon: BarChart2 },
  notification: { label: 'Notification Service', icon: Bell },
}

function getServiceMeta(key: string): { label: string; icon: typeof Server } {
  if (SERVICE_DISPLAY_MAP[key]) return SERVICE_DISPLAY_MAP[key]
  return {
    label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    icon: Server,
  }
}

function normalizeStatusBadge(status: string): {
  label: string
  tone: 'healthy' | 'degraded' | 'critical' | 'unknown'
  pillCls: string
  dotCls: string
} {
  const s = (status || 'UNKNOWN').toUpperCase()
  if (s === 'UP' || s === 'HEALTHY') {
    return {
      label: 'Healthy',
      tone: 'healthy',
      pillCls: 'bg-[#00C995]/12 text-[#00C995] border-[#00C995]/30',
      dotCls: 'bg-[#00C995]',
    }
  }
  if (s === 'DEGRADED') {
    return {
      label: 'Degraded',
      tone: 'degraded',
      pillCls: 'bg-amber-500/12 text-amber-400 border-amber-500/30',
      dotCls: 'bg-amber-400',
    }
  }
  if (s === 'DOWN' || s === 'TIMEOUT' || s === 'UNHEALTHY') {
    return {
      label: s === 'TIMEOUT' ? 'Timeout' : 'Down',
      tone: 'critical',
      pillCls: 'bg-red-500/12 text-red-400 border-red-500/30',
      dotCls: 'bg-red-400',
    }
  }
  return {
    label: 'Unknown',
    tone: 'unknown',
    pillCls: 'bg-slate-500/12 text-slate-400 border-slate-500/30',
    dotCls: 'bg-slate-400',
  }
}

function formatProbeTime(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })
}

function formatHeaderTimestamp(date: Date | null): string {
  if (!date) return '—'
  return date.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

export default function AdminSystemHealthPage() {
  const [health, setHealth] = useState<SystemHealthResponse | null>(null)
  const [topology, setTopology] = useState<PlatformTopology | null>(null)
  const [loading, setLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [topologyError, setTopologyError] = useState<string | null>(null)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [countdown, setCountdown] = useState(REFRESH_INTERVAL_SEC)

  // Rolling in-session telemetry for sparklines (only populated from actual probe responses)
  const [avgLatencyHistory, setAvgLatencyHistory] = useState<number[]>([])
  const [pgLatencyHistory, setPgLatencyHistory] = useState<number[]>([])
  const [kafkaLatencyHistory, setKafkaLatencyHistory] = useState<number[]>([])

  // Row actions menu & detail drawer
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null)
  const [selectedService, setSelectedService] = useState<ServiceRow | null>(null)

  const inFlightRef = useRef(false)

  const fetchAll = useCallback(async (manual = false) => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    if (manual) setIsRefreshing(true)

    try {
      const [healthRes, topologyRes] = await Promise.allSettled([
        adminApi.getSystemHealth(),
        adminApi.getTopology(),
      ])

      const isUnauthorized = (err: unknown) => {
        const status = (err as { response?: { status?: number } })?.response?.status
        return status === 401 || status === 403
      }

      if (
        (healthRes.status === 'rejected' && isUnauthorized(healthRes.reason)) ||
        (topologyRes.status === 'rejected' && isUnauthorized(topologyRes.reason))
      ) {
        setAuthError('Admin authorization required. Your session lacks admin privileges or has expired.')
        return
      }

      setAuthError(null)
      let anySuccess = false

      if (healthRes.status === 'fulfilled') {
        const data = healthRes.value.data
        setHealth(data)
        setHealthError(null)
        anySuccess = true

        // Record rolling session latency points from actual response
        const latencies = Object.values(data.services ?? {})
          .map((s) => s.latency_ms)
          .filter((v): v is number => typeof v === 'number' && v >= 0)
        if (latencies.length > 0) {
          const avg = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
          setAvgLatencyHistory((prev) => [...prev, avg].slice(-MAX_LATENCY_HISTORY))
        }
        if (typeof data.admin?.postgres?.latency_ms === 'number') {
          setPgLatencyHistory((prev) =>
            [...prev, data.admin!.postgres.latency_ms!].slice(-MAX_LATENCY_HISTORY)
          )
        }
        if (typeof data.admin?.kafka?.latency_ms === 'number') {
          setKafkaLatencyHistory((prev) =>
            [...prev, data.admin!.kafka.latency_ms!].slice(-MAX_LATENCY_HISTORY)
          )
        }
      } else {
        setHealthError('Failed to fetch /api/v1/admin/system/health')
      }

      if (topologyRes.status === 'fulfilled') {
        setTopology(topologyRes.value.data)
        setTopologyError(null)
        anySuccess = true
      } else {
        setTopologyError('Failed to fetch /api/v1/admin/topology')
      }

      if (anySuccess) {
        setLastUpdated(new Date())
        setCountdown(REFRESH_INTERVAL_SEC)
      }
      if (manual) {
        if (anySuccess) {
          toast.success('System health refreshed')
        } else {
          toast.error('Failed to refresh system health')
        }
      }
    } finally {
      setLoading(false)
      setIsRefreshing(false)
      inFlightRef.current = false
    }
  }, [])

  useEffect(() => {
    void fetchAll(false)

    const timer = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void fetchAll(false)
          return REFRESH_INTERVAL_SEC
        }
        return prev - 1
      })
    }, 1000)

    return () => {
      window.clearInterval(timer)
    }
  }, [fetchAll])

  // Close row dropdown on outside click
  useEffect(() => {
    if (!openMenuKey) return
    const close = () => setOpenMenuKey(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [openMenuKey])

  const serviceRows: ServiceRow[] = useMemo(() => {
    if (!health) return []
    const rows: ServiceRow[] = []

    if (health.admin) {
      rows.push({
        key: 'admin',
        displayName: getServiceMeta('admin').label,
        status: health.admin.status,
        lastProbe: health.timestamp,
      })
    }

    for (const [key, probe] of Object.entries(health.services ?? {})) {
      const p: ServiceProbeStatus = probe
      rows.push({
        key,
        displayName: getServiceMeta(key).label,
        status: p.status,
        latencyMs: p.latency_ms,
        httpStatus: p.http_status,
        error: p.error,
        lastProbe: p.last_checked || health.timestamp,
      })
    }

    return rows
  }, [health])

  const servicesOnlineCount = useMemo(
    () => serviceRows.filter((s) => s.status.toUpperCase() === 'UP').length,
    [serviceRows]
  )

  const infraList = useMemo(() => {
    if (!health?.admin) return []
    const list = [
      { key: 'postgres', label: 'PostgreSQL', probe: health.admin.postgres },
      { key: 'kafka', label: 'Kafka', probe: health.admin.kafka },
    ]
    if (health.admin.redis) {
      list.splice(1, 0, { key: 'redis', label: 'Redis', probe: health.admin.redis })
    }
    return list
  }, [health?.admin])

  const infraOnlineCount = useMemo(
    () => infraList.filter((i) => i.probe?.status?.toUpperCase() === 'UP').length,
    [infraList]
  )

  const avgLatencyMs = useMemo(() => {
    const vals = serviceRows
      .map((r) => r.latencyMs)
      .filter((v): v is number => typeof v === 'number' && v >= 0)
    if (vals.length === 0) return null
    return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)
  }, [serviceRows])

  const latencyDeltaMs = useMemo(() => {
    if (avgLatencyHistory.length < 2) return null
    const latest = avgLatencyHistory[avgLatencyHistory.length - 1]
    const prev = avgLatencyHistory[avgLatencyHistory.length - 2]
    return latest - prev
  }, [avgLatencyHistory])

  const overallMeta = useMemo(() => {
    const raw = (health?.overall_status || 'UNKNOWN').toUpperCase()
    if (raw === 'HEALTHY') {
      return {
        label: 'Healthy',
        description: 'All systems operational',
        cardCls: 'border-[#00C995]/25 bg-gradient-to-br from-[#00C995]/[0.08] to-[#11161D]',
        iconWrapCls: 'bg-[#00C995]/15 text-[#00C995]',
        textCls: 'text-white',
        subCls: 'text-[#00C995]',
        Icon: CheckCircle2,
      }
    }
    if (raw === 'DEGRADED') {
      return {
        label: 'Degraded',
        description: 'Partial service degradation',
        cardCls: 'border-amber-500/30 bg-gradient-to-br from-amber-500/[0.08] to-[#11161D]',
        iconWrapCls: 'bg-amber-500/15 text-amber-400',
        textCls: 'text-amber-300',
        subCls: 'text-amber-400',
        Icon: AlertTriangle,
      }
    }
    if (raw === 'UNHEALTHY' || raw === 'CRITICAL' || raw === 'DOWN') {
      return {
        label: 'Critical',
        description: 'One or more services unavailable',
        cardCls: 'border-red-500/30 bg-gradient-to-br from-red-500/[0.08] to-[#11161D]',
        iconWrapCls: 'bg-red-500/15 text-red-400',
        textCls: 'text-red-300',
        subCls: 'text-red-400',
        Icon: XCircle,
      }
    }
    return {
      label: 'Unavailable',
      description: healthError || 'Waiting for health probe',
      cardCls: 'border-white/[0.08] bg-[#11161D]',
      iconWrapCls: 'bg-slate-500/15 text-slate-400',
      textCls: 'text-slate-200',
      subCls: 'text-slate-400',
      Icon: HelpCircle,
    }
  }, [health?.overall_status, healthError])

  const handleSelectTopologyNode = useCallback(
    (node: TopologyNode) => {
      const matchingRow = serviceRows.find((r) => r.key === node.id)
      if (matchingRow) {
        setSelectedService(matchingRow)
      } else {
        setSelectedService({
          key: node.id,
          displayName: getServiceMeta(node.id).label,
          status: node.status,
          latencyMs: node.latency_ms,
          lastProbe: topology?.generated_at,
        })
      }
    },
    [serviceRows, topology?.generated_at]
  )

  const selectedNodeTopology = useMemo(() => {
    if (!selectedService || !topology) return null
    const node = topology.nodes.find((n) => n.id === selectedService.key)
    const outgoing = topology.edges.filter((e) => e.source === selectedService.key)
    const incoming = topology.edges.filter((e) => e.target === selectedService.key)
    return { node, outgoing, incoming }
  }, [selectedService, topology])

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
          <h1 className="text-2xl font-bold text-white tracking-tight">System Health &amp; Topology</h1>
          <p className="text-sm text-slate-400 mt-1">
            Real-time health of all services and infrastructure.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          <span className="text-xs text-slate-400 inline-flex items-center gap-1.5">
            <span>Last updated: {formatHeaderTimestamp(lastUpdated)}</span>
            <RefreshCw
              className={`w-3.5 h-3.5 text-slate-500 ${isRefreshing ? 'animate-spin text-[#00C995]' : ''}`}
            />
          </span>
          <button
            type="button"
            onClick={() => void fetchAll(true)}
            disabled={isRefreshing}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#161B22] border border-white/[0.1] text-xs font-medium text-white hover:bg-white/[0.06] disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh ({countdown}s)</span>
          </button>
        </div>
      </div>

      {/* Partial API Warning Banner */}
      {(healthError || topologyError) && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-300 flex items-center justify-between gap-3">
          <span>
            {[healthError, topologyError].filter(Boolean).join(' · ')}
          </span>
          <button
            type="button"
            onClick={() => void fetchAll(true)}
            className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {/* Four KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Overall Health */}
        <div className={`rounded-xl border p-5 transition-colors ${overallMeta.cardCls}`}>
          <div className="flex items-start gap-3">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${overallMeta.iconWrapCls}`}>
              <Activity className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-400">Overall Health</p>
              <p className={`text-2xl font-bold mt-1 ${overallMeta.textCls}`}>
                {loading && !health ? '—' : overallMeta.label}
              </p>
              <p className={`text-xs mt-1.5 inline-flex items-center gap-1.5 ${overallMeta.subCls}`}>
                <overallMeta.Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{overallMeta.description}</span>
              </p>
            </div>
          </div>
        </div>

        {/* Card 2: Services */}
        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/[0.05] text-slate-300 flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-slate-400">Services</p>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span className="text-2xl font-bold text-white">
                  {loading && !health ? '—' : `${servicesOnlineCount} / ${serviceRows.length}`}
                </span>
                <span className="text-xs text-slate-400">Online</span>
              </div>
            </div>
          </div>
          <div className="mt-4 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#00C995] transition-all duration-300"
              style={{
                width:
                  serviceRows.length > 0
                    ? `${Math.round((servicesOnlineCount / serviceRows.length) * 100)}%`
                    : '0%',
              }}
            />
          </div>
        </div>

        {/* Card 3: Infrastructure */}
        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/[0.05] text-slate-300 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-slate-400">Infrastructure</p>
              <div className="flex items-baseline gap-1.5 mt-1">
                <span className="text-2xl font-bold text-white">
                  {loading && !health ? '—' : `${infraOnlineCount} / ${infraList.length}`}
                </span>
                <span className="text-xs text-slate-400">
                  {health?.admin?.redis ? 'Online (PG, Redis, Kafka)' : 'Online (PG, Kafka)'}
                </span>
              </div>
            </div>
          </div>
          <div className="mt-4 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#00C995] transition-all duration-300"
              style={{
                width:
                  infraList.length > 0
                    ? `${Math.round((infraOnlineCount / infraList.length) * 100)}%`
                    : '0%',
              }}
            />
          </div>
        </div>

        {/* Card 4: Avg. Latency */}
        <div className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-white/[0.05] text-slate-300 flex items-center justify-center shrink-0">
                <Share2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-400">Avg. Latency</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {avgLatencyMs !== null ? `${avgLatencyMs} ms` : '—'}
                </p>
                <p className="text-xs mt-1 text-slate-400">
                  {latencyDeltaMs === null ? (
                    <span>Current probe avg</span>
                  ) : (
                    <span className={latencyDeltaMs <= 0 ? 'text-[#00C995]' : 'text-amber-400'}>
                      {latencyDeltaMs <= 0 ? `↓ ${latencyDeltaMs} ms` : `↑ +${latencyDeltaMs} ms`} (vs. prev)
                    </span>
                  )}
                </p>
              </div>
            </div>
            <div className="w-20 h-10 shrink-0 self-end">
              {avgLatencyHistory.length >= 2 && (
                <Sparkline data={avgLatencyHistory} color="#00C995" height={36} />
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Service Health Table + Service Topology */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Service Health Table */}
        <section className="xl:col-span-6 rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-white">Service Health</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Live status, latency, and last probe for each service.
            </p>
          </div>

          {loading && !health ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Loading service probes...
            </div>
          ) : serviceRows.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No service probes returned by backend.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">Service</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Latency</th>
                    <th className="py-2.5 px-3">Last Probe</th>
                    <th className="py-2.5 pl-2 text-right">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] text-sm">
                  {serviceRows.map((row) => {
                    const meta = getServiceMeta(row.key)
                    const Icon = meta.icon
                    const badge = normalizeStatusBadge(row.status)
                    return (
                      <tr
                        key={row.key}
                        className="hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-2.5">
                            <span className="w-7 h-7 rounded-lg bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-slate-300 shrink-0">
                              <Icon className="w-3.5 h-3.5" />
                            </span>
                            <span className="font-medium text-white text-xs sm:text-sm">
                              {row.displayName}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${badge.pillCls}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${badge.dotCls}`} />
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-200 font-mono">
                          {typeof row.latencyMs === 'number' ? `${row.latencyMs} ms` : '—'}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-400">
                          {formatProbeTime(row.lastProbe)}
                        </td>
                        <td className="py-3 pl-2 text-right relative">
                          <button
                            type="button"
                            aria-label={`Actions for ${row.displayName}`}
                            onClick={(e) => {
                              e.stopPropagation()
                              setOpenMenuKey((prev) => (prev === row.key ? null : row.key))
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>

                          {openMenuKey === row.key && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-10 z-20 w-44 rounded-lg bg-[#161B22] border border-white/[0.1] shadow-xl py-1 text-left"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedService(row)
                                  setOpenMenuKey(null)
                                }}
                                className="w-full px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06] text-left"
                              >
                                Inspect Service Details
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuKey(null)
                                  void fetchAll(true)
                                }}
                                className="w-full px-3 py-1.5 text-xs text-slate-200 hover:bg-white/[0.06] text-left"
                              >
                                Re-run Health Probe
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Service Topology */}
        <section className="xl:col-span-6 rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
          <div className="mb-4 pr-10">
            <h2 className="text-base font-semibold text-white">Service Topology</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Service dependency graph with live health.
            </p>
          </div>
          <ServiceTopologyGraph
            topology={topology}
            loading={loading}
            error={topologyError}
            onSelectNode={handleSelectTopologyNode}
          />
        </section>
      </div>

      {/* Infrastructure Health Section */}
      <section className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5">
        <div className="mb-4">
          <h2 className="text-base font-semibold text-white">Infrastructure Health</h2>
          <p className="text-xs text-slate-400 mt-0.5">Core platform dependencies.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* PostgreSQL */}
          {(() => {
            const pg = health?.admin?.postgres
            const badge = normalizeStatusBadge(pg?.status || 'UNKNOWN')
            const totalConns = pg?.details?.total_conns
            const maxConns = pg?.details?.max_conns
            const connText =
              typeof totalConns === 'number' && typeof maxConns === 'number'
                ? `Connections: ${totalConns}/${maxConns}`
                : 'Connections: Not exposed'
            return (
              <div className="rounded-xl border border-white/[0.08] bg-[#0D1218] p-4 flex items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-slate-300 shrink-0">
                    <Database className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white">PostgreSQL</span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${badge.pillCls}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${badge.dotCls}`} />
                        {badge.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1.5">
                      {connText}
                      <span className="mx-1.5 text-slate-600">|</span>
                      {typeof pg?.latency_ms === 'number' ? `${pg.latency_ms} ms` : '—'}
                    </p>
                  </div>
                </div>
                <div className="w-20 h-9 shrink-0">
                  {pgLatencyHistory.length >= 2 && (
                    <Sparkline data={pgLatencyHistory} color="#00C995" height={32} />
                  )}
                </div>
              </div>
            )
          })()}

          {/* Redis */}
          {(() => {
            const rd = health?.admin?.redis
            if (!rd) {
              return (
                <div className="rounded-xl border border-white/[0.08] bg-[#0D1218] p-4 flex items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-slate-400 shrink-0">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-white">Redis</span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border bg-slate-500/12 text-slate-400 border-slate-500/30">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          Not Probed
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-1.5">
                        Memory usage &amp; probe not exposed by backend
                      </p>
                    </div>
                  </div>
                </div>
              )
            }
            const badge = normalizeStatusBadge(rd.status || 'UNKNOWN')
            const usedMem = typeof rd.details?.used_memory_human === 'string' ? rd.details.used_memory_human : null
            const maxMem = typeof rd.details?.maxmemory_human === 'string' && rd.details.maxmemory_human !== '0B'
              ? rd.details.maxmemory_human
              : null
            const memText = usedMem
              ? maxMem
                ? `Memory: ${usedMem} / ${maxMem}`
                : `Memory: ${usedMem}`
              : 'Memory: Not exposed'
            return (
              <div className="rounded-xl border border-white/[0.08] bg-[#0D1218] p-4 flex items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-slate-300 shrink-0">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white">Redis</span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${badge.pillCls}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${badge.dotCls}`} />
                        {badge.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1.5">
                      {memText}
                      <span className="mx-1.5 text-slate-600">|</span>
                      {typeof rd.latency_ms === 'number' ? `${rd.latency_ms} ms` : '—'}
                    </p>
                  </div>
                </div>
              </div>
            )
          })()}

          {/* Kafka */}
          {(() => {
            const kf = health?.admin?.kafka
            const badge = normalizeStatusBadge(kf?.status || 'UNKNOWN')
            const online = kf?.details?.brokers_online
            const configured = kf?.details?.configured_brokers
            const brokerText =
              typeof online === 'number' && typeof configured === 'number'
                ? `Brokers: ${online} / ${configured}`
                : 'Brokers: Count not exposed'
            return (
              <div className="rounded-xl border border-white/[0.08] bg-[#0D1218] p-4 flex items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-white/[0.04] border border-white/[0.06] flex items-center justify-center text-slate-300 shrink-0">
                    <Share2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white">Kafka</span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${badge.pillCls}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${badge.dotCls}`} />
                        {badge.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1.5">
                      {brokerText}
                      <span className="mx-1.5 text-slate-600">|</span>
                      {typeof kf?.latency_ms === 'number' ? `${kf.latency_ms} ms` : '—'}
                    </p>
                  </div>
                </div>
                <div className="w-20 h-9 shrink-0">
                  {kafkaLatencyHistory.length >= 2 && (
                    <Sparkline data={kafkaLatencyHistory} color="#00C995" height={32} />
                  )}
                </div>
              </div>
            )
          })()}
        </div>
      </section>

      {/* Service Detail Slide-Over Drawer */}
      <SlideOverDrawer
        isOpen={Boolean(selectedService)}
        onClose={() => setSelectedService(null)}
        title={selectedService ? `${selectedService.displayName} Details` : 'Service Details'}
        subtitle={selectedService ? `Service key: ${selectedService.key}` : undefined}
      >
        {selectedService && (
          <div className="space-y-5 text-sm">
            <div className="rounded-lg border border-white/[0.08] bg-[#0D1218] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">Status</span>
                <span className="font-medium text-white">{selectedService.status}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">Latency</span>
                <span className="font-mono text-white">
                  {typeof selectedService.latencyMs === 'number'
                    ? `${selectedService.latencyMs} ms`
                    : '—'}
                </span>
              </div>
              {typeof selectedService.httpStatus === 'number' && (
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">HTTP Status</span>
                  <span className="font-mono text-white">{selectedService.httpStatus}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">Last Probe</span>
                <span className="text-slate-200">{formatProbeTime(selectedService.lastProbe)}</span>
              </div>
              {selectedService.error && (
                <div className="pt-2 border-t border-white/[0.06]">
                  <span className="text-xs text-red-400 block mb-1">Probe Error</span>
                  <p className="text-xs text-red-300 font-mono break-all">{selectedService.error}</p>
                </div>
              )}
            </div>

            {selectedNodeTopology?.node && (
              <div className="space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Topology Dependencies ({selectedNodeTopology.outgoing.length})
                </h4>
                {selectedNodeTopology.outgoing.length === 0 ? (
                  <p className="text-xs text-slate-500">No downstream dependencies.</p>
                ) : (
                  <div className="space-y-2">
                    {selectedNodeTopology.outgoing.map((edge) => (
                      <div
                        key={`${edge.source}-${edge.target}`}
                        className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#0D1218] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="text-white font-medium">
                            {getServiceMeta(edge.target).label}
                          </span>
                          <span className="text-slate-500 ml-2">({edge.protocol})</span>
                        </div>
                        <span className="text-slate-300">{edge.status}</span>
                      </div>
                    ))}
                  </div>
                )}

                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 pt-2">
                  Upstream Consumers ({selectedNodeTopology.incoming.length})
                </h4>
                {selectedNodeTopology.incoming.length === 0 ? (
                  <p className="text-xs text-slate-500">No upstream consumers.</p>
                ) : (
                  <div className="space-y-2">
                    {selectedNodeTopology.incoming.map((edge) => (
                      <div
                        key={`${edge.source}-${edge.target}`}
                        className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#0D1218] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="text-white font-medium">
                            {getServiceMeta(edge.source).label}
                          </span>
                          <span className="text-slate-500 ml-2">({edge.protocol})</span>
                        </div>
                        <span className="text-slate-300">{edge.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>
    </div>
  )
}
