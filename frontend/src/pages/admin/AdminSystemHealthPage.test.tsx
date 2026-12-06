import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import AdminSystemHealthPage from './AdminSystemHealthPage'
import ServiceTopologyGraph from '../../components/admin/ServiceTopologyGraph'
import type { PlatformTopology } from '../../api/admin'

describe('AdminSystemHealthPage', () => {
  it('renders header, KPI cards, service health, topology, and infrastructure sections', () => {
    const html = renderToString(<AdminSystemHealthPage />).replace(/<!-- -->/g, '')
    expect(html).toContain('System Health &amp; Topology')
    expect(html).toContain('Real-time health of all services and infrastructure.')
    expect(html).toContain('Overall Health')
    expect(html).toContain('Services')
    expect(html).toContain('Infrastructure')
    expect(html).toContain('Avg. Latency')
    expect(html).toContain('Service Health')
    expect(html).toContain('Service Topology')
    expect(html).toContain('Infrastructure Health')
    expect(html).toContain('PostgreSQL')
    expect(html).toContain('Redis')
    expect(html).toContain('Kafka')
    expect(html).toContain('Refresh (30s)')
  })
})

describe('ServiceTopologyGraph', () => {
  it('renders topology nodes, edges, and summary counts from backend payload', () => {
    const mockTopology: PlatformTopology = {
      generated_at: '2026-12-06T09:00:00Z',
      total_nodes: 3,
      nodes: [
        { id: 'admin', name: 'admin', tier: 'control_plane', status: 'UP', dependencies: ['postgres'] },
        { id: 'auth', name: 'auth', tier: 'core_accounts', status: 'UP', latency_ms: 14, dependencies: ['postgres'] },
        { id: 'postgres', name: 'postgres', tier: 'infrastructure', status: 'UP', latency_ms: 4, dependencies: [] },
      ],
      edges: [
        { source: 'admin', target: 'postgres', protocol: 'TCP (pgxpool)', status: 'HEALTHY' },
        { source: 'auth', target: 'postgres', protocol: 'TCP (SQL)', status: 'HEALTHY' },
      ],
      summary: { UP: 3, DEGRADED: 0, DOWN: 0, TIMEOUT: 0, UNKNOWN: 0 },
    }

    const html = renderToString(<ServiceTopologyGraph topology={mockTopology} />).replace(/<!-- -->/g, '')
    expect(html).toContain('Admin Service')
    expect(html).toContain('Auth Service')
    expect(html).toContain('PostgreSQL')
    expect(html).toContain('Healthy (3)')
    expect(html).toContain('3 nodes · 2 edges')
  })

  it('renders explicit error state when topology fetch fails', () => {
    const html = renderToString(
      <ServiceTopologyGraph topology={null} error="Failed to fetch /api/v1/admin/topology" />
    )
    expect(html).toContain('Failed to fetch /api/v1/admin/topology')
  })
})
