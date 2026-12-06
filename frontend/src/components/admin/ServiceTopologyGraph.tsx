import { useMemo, useState } from 'react'
import { Maximize2, Minimize2, X, Network } from 'lucide-react'
import type { PlatformTopology, TopologyNode } from '../../api/admin'

interface ServiceTopologyGraphProps {
  topology: PlatformTopology | null
  loading?: boolean
  error?: string | null
  onSelectNode?: (node: TopologyNode) => void
}

const DISPLAY_NAMES: Record<string, string> = {
  admin: 'Admin Service',
  auth: 'Auth Service',
  wallet: 'Wallet Service',
  trade: 'Trade / Matching',
  portfolio: 'Portfolio Service',
  liquidity_engine: 'Liquidity Engine',
  notification: 'Notification',
  postgres: 'PostgreSQL',
  kafka: 'Kafka',
}

function getNodeDisplayName(name: string): string {
  return DISPLAY_NAMES[name] ?? name.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function getStatusColors(status: string): {
  stroke: string
  fill: string
  dot: string
  text: string
  edge: string
} {
  const s = status.toUpperCase()
  if (s === 'UP' || s === 'HEALTHY') {
    return {
      stroke: 'rgba(0, 201, 149, 0.55)',
      fill: 'rgba(0, 201, 149, 0.08)',
      dot: '#00C995',
      text: '#00C995',
      edge: 'rgba(0, 201, 149, 0.65)',
    }
  }
  if (s === 'DEGRADED') {
    return {
      stroke: 'rgba(245, 158, 11, 0.6)',
      fill: 'rgba(245, 158, 11, 0.08)',
      dot: '#F59E0B',
      text: '#FBBF24',
      edge: 'rgba(245, 158, 11, 0.7)',
    }
  }
  if (s === 'DOWN' || s === 'TIMEOUT' || s === 'UNHEALTHY') {
    return {
      stroke: 'rgba(239, 68, 68, 0.65)',
      fill: 'rgba(239, 68, 68, 0.08)',
      dot: '#EF4444',
      text: '#F87171',
      edge: 'rgba(239, 68, 68, 0.75)',
    }
  }
  return {
    stroke: 'rgba(148, 163, 184, 0.35)',
    fill: 'rgba(30, 41, 59, 0.55)',
    dot: '#94A3B8',
    text: '#94A3B8',
    edge: 'rgba(148, 163, 184, 0.45)',
  }
}

interface PositionedNode {
  node: TopologyNode
  x: number
  y: number
  width: number
  height: number
}

const SVG_WIDTH = 820
const SVG_HEIGHT = 360
const NODE_W = 156
const NODE_H = 48

function computeNodePositions(nodes: TopologyNode[]): Map<string, PositionedNode> {
  const rows: TopologyNode[][] = [[], [], []]
  for (const n of nodes) {
    if (n.tier === 'control_plane' || n.tier === 'edge_notification') {
      rows[0].push(n)
    } else if (n.tier === 'infrastructure') {
      rows[2].push(n)
    } else {
      rows[1].push(n)
    }
  }

  const rowY = [54, 180, 306]
  const map = new Map<string, PositionedNode>()

  rows.forEach((rowNodes, rowIdx) => {
    const count = rowNodes.length
    if (count === 0) return
    const totalSpan = Math.min(SVG_WIDTH - 48, count * (NODE_W + 32))
    const startX = (SVG_WIDTH - totalSpan) / 2 + totalSpan / (count * 2)
    const step = totalSpan / count

    rowNodes.forEach((node, idx) => {
      map.set(node.id, {
        node,
        x: startX + idx * step,
        y: rowY[rowIdx],
        width: NODE_W,
        height: NODE_H,
      })
    })
  })

  return map
}

export default function ServiceTopologyGraph({
  topology,
  loading = false,
  error = null,
  onSelectNode,
}: ServiceTopologyGraphProps) {
  const [expanded, setExpanded] = useState(false)
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null)

  const positions = useMemo(
    () => computeNodePositions(topology?.nodes ?? []),
    [topology?.nodes]
  )

  const renderGraphSvg = (isModal: boolean) => {
    if (loading && !topology) {
      return (
        <div className="h-[300px] flex items-center justify-center text-xs text-slate-400">
          Loading service topology...
        </div>
      )
    }

    if (error && !topology) {
      return (
        <div className="h-[300px] flex flex-col items-center justify-center gap-2 text-xs text-red-400">
          <Network className="w-5 h-5 opacity-70" />
          <span>{error}</span>
        </div>
      )
    }

    if (!topology || topology.nodes.length === 0) {
      return (
        <div className="h-[300px] flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
          <Network className="w-5 h-5 opacity-60" />
          <span>No topology nodes returned by backend.</span>
        </div>
      )
    }

    return (
      <div className={isModal ? 'w-full h-full flex flex-col' : 'w-full'}>
        <svg
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className="w-full h-auto select-none"
          role="img"
          aria-label="Service dependency topology graph"
        >
          <defs>
            {(['HEALTHY', 'DEGRADED', 'DOWN', 'UNKNOWN'] as const).map((st) => {
              const c = getStatusColors(st).edge
              return (
                <marker
                  key={st}
                  id={`arrow-${st}-${isModal ? 'modal' : 'card'}`}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill={c} />
                </marker>
              )
            })}
          </defs>

          {/* Subtle tier labels */}
          <text x="16" y="24" fill="#64748B" fontSize="10" fontWeight="600" letterSpacing="0.08em">
            CONTROL &amp; EDGE
          </text>
          <text x="16" y="148" fill="#64748B" fontSize="10" fontWeight="600" letterSpacing="0.08em">
            CORE &amp; TRADING
          </text>
          <text x="16" y="274" fill="#64748B" fontSize="10" fontWeight="600" letterSpacing="0.08em">
            INFRASTRUCTURE
          </text>

          {/* Dependency Edges */}
          {topology.edges.map((edge) => {
            const src = positions.get(edge.source)
            const dst = positions.get(edge.target)
            if (!src || !dst) return null

            const sameRow = Math.abs(src.y - dst.y) < 10
            const x1 = sameRow ? (src.x < dst.x ? src.x + src.width / 2 : src.x - src.width / 2) : src.x
            const y1 = sameRow ? src.y : src.y + src.height / 2
            const x2 = sameRow ? (src.x < dst.x ? dst.x - dst.width / 2 : dst.x + dst.width / 2) : dst.x
            const y2 = sameRow ? dst.y : dst.y - dst.height / 2

            const midY = (y1 + y2) / 2
            const d = sameRow
              ? `M ${x1} ${y1} Q ${(x1 + x2) / 2} ${y1 - 28} ${x2} ${y2}`
              : `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`

            const stKey = (['HEALTHY', 'DEGRADED', 'DOWN', 'UNKNOWN'].includes(edge.status.toUpperCase())
              ? edge.status.toUpperCase()
              : 'UNKNOWN')
            const colors = getStatusColors(stKey)
            const edgeKey = `${edge.source}->${edge.target}`
            const isHovered = hoveredEdge === edgeKey

            return (
              <g
                key={edgeKey}
                onMouseEnter={() => setHoveredEdge(edgeKey)}
                onMouseLeave={() => setHoveredEdge(null)}
              >
                <path
                  d={d}
                  fill="none"
                  stroke={colors.edge}
                  strokeWidth={isHovered ? 2.4 : 1.5}
                  strokeDasharray={stKey === 'UNKNOWN' ? '4 4' : undefined}
                  markerEnd={`url(#arrow-${stKey}-${isModal ? 'modal' : 'card'})`}
                />
                <title>{`${edge.source} → ${edge.target} (${edge.protocol}) • ${edge.status}`}</title>
              </g>
            )
          })}

          {/* Nodes */}
          {Array.from(positions.values()).map(({ node, x, y, width, height }) => {
            const colors = getStatusColors(node.status)
            const label = getNodeDisplayName(node.name)
            return (
              <g
                key={node.id}
                transform={`translate(${x - width / 2}, ${y - height / 2})`}
                className={onSelectNode ? 'cursor-pointer' : undefined}
                onClick={() => onSelectNode?.(node)}
              >
                <rect
                  width={width}
                  height={height}
                  rx={10}
                  ry={10}
                  fill="#10151C"
                  stroke={colors.stroke}
                  strokeWidth={1.3}
                />
                <rect
                  width={width}
                  height={height}
                  rx={10}
                  ry={10}
                  fill={colors.fill}
                />
                <circle cx={16} cy={height / 2} r={4} fill={colors.dot} />
                <text
                  x={28}
                  y={21}
                  fill="#F8FAFC"
                  fontSize="11.5"
                  fontWeight="600"
                >
                  {label.length > 17 ? `${label.slice(0, 16)}…` : label}
                </text>
                <text
                  x={28}
                  y={36}
                  fill={colors.text}
                  fontSize="9.5"
                  fontWeight="500"
                >
                  {node.status}
                  {typeof node.latency_ms === 'number' && node.latency_ms > 0
                    ? ` · ${node.latency_ms} ms`
                    : ''}
                </text>
              </g>
            )
          })}
        </svg>

        {/* Legend */}
        <div className="mt-3 pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#00C995]" />
              Healthy ({topology.summary?.UP ?? 0})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Degraded ({topology.summary?.DEGRADED ?? 0})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-400" />
              Down / Timeout ({(topology.summary?.DOWN ?? 0) + (topology.summary?.TIMEOUT ?? 0)})
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-slate-400" />
              Unknown ({topology.summary?.UNKNOWN ?? 0})
            </span>
          </div>
          <span className="text-slate-500">
            {topology.total_nodes} nodes · {topology.edges.length} edges
          </span>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="relative">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label="Expand service topology"
          title="Expand topology"
          className="absolute -top-11 right-0 p-2 rounded-lg bg-[#161B22] border border-white/[0.08] text-slate-400 hover:text-white hover:border-white/20 transition-colors"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
        {renderGraphSvg(false)}
      </div>

      {expanded && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-8"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Service Topology"
        >
          <div className="w-full max-w-6xl rounded-2xl bg-[#11161D] border border-white/[0.1] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-white">Service Topology — Fullscreen</h3>
                <p className="text-xs text-slate-400">
                  Live dependency graph from GET /api/v1/admin/topology. Click any node to inspect.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  aria-label="Collapse topology"
                  className="p-2 rounded-lg bg-[#161B22] border border-white/[0.08] text-slate-300 hover:text-white transition-colors"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  aria-label="Close topology modal"
                  className="p-2 rounded-lg bg-[#161B22] border border-white/[0.08] text-slate-300 hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {renderGraphSvg(true)}
          </div>
        </div>
      )}
    </>
  )
}
