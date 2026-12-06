import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import AdminAuditPage from './AdminAuditPage'
import OperationDetailsPanel from '../../components/admin/OperationDetailsPanel'
import type { AdminOperationDTO } from '../../api/admin'

describe('AdminAuditPage', () => {
  it('renders header, 4 KPI cards, search, filters, and Export CSV', () => {
    const html = renderToString(<AdminAuditPage />).replace(/<!-- -->/g, '')
    expect(html).toContain('Audit &amp; Operations Log')
    expect(html).toContain('Immutable record of all administrative operations')
    expect(html).toContain('Total Operations')
    expect(html).toContain('Successful')
    expect(html).toContain('Failed')
    expect(html).toContain('Last 24 Hours')
    expect(html).toContain('Export CSV')
    expect(html).toContain('Search by operation ID, admin, or target...')
  })
})

describe('OperationDetailsPanel', () => {
  const sampleOp: AdminOperationDTO = {
    operation_id: 'OP-8F2A91',
    admin_id: 'admin-001',
    operation_type: 'HALT_MARKET',
    target_id: 'BTC-USDT',
    reason: 'High volatility',
    status: 'COMPLETED',
    response: { message: 'Market BTC-USDT halted successfully.' },
    created_at: '2026-12-06T12:38:00Z',
  }

  it('renders read-only operation details, result payload, and related context', () => {
    const html = renderToString(<OperationDetailsPanel operation={sampleOp} />).replace(/<!-- -->/g, '')
    expect(html).toContain('Operation Details')
    expect(html).toContain('Halt Market')
    expect(html).toContain('OP-8F2A91')
    expect(html).toContain('BTC-USDT')
    expect(html).toContain('High volatility')
    expect(html).toContain('Market BTC-USDT halted successfully.')
    expect(html).toContain('ACTIVE')
    expect(html).toContain('HALTED')
    expect(html).toContain('Recorded and immutable')
    expect(html).toContain('Not exposed by API')
  })

  it('renders copy action when idempotency_key is provided', () => {
    const withKey: AdminOperationDTO = {
      ...sampleOp,
      idempotency_key: 'adm-halt-btc-123456',
    }
    const html = renderToString(<OperationDetailsPanel operation={withKey} />).replace(/<!-- -->/g, '')
    expect(html).toContain('adm-halt-btc-1')
    expect(html).toContain('Copy idempotency key')
  })
})
