import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import AdminMarketsPage from './AdminMarketsPage'
import MarketControlPanel, { type ManagedMarket } from '../../components/admin/MarketControlPanel'

describe('AdminMarketsPage', () => {
  it('renders header, KPI cards, and Markets table shell', () => {
    const html = renderToString(<AdminMarketsPage />).replace(/<!-- -->/g, '')
    expect(html).toContain('Market Controls')
    expect(html).toContain('Halt, resume, and manage trading markets')
    expect(html).toContain('Total Markets')
    expect(html).toContain('Active Markets')
    expect(html).toContain('Halted Markets')
    expect(html).toContain('Reconciliation')
    expect(html).toContain('Search markets...')
  })
})

describe('MarketControlPanel', () => {
  const activeMarket: ManagedMarket = {
    id: 'mkt-btc-usdt',
    symbol: 'BTC-USDT',
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    status: 'ACTIVE',
    quoteVolume24h: '68420512.32',
    tickSize: '0.01',
    lotSize: '0.0001',
    minQuantity: '0.0001',
  }

  it('renders market header, 3 tabs, reason field, and idempotency notice', () => {
    const html = renderToString(<MarketControlPanel market={activeMarket} />).replace(/<!-- -->/g, '')
    expect(html).toContain('BTC-USDT')
    expect(html).toContain('Bitcoin / Tether')
    expect(html).toContain('ACTIVE')
    expect(html).toContain('Market Control')
    expect(html).toContain('Market Info')
    expect(html).toContain('History')
    expect(html).toContain('Halt Market')
    expect(html).toContain('Resume Market')
    expect(html).toContain('0 / 250')
    expect(html).toContain('This action is idempotent and will be recorded in the audit log.')
  })

  it('renders Approve Reconciliation action when market status is RECONCILIATION', () => {
    const reconMarket: ManagedMarket = {
      ...activeMarket,
      id: 'mkt-eth-usdt',
      symbol: 'ETH-USDT',
      baseAsset: 'ETH',
      status: 'RECONCILIATION',
    }
    const html = renderToString(<MarketControlPanel market={reconMarket} />).replace(/<!-- -->/g, '')
    expect(html).toContain('RECONCILIATION')
    expect(html).toContain('Approve Reconciliation')
  })
})
