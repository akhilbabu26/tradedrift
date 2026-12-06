import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import axios from 'axios'
import { wsService } from './ws'

// In-memory localStorage polyfill
const storageMap = new Map<string, string>()
const mockLocalStorage = {
  getItem: (key: string) => storageMap.get(key) ?? null,
  setItem: (key: string, value: string) => storageMap.set(key, String(value)),
  removeItem: (key: string) => storageMap.delete(key),
  clear: () => storageMap.clear(),
}
Object.defineProperty(globalThis, 'localStorage', {
  value: mockLocalStorage,
  writable: true,
  configurable: true,
})

// Mock WebSocket implementation for deterministic lifecycle testing
class MockWebSocket {
  public static instances: MockWebSocket[] = []
  public static OPEN = 1
  public static CLOSING = 2
  public static CLOSED = 3
  public static CONNECTING = 0

  public readyState: number = MockWebSocket.CONNECTING
  public url: string
  public sentMessages: string[] = []

  public onopen: (() => void) | null = null
  public onmessage: ((event: { data: string }) => void) | null = null
  public onclose: (() => void) | null = null
  public onerror: (() => void) | null = null

  constructor(url: string) {
    this.url = url
    MockWebSocket.instances.push(this)
  }

  public send(data: string) {
    this.sentMessages.push(data)
  }

  public close() {
    this.readyState = MockWebSocket.CLOSED
    if (this.onclose) this.onclose()
  }

  // Test helpers to trigger lifecycle events
  public triggerOpen() {
    this.readyState = MockWebSocket.OPEN
    if (this.onopen) this.onopen()
  }

  public triggerError() {
    if (this.onerror) this.onerror()
  }

  public triggerClose() {
    this.readyState = MockWebSocket.CLOSED
    if (this.onclose) this.onclose()
  }

  public triggerMessage(data: unknown) {
    if (this.onmessage) {
      this.onmessage({ data: JSON.stringify(data) })
    }
  }
}

// Helper to create a test JWT with exp timestamp (in seconds)
function createTestJwt(expOffsetSeconds: number): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const payload = btoa(
    JSON.stringify({
      sub: 'user-123',
      userId: '00000000-0000-0000-0000-000000000001',
      exp: Math.floor(Date.now() / 1000) + expOffsetSeconds,
    })
  )
  return `${header}.${payload}.signature`
}

