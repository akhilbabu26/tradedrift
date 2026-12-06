import { useState, useMemo } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Server,
  ShieldAlert,
  Network,
  FileText,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  adminApi,
  type AdminIncident,
  type CorrelatedIncidentResponse,
  type TopologyNode,
} from '../../api/admin'
import SlideOverDrawer from '../common/SlideOverDrawer'

interface IncidentDetailsPanelProps {
  incident: AdminIncident | null
  loadingDetails?: boolean
  detailsError?: string | null
  correlated: CorrelatedIncidentResponse | null
  loadingCorrelated?: boolean
  correlatedError?: string | null
  topologyNodes?: TopologyNode[]
  onResolved?: (updated: AdminIncident) => void
  onRetryCorrelated?: () => void
}

const SERVICE_LABELS: Record<string, string> = {
  admin: 'Admin Service',
  auth: 'Auth Service',
  wallet: 'Wallet Service',
  trade: 'Matching / Trade Engine',
  portfolio: 'Portfolio Service',
  liquidity_engine: 'Liquidity Engine',
  notification: 'Notification Service',
  postgres: 'PostgreSQL',
  kafka: 'Kafka',
}

function formatServiceName(name: string): string {
  return SERVICE_LABELS[name] ?? name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function formatStatusBadge(status: string): { label: string; cls: string; dotCls: string } {
  switch (status.toUpperCase()) {
    case 'OPEN':
      return {
        label: 'Open',
        cls: 'bg-red-500/15 text-red-400 border-red-500/30',
        dotCls: 'bg-red-400',
      }
    case 'INVESTIGATING':
      return {
        label: 'Investigating',
        cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
        dotCls: 'bg-amber-400',
      }
    case 'RESOLVED':
      return {
        label: 'Resolved',
        cls: 'bg-[#00C995]/15 text-[#00C995] border-[#00C995]/30',
        dotCls: 'bg-[#00C995]',
      }
    default:
      return {
        label: status,
        cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
        dotCls: 'bg-slate-400',
      }
  }
}

function formatSeverityLabel(sev: string): { label: string; cls: string } {
  switch (sev.toUpperCase()) {
    case 'P1_CRITICAL':
      return { label: 'Critical', cls: 'text-red-400' }
    case 'P2_HIGH':
      return { label: 'High', cls: 'text-red-400' }
    case 'P3_MODERATE':
      return { label: 'Medium', cls: 'text-amber-400' }
    default:
      return { label: sev, cls: 'text-sky-400' }
  }
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

function formatDuration(triggeredAt: string, resolvedAt?: string): string {
  const start = new Date(triggeredAt).getTime()
  if (Number.isNaN(start)) return '—'
  const end = resolvedAt ? new Date(resolvedAt).getTime() : Date.now()
  const totalSec = Math.max(0, Math.floor((end - start) / 1000))
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  if (hours > 0) return `${hours}h ${mins}m`
  if (mins > 0) return `${mins}m ${secs}s`
  return `${secs}s`
}

function getNodeStatusColor(status?: string): { stroke: string; fill: string; text: string; dot: string } {
  const s = (status || 'UNKNOWN').toUpperCase()
  if (s === 'UP' || s === 'HEALTHY') {
    return {
      stroke: 'rgba(0, 201, 149, 0.5)',
      fill: 'rgba(0, 201, 149, 0.08)',
      text: '#00C995',
      dot: '#00C995',
    }
  }
  if (s === 'DEGRADED') {
    return {
      stroke: 'rgba(245, 158, 11, 0.6)',
      fill: 'rgba(245, 158, 11, 0.08)',
      text: '#FBBF24',
      dot: '#F59E0B',
    }
  }
  if (s === 'DOWN' || s === 'TIMEOUT') {
    return {
      stroke: 'rgba(239, 68, 68, 0.65)',
      fill: 'rgba(239, 68, 68, 0.1)',
      text: '#F87171',
      dot: '#EF4444',
    }
  }
  return {
    stroke: 'rgba(148, 163, 184, 0.35)',
    fill: 'rgba(30, 41, 59, 0.5)',
    text: '#94A3B8',
    dot: '#94A3B8',
  }
}

export default function IncidentDetailsPanel({
  incident,
  loadingDetails = false,
  detailsError = null,
  correlated,
  loadingCorrelated = false,
  correlatedError = null,
  topologyNodes = [],
  onResolved,
  onRetryCorrelated,
}: IncidentDetailsPanelProps) {
  const [correlatedDrawerOpen, setCorrelatedDrawerOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [rootCauseInput, setRootCauseInput] = useState('')
  const [resolving, setResolving] = useState(false)
  const [resolveError, setResolveError] = useState<string | null>(null)

  const nodeStatusMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const n of topologyNodes) {
      map.set(n.id, n.status)
    }
    return map
  }, [topologyNodes])

  const handleResolveSubmit = async () => {
    if (!incident || resolving) return
    setResolving(true)
    setResolveError(null)
    try {
      const res = await adminApi.resolveIncident(incident.id, rootCauseInput.trim())
      toast.success(`Incident ${incident.id.slice(0, 8)} resolved`)
      setConfirmOpen(false)
      setRootCauseInput('')
      onResolved?.(res.data.incident)
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string; message?: string } } })?.response?.data
          ?.error ||
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Failed to resolve incident'
      setResolveError(msg)
      toast.error(msg)
    } finally {
      setResolving(false)
    }
  }

  if (loadingDetails && !incident) {
    return (
      <aside className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5 text-xs text-slate-400">
        Loading incident details...
      </aside>
    )
  }

  if (detailsError && !incident) {
    return (
      <aside className="rounded-xl border border-red-500/30 bg-red-500/10 p-5 text-xs text-red-300">
        {detailsError}
      </aside>
    )
  }

  if (!incident) {
    return (
      <aside className="rounded-xl border border-white/[0.08] bg-[#11161D] p-6 text-center text-xs text-slate-400">
        Select an incident from the table to inspect details and blast radius.
      </aside>
    )
  }

  const statusBadge = formatStatusBadge(incident.status)
  const sevInfo = formatSeverityLabel(incident.severity)
  const isResolved = incident.status.toUpperCase() === 'RESOLVED'
  const affectedDeps = correlated?.affected_dependencies ?? []
  const primaryColor = getNodeStatusColor(
    nodeStatusMap.get(incident.service_name) ?? (isResolved ? 'UP' : 'DOWN')
  )

  return (
    <>
      <aside className="rounded-xl border border-white/[0.08] bg-[#11161D] p-5 flex flex-col gap-5">
        {/* Header: ID + Status */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono text-slate-400">
                {incident.id}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${statusBadge.cls}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dotCls}`} />
                {statusBadge.label}
              </span>
            </div>
            <h3 className="text-base font-semibold text-white mt-2 leading-snug">
              {incident.title}
            </h3>
          </div>
        </div>

        {/* Metadata Grid */}
        <div className="grid grid-cols-2 gap-3 rounded-lg border border-white/[0.06] bg-[#0D1218] p-3.5 text-xs">
          <div>
            <span className="text-slate-500 block">Severity</span>
            <span className={`font-semibold mt-0.5 inline-block ${sevInfo.cls}`}>
              {sevInfo.label}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">Affected Service</span>
            <span className="font-medium text-white mt-0.5 inline-flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5 text-slate-400" />
              {formatServiceName(incident.service_name)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">Started At</span>
            <span className="text-slate-200 mt-0.5 inline-block">
              {formatDateTime(incident.triggered_at)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">Duration</span>
            <span className="text-slate-200 mt-0.5 inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-slate-400" />
              {formatDuration(incident.triggered_at, incident.resolved_at)}
            </span>
          </div>
        </div>

        {/* Description / Root Cause */}
        <div>
          <h4 className="text-xs font-semibold text-slate-300 mb-1.5">Description</h4>
          <p className="text-xs text-slate-400 leading-relaxed">
            {incident.root_cause
              ? incident.root_cause
              : `Autonomous health probe detected ${incident.probe_failure_count} failure(s) on ${formatServiceName(incident.service_name)}. Last seen at ${formatDateTime(incident.last_seen_at)}.`}
          </p>
        </div>

        {/* Blast Radius (Correlated Services) */}
        <div className="pt-4 border-t border-white/[0.06] space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold text-white">
              Blast Radius (Correlated Services)
            </h4>
            {loadingCorrelated && (
              <span className="text-[11px] text-slate-400">Loading...</span>
            )}
          </div>

          {correlatedError ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300 flex items-center justify-between gap-2">
              <span>{correlatedError}</span>
              {onRetryCorrelated && (
                <button
                  type="button"
                  onClick={onRetryCorrelated}
                  className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-medium"
                >
                  Retry
                </button>
              )}
            </div>
          ) : affectedDeps.length === 0 ? (
            <p className="text-xs text-slate-500">
              {loadingCorrelated
                ? 'Evaluating correlated dependencies...'
                : 'No correlated downstream or upstream services returned.'}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {affectedDeps.map((dep) => {
                  const st = nodeStatusMap.get(dep)
                  const c = getNodeStatusColor(st)
                  return (
                    <span
                      key={dep}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border border-white/[0.08] bg-[#0D1218] text-slate-200"
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: c.dot }}
                      />
                      {formatServiceName(dep)}
                    </span>
                  )
                })}
              </div>

              {/* Service Impact Topology SVG */}
              <div className="rounded-lg border border-white/[0.06] bg-[#0D1218] p-3">
                <p className="text-[11px] text-slate-400 mb-2">Service Impact Topology</p>
                <svg
                  viewBox="0 0 360 155"
                  className="w-full h-auto select-none"
                  role="img"
                  aria-label="Service impact topology"
                >
                  {/* Primary service node at top center */}
                  <g transform="translate(105, 8)">
                    <rect
                      width="150"
                      height="36"
                      rx="8"
                      fill={primaryColor.fill}
                      stroke={primaryColor.stroke}
                      strokeWidth="1.2"
                    />
                    <circle cx="14" cy="18" r="3.5" fill={primaryColor.dot} />
                    <text x="24" y="22" fill="#F8FAFC" fontSize="11" fontWeight="600">
                      {formatServiceName(incident.service_name).slice(0, 18)}
                    </text>
                  </g>

                  {/* Correlated dependency nodes along bottom */}
                  {affectedDeps.slice(0, 4).map((dep, idx, arr) => {
                    const count = arr.length
                    const span = 340
                    const step = span / count
                    const cx = 10 + step * idx + step / 2
                    const boxW = Math.min(96, step - 8)
                    const depColor = getNodeStatusColor(nodeStatusMap.get(dep))

                    return (
                      <g key={dep}>
                        <path
                          d={`M 180 44 C 180 72, ${cx} 72, ${cx} 102`}
                          fill="none"
                          stroke={depColor.stroke}
                          strokeWidth="1.3"
                        />
                        <g transform={`translate(${cx - boxW / 2}, 102)`}>
                          <rect
                            width={boxW}
                            height="34"
                            rx="7"
                            fill={depColor.fill}
                            stroke={depColor.stroke}
                            strokeWidth="1.1"
                          />
                          <circle cx="10" cy="17" r="3" fill={depColor.dot} />
                          <text x="18" y="21" fill="#E2E8F0" fontSize="9.5" fontWeight="500">
                            {formatServiceName(dep).slice(0, 11)}
                          </text>
                        </g>
                      </g>
                    )
                  })}
                </svg>
              </div>
            </>
          )}
        </div>

        {/* Bottom Actions */}
        <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={() => setCorrelatedDrawerOpen(true)}
            className="flex-1 px-3.5 py-2 rounded-lg bg-[#161B22] border border-white/[0.1] text-xs font-medium text-white hover:bg-white/[0.06] transition-colors inline-flex items-center justify-center gap-1.5"
          >
            <Network className="w-3.5 h-3.5 text-slate-300" />
            <span>View Correlated</span>
          </button>

          <button
            type="button"
            disabled={isResolved || resolving}
            onClick={() => {
              setResolveError(null)
              setConfirmOpen(true)
            }}
            className="flex-1 px-3.5 py-2 rounded-lg bg-[#00C995] hover:bg-[#00b384] disabled:bg-[#00C995]/25 disabled:text-[#00C995]/70 text-[#071014] text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isResolved ? 'Resolved' : 'Resolve Incident'}</span>
          </button>
        </div>
      </aside>

      {/* Correlated Forensic Details Drawer */}
      <SlideOverDrawer
        isOpen={correlatedDrawerOpen}
        onClose={() => setCorrelatedDrawerOpen(false)}
        title="Correlated Blast Radius & Audit Logs"
        subtitle={`Incident ${incident.id}`}
      >
        <div className="space-y-5 text-xs">
          {correlated && (
            <div className="rounded-lg border border-white/[0.08] bg-[#0D1218] p-3.5 space-y-1.5">
              <p className="text-slate-400">Correlation Window</p>
              <p className="text-white font-mono">
                {formatDateTime(correlated.correlation_window_start)} →{' '}
                {formatDateTime(correlated.correlation_window_end)}
              </p>
            </div>
          )}

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Affected Dependencies ({affectedDeps.length})
            </h4>
            {affectedDeps.length === 0 ? (
              <p className="text-slate-500">No correlated dependencies reported.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {affectedDeps.map((dep) => (
                  <span
                    key={dep}
                    className="px-2.5 py-1 rounded-md border border-white/[0.08] bg-[#0D1218] text-slate-200"
                  >
                    {formatServiceName(dep)}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Time-Correlated Admin Audit Logs ({correlated?.correlated_audit_logs?.length ?? 0})
            </h4>
            {!correlated?.correlated_audit_logs || correlated.correlated_audit_logs.length === 0 ? (
              <p className="text-slate-500">
                No administrative audit actions occurred inside this incident window.
              </p>
            ) : (
              <div className="space-y-2">
                {correlated.correlated_audit_logs.map((log, i) => (
                  <div
                    key={log.id || i}
                    className="rounded-lg border border-white/[0.06] bg-[#0D1218] p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between text-white font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        {log.action || 'ADMIN_ACTION'}
                      </span>
                      <span className="text-slate-400 font-normal">
                        {formatDateTime(log.created_at)}
                      </span>
                    </div>
                    {log.target_id && (
                      <p className="text-slate-400">Target: {log.target_id}</p>
                    )}
                    {log.reason && <p className="text-slate-300">Reason: {log.reason}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </SlideOverDrawer>

      {/* Resolve Confirmation Modal */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Incident Resolution"
        >
          <div className="w-full max-w-md rounded-xl border border-white/[0.1] bg-[#11161D] p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#00C995]/15 text-[#00C995] flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-white">Resolve Incident</h3>
                <p className="text-xs text-slate-400 mt-1">
                  Confirm manual resolution for <span className="font-mono text-slate-200">{incident.id}</span>:
                </p>
                <p className="text-xs font-medium text-white mt-1">{incident.title}</p>
              </div>
            </div>

            <div>
              <label
                htmlFor="incident-root-cause"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Root Cause / Resolution Summary (optional)
              </label>
              <textarea
                id="incident-root-cause"
                rows={3}
                value={rootCauseInput}
                onChange={(e) => setRootCauseInput(e.target.value)}
                placeholder="Describe root cause or remediation steps..."
                className="w-full rounded-lg bg-[#0B0F14] border border-white/[0.1] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00C995]/50"
              />
            </div>

            {resolveError && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{resolveError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={resolving}
                onClick={() => setConfirmOpen(false)}
                className="px-3.5 py-2 rounded-lg bg-[#161B22] border border-white/[0.1] text-xs font-medium text-slate-300 hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resolving}
                onClick={() => void handleResolveSubmit()}
                className="px-4 py-2 rounded-lg bg-[#00C995] hover:bg-[#00b384] disabled:opacity-50 text-[#071014] text-xs font-semibold transition-colors"
              >
                {resolving ? 'Resolving...' : 'Confirm Resolve'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
