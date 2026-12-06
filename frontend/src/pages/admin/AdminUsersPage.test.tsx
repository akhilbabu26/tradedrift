import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import AdminUsersPage from './AdminUsersPage'
import UserDetailsPanel, { SUPPORTED_WALLET_ASSETS } from '../../components/admin/UserDetailsPanel'
import type { AdminUserSummary } from '../../api/admin'

describe('AdminUsersPage', () => {
  it('renders header, 4 KPI cards, search, and filters', () => {
    const html = renderToString(<AdminUsersPage />).replace(/<!-- -->/g, '')
    expect(html).toContain('Users &amp; Wallets')
    expect(html).toContain('Manage user accounts, access, and asset wallets')
    expect(html).toContain('Total Users')
    expect(html).toContain('Active Users')
    expect(html).toContain('Suspended Users')
    expect(html).toContain('Frozen Wallets')
    expect(html).toContain('Create User')
    expect(html).toContain('Search by ID, email, or username...')
  })
})

describe('UserDetailsPanel', () => {
  const sampleUser: AdminUserSummary = {
    user_id: 'u-8f23a1-0001',
    email: 'akhil@example.com',
    username: 'trader_akhil',
    role: 'user',
    status: 'VERIFIED',
    created_at: '2026-12-01T10:24:00Z',
    last_login_at: '2026-12-06T11:48:00Z',
  }

  it('supports strictly the 4 allowed wallet assets: USDT, BTC, ETH, SOL', () => {
    expect(SUPPORTED_WALLET_ASSETS).toEqual(['USDT', 'BTC', 'ETH', 'SOL'])
  })

  it('renders user details, 3 tabs, account actions, and 4 supported asset wallets', () => {
    const html = renderToString(<UserDetailsPanel user={sampleUser} />).replace(/<!-- -->/g, '')
    expect(html).toContain('trader_akhil')
    expect(html).toContain('akhil@example.com')
    expect(html).toContain('Overview')
    expect(html).toContain('Wallets')
    expect(html).toContain('Activity')
    expect(html).toContain('Suspend User')
    expect(html).toContain('Unsuspend User')
    expect(html).toContain('Wallets (4 Assets)')
    expect(html).toContain('USDT')
    expect(html).toContain('BTC')
    expect(html).toContain('ETH')
    expect(html).toContain('SOL')
  })
})
