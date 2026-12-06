import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import AdminIncidentsPage from './AdminIncidentsPage'
import IncidentDetailsPanel from '../../components/admin/IncidentDetailsPanel'
import type { AdminIncident, CorrelatedIncidentResponse } from '../../api/admin'

describe('AdminIncidentsPage', () => {
  it('renders header, KPI cards, filters, and incidents table', () => {
    const html = renderToString(<AdminIncidentsPage />).replace(/<!-- -->/g, '')
    expect(html).toContain('Incidents &amp; Blast Radius')
    expect(html).toContain('Track, investigate, and resolve platform incidents.')
    expect(html).toContain('Open Incidents')
    expect(html).toContain('Resolved Incidents')
    expect(html).toContain('MTTD')
    expect(html).toContain('MTTR')
    expect(html).toContain('Create Incident')
    expect(html).toContain('Search ID or title...')
  })
})

describe('IncidentDetailsPanel', () => {
  const sampleIncident: AdminIncident = {
    id: 'inc-1042',
    service_name: 'trade',
    severity: 'P2_HIGH',
    status: 'OPEN',
    title: 'Matching engine latency spike',
    triggered_at: '2026-12-05T11:28:00Z',
    detected_at: '2026-12-05T11:28:00Z',
    last_seen_at: '2026-12-05T11:30:00Z',
    probe_failure_count: 3,
    created_at: '2026-12-05T11:28:00Z',
    updated_at: '2026-12-05T11:30:00Z',
  }

  const sampleCorrelated: CorrelatedIncidentResponse = {
    incident: sampleIncident,
    affected_dependencies: ['kafka', 'postgres', 'wallet'],
    correlated_audit_logs: [],
    correlation_window_start: '2026-12-05T11:13:00Z',
    correlation_window_end: '2026-12-05T11:45:00Z',
  }

  it('renders incident details, blast radius dependencies, and action buttons', () => {
    const html = renderToString(
      <IncidentDetailsPanel
        incident={sampleIncident}
        correlated={sampleCorrelated}
      />
    ).replace(/<!-- -->/g, '')

    expect(html).toContain('inc-1042')
    expect(html).toContain('Matching engine latency spike')
    expect(html).toContain('Blast Radius (Correlated Services)')
    expect(html).toContain('Service Impact Topology')
    expect(html).toContain('Kafka')
    expect(html).toContain('PostgreSQL')
    expect(html).toContain('Wallet Service')
    expect(html).toContain('View Correlated')
    expect(html).toContain('Resolve Incident')
  })

  it('renders non-crashing correlated error banner when correlated API fails', () => {
    const html = renderToString(
      <IncidentDetailsPanel
        incident={sampleIncident}
        correlated={null}
        correlatedError="Failed to load correlated blast-radius services"
      />
    ).replace(/<!-- -->/g, '')

    expect(html).toContain('Matching engine latency spike')
    expect(html).toContain('Failed to load correlated blast-radius services')
  })
})
