import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import EmergencyActionDrawer from './EmergencyActionDrawer'
import { createIdempotencyKey } from '../../api/admin'

describe('EmergencyActionDrawer', () => {
  it('renders Halt Market confirmation form with required reason and checkbox', () => {
    const html = renderToString(
      <EmergencyActionDrawer
        isOpen={true}
        actionType="halt_market"
        onClose={() => {}}
        onSuccess={() => {}}
      />
    )

    expect(html).toContain('Halt Market')
    expect(html).toContain('Reason (Required for Audit Trail)')
    expect(html).toContain('Confirm Halt')
    expect(html).toContain('type="checkbox"')
  })

  it('renders Suspend User confirmation form', () => {
    const html = renderToString(
      <EmergencyActionDrawer
        isOpen={true}
        actionType="suspend_user"
        onClose={() => {}}
        onSuccess={() => {}}
      />
    )

    expect(html).toContain('Suspend User')
    expect(html).toContain('Target User ID (UUID)')
    expect(html).toContain('Confirm Suspend')
  })

  it('mints unique Idempotency-Key values with adm- prefix', () => {
    const k1 = createIdempotencyKey()
    const k2 = createIdempotencyKey()
    expect(k1).toMatch(/^adm-/)
    expect(k2).toMatch(/^adm-/)
    expect(k1).not.toBe(k2)
  })
})