describe('WebSocketService Hardening Audit (Audit Area A)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    mockLocalStorage.clear()
    MockWebSocket.instances = []
    // @ts-expect-error - Assigning mock constructor
    globalThis.WebSocket = MockWebSocket
    wsService.disconnect()
  })

  afterEach(() => {
    wsService.disconnect()
    vi.useRealTimers()
  })

  it('connects to WS_BASE_URL without token when unauthenticated', () => {
    wsService.connect()
    expect(MockWebSocket.instances.length).toBe(1)
    const socket = MockWebSocket.instances[0]
    expect(socket.url).not.toContain('?token=')
  })

  it('includes valid token in query param during connection', () => {
    const validToken = createTestJwt(3600) // 1 hour validity
    mockLocalStorage.setItem('access_token', validToken)

    wsService.connect()
    expect(MockWebSocket.instances.length).toBe(1)
    const socket = MockWebSocket.instances[0]
    expect(socket.url).toContain(`?token=${encodeURIComponent(validToken)}`)
  })

  it('detects unexpected closure and reconnects automatically with backoff', () => {
    wsService.connect()
    expect(MockWebSocket.instances.length).toBe(1)
    const firstSocket = MockWebSocket.instances[0]
    firstSocket.triggerOpen()
    expect(wsService.getStatus()).toBe('connected')

    // Simulate unexpected network drop / server restart
    firstSocket.triggerClose()
    expect(wsService.getStatus()).toBe('offline')

    // Verify backoff timer scheduled a reconnect
    // Advance timers by backoff delay (1000*2 + jitter = ~2000-3000ms)
    vi.advanceTimersByTime(3500)

    // Second socket instance should have been opened
    expect(MockWebSocket.instances.length).toBe(2)
  })

  it('does NOT reconnect when disconnected intentionally (e.g. logout or unmount)', () => {
    wsService.connect()
    const socket = MockWebSocket.instances[0]
    socket.triggerOpen()

    // Intentional disconnect
    wsService.disconnect()
    expect(wsService.getStatus()).toBe('offline')

    // Advance time by 60 seconds
    vi.advanceTimersByTime(60000)

    // No new connection should be created
    expect(MockWebSocket.instances.length).toBe(1)
  })

  it('prevents duplicate simultaneous reconnect loops', () => {
    wsService.connect()
    const socket = MockWebSocket.instances[0]
    socket.triggerOpen()

    // Trigger error + close rapidly
    socket.triggerError()
    socket.triggerClose()

    // Even if error and close fire back-to-back, only one reconnect should be scheduled
    vi.advanceTimersByTime(3500)
    expect(MockWebSocket.instances.length).toBe(2)
  })

  it('restores public and private subscriptions after successful reconnect', () => {
    const mockHandler = vi.fn()
    wsService.subscribe('market:ticker:BTC-USDT', mockHandler)
    wsService.subscribe('market:orderbook:ETH-USDT', mockHandler)

    const firstSocket = MockWebSocket.instances[0]
    firstSocket.triggerOpen()

    // Verify initial subscription frames
    expect(firstSocket.sentMessages).toContain(
      JSON.stringify({ event: 'subscribe', streams: ['market:ticker:BTC-USDT'] })
    )
    expect(firstSocket.sentMessages).toContain(
      JSON.stringify({ event: 'subscribe', streams: ['market:orderbook:ETH-USDT'] })
    )

    // Simulate socket disconnect and reconnect
    firstSocket.triggerClose()
    vi.advanceTimersByTime(3500)

    const secondSocket = MockWebSocket.instances[1]
    secondSocket.triggerOpen()

    // Verify subscriptions were re-sent on the new socket
    expect(secondSocket.sentMessages).toContain(
      JSON.stringify({ event: 'subscribe', streams: ['market:ticker:BTC-USDT'] })
    )
    expect(secondSocket.sentMessages).toContain(
      JSON.stringify({ event: 'subscribe', streams: ['market:orderbook:ETH-USDT'] })
    )
  })

  it('refreshes expired JWT before connecting and authenticates new socket', async () => {
    const expiredToken = createTestJwt(-100) // Expired 100s ago
    const newAccessToken = createTestJwt(3600)
    mockLocalStorage.setItem('access_token', expiredToken)
    mockLocalStorage.setItem('refresh_token', 'valid-refresh-token')

    const axiosPostSpy = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: { accessToken: newAccessToken, refreshToken: 'new-refresh-token' },
    })

    wsService.connect()

    // Allow axios promise to resolve
    await vi.runAllTimersAsync()

    expect(axiosPostSpy).toHaveBeenCalledTimes(1)
    expect(mockLocalStorage.getItem('access_token')).toBe(newAccessToken)
    expect(mockLocalStorage.getItem('refresh_token')).toBe('new-refresh-token')

    const socket = MockWebSocket.instances[0]
    expect(socket.url).toContain(`?token=${encodeURIComponent(newAccessToken)}`)
  })

  it('clears credentials and avoids infinite recursion when token refresh fails', async () => {
    const expiredToken = createTestJwt(-100)
    mockLocalStorage.setItem('access_token', expiredToken)
    mockLocalStorage.setItem('refresh_token', 'revoked-refresh-token')

    const clearPrivateSpy = vi.spyOn(wsService, 'clearPrivateSubscriptions')
    const axiosPostSpy = vi.spyOn(axios, 'post').mockRejectedValueOnce(new Error('Invalid refresh token'))

    wsService.connect()

    await vi.runAllTimersAsync()

    // Refresh should be attempted once and fail
    expect(axiosPostSpy).toHaveBeenCalledTimes(1)

    // Expired tokens must be purged from storage to break recursion loop
    expect(mockLocalStorage.getItem('access_token')).toBeNull()
    expect(mockLocalStorage.getItem('refresh_token')).toBeNull()
    expect(clearPrivateSpy).toHaveBeenCalledTimes(1)

    // Connection should proceed in unauthenticated public mode without looping
    expect(MockWebSocket.instances.length).toBe(1)
    const socket = MockWebSocket.instances[0]
    expect(socket.url).not.toContain('?token=')
  })

  it('cleans up stale sockets and removes listeners when reconnect() is invoked', () => {
    wsService.connect()
    const oldSocket = MockWebSocket.instances[0]
    oldSocket.triggerOpen()

    wsService.reconnect()

    // Old socket listeners must be stripped to prevent event leakage
    expect(oldSocket.onmessage).toBeNull()
    expect(oldSocket.onerror).toBeNull()
    expect(oldSocket.onclose).toBeNull()
    expect(oldSocket.readyState).toBe(MockWebSocket.CLOSED)

    // New socket must be established
    expect(MockWebSocket.instances.length).toBe(2)
  })

  it('accurately reports status through onStatus subscriber', () => {
    const statusHistory: string[] = []
    const unsubscribe = wsService.onStatus((_connected, status) => {
      statusHistory.push(status)
    })

    wsService.connect()
    const socket = MockWebSocket.instances[0]
    socket.triggerOpen()
    socket.triggerClose()

    expect(statusHistory).toContain('connecting')
    expect(statusHistory).toContain('connected')
    expect(statusHistory).toContain('offline')

    unsubscribe()
  })
})
