import client from './client'

export interface ServiceProbeStatus {
  name?: string
  status: string
  latency_ms?: number
  http_status?: number
  last_checked?: string
  error?: string
  details?: Record<string, unknown>
}

export interface OutboxBacklogStats {
  pending_count?: number
  processing_count?: number
  failed_count?: number
}

export interface SagaQueueStats {
  pending_count?: number
  running_count?: number
  failed_count?: number
}

export interface AdminHealthReport {
  status: string
  postgres: ServiceProbeStatus
  kafka: ServiceProbeStatus
  redis?: ServiceProbeStatus
  outbox?: OutboxBacklogStats
  saga?: SagaQueueStats
}

export interface SystemHealthResponse {
  overall_status: string
  timestamp: string
  services: Record<string, ServiceProbeStatus>
  admin?: AdminHealthReport
}

export interface TopologyNode {
  id: string
  name: string
  tier: string
  status: string
  latency_ms?: number
  dependencies: string[]
}

export interface TopologyEdge {
  source: string
  target: string
  protocol: string
  status: string
}

export interface PlatformTopology {
  generated_at: string
  total_nodes: number
  nodes: TopologyNode[]
  edges: TopologyEdge[]
  summary: Record<string, number>
}

export interface OperationsOverviewResponse {
  generated_at: string
  window: string
  total_operations: number
  completed_operations: number
  failed_operations: number
  pending_operations: number
  processing_operations: number
  oldest_processing_age_seconds: number
  success_rate_percent: number
  by_type: Record<string, number>
}

export interface AdministrativeRiskSignal {
  signal_type: string
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | string
  admin_id?: string
  description: string
  action_count: number
  detected_at: string
}

export interface RiskSignalsReport {
  evaluated_at: string
  window: string
  overall_risk: string
  signals: AdministrativeRiskSignal[]
}

export interface AdminIncident {
  id: string
  service_name: string
  severity: 'P1_CRITICAL' | 'P2_HIGH' | 'P3_MODERATE' | string
  status: 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | string
  title: string
  root_cause?: string
  triggered_at: string
  detected_at: string
  resolved_at?: string
  last_seen_at: string
  probe_failure_count: number
  mttd_seconds?: number
  mttr_seconds?: number
  created_at: string
  updated_at: string
}

export interface IncidentStatsResponse {
  total_incidents: number
  open_incidents: number
  resolved_incidents: number
  average_mttd_seconds?: number
  average_mttr_seconds: number
  // Legacy/optional aliases preserved for Command Center compatibility
  open_count?: number
  resolved_count?: number
  p1_count?: number
  p2_count?: number
  p3_count?: number
}

export interface CorrelatedAuditLog {
  id?: string
  admin_id?: string
  action?: string
  target_id?: string
  reason?: string
  status?: string
  created_at?: string
}

export interface CorrelatedIncidentResponse {
  incident: AdminIncident
  affected_dependencies: string[]
  correlated_audit_logs: CorrelatedAuditLog[]
  correlation_window_start: string
  correlation_window_end: string
}

export interface AdminOperationDTO {
  operation_id: string
  admin_id: string
  admin_email?: string
  operation_type: string
  target_id: string
  reason?: string
  status: string
  response?: Record<string, unknown> | string | null
  idempotency_key?: string
  created_at: string
}

export interface AdminOperationsListResponse {
  operations: AdminOperationDTO[]
  total: number
  limit: number
  offset: number
}

export interface AdminUserSummary {
  user_id: string
  email: string
  username: string
  role: string
  status: string
  last_login_at?: string
  email_verified_at?: string
  created_at: string
}

export interface AdminUsersListResponse {
  users: AdminUserSummary[]
  total: number
  limit: number
  offset: number
}

/** Generates a fresh Idempotency-Key for a new logical admin mutation */
export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `adm-${crypto.randomUUID()}`
  }
  return `adm-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export const adminApi = {
  getSystemHealth: () =>
    client.get<SystemHealthResponse>('/api/v1/admin/system/health'),

  getTopology: () =>
    client.get<PlatformTopology>('/api/v1/admin/topology'),

  getAnalyticsOverview: (hours = 168) =>
    client.get<OperationsOverviewResponse>('/api/v1/admin/analytics/overview', {
      params: { hours },
    }),

  getRiskSignals: (minutes = 1440) =>
    client.get<RiskSignalsReport>('/api/v1/admin/analytics/risk-signals', {
      params: { minutes },
    }),

  getIncidents: (params?: { status?: string; severity?: string; service?: string; since?: string; limit?: number; offset?: number }) =>
    client.get<{ incidents: AdminIncident[]; count: number }>('/api/v1/admin/incidents', { params }),

  getIncidentStats: (since?: string) =>
    client.get<IncidentStatsResponse>('/api/v1/admin/incidents/stats', {
      params: since ? { since } : undefined,
    }),

  getIncidentById: (incidentId: string) =>
    client.get<AdminIncident>(`/api/v1/admin/incidents/${encodeURIComponent(incidentId)}`),

  getCorrelatedIncident: (incidentId: string, windowMinutes?: number) =>
    client.get<CorrelatedIncidentResponse>(
      `/api/v1/admin/incidents/${encodeURIComponent(incidentId)}/correlated`,
      { params: windowMinutes ? { window_minutes: windowMinutes } : undefined }
    ),

  resolveIncident: (incidentId: string, rootCause: string) =>
    client.post<{ message: string; incident: AdminIncident }>(
      `/api/v1/admin/incidents/${encodeURIComponent(incidentId)}/resolve`,
      { root_cause: rootCause }
    ),

  getOperations: (params?: { operation_type?: string; status?: string; target_id?: string; limit?: number; offset?: number }) =>
    client.get<AdminOperationsListResponse>('/api/v1/admin/operations', { params }),

  getUsers: (params?: { search?: string; status?: string; role?: string; limit?: number; offset?: number }) =>
    client.get<AdminUsersListResponse>('/api/v1/admin/users', { params }),

  haltMarket: (marketId: string, reason: string, idempotencyKey: string) =>
    client.post<AdminOperationDTO>(
      `/api/v1/admin/markets/${encodeURIComponent(marketId)}/halt`,
      { reason },
      { headers: { 'Idempotency-Key': idempotencyKey } }
    ),

  resumeMarket: (marketId: string, reason: string, idempotencyKey: string) =>
    client.post<AdminOperationDTO>(
      `/api/v1/admin/markets/${encodeURIComponent(marketId)}/resume`,
      { reason },
      { headers: { 'Idempotency-Key': idempotencyKey } }
    ),

  approveReconciliation: (
    marketId: string,
    payload: { generation?: string; manifest_checksum?: string; approved_by?: string } = {}
  ) =>
    client.post<Record<string, unknown>>(
      `/api/v1/admin/markets/${encodeURIComponent(marketId)}/approve-reconciliation`,
      payload
    ),

  suspendUser: (userId: string, reason: string, idempotencyKey: string) =>
    client.post<AdminOperationDTO>(
      `/api/v1/admin/users/${encodeURIComponent(userId)}/suspend`,
      { reason },
      { headers: { 'Idempotency-Key': idempotencyKey } }
    ),

  unsuspendUser: (userId: string, reason: string, idempotencyKey: string) =>
    client.post<AdminOperationDTO>(
      `/api/v1/admin/users/${encodeURIComponent(userId)}/unsuspend`,
      { reason },
      { headers: { 'Idempotency-Key': idempotencyKey } }
    ),

  freezeWallet: (userId: string, asset: string, reason: string, idempotencyKey: string) =>
    client.post<AdminOperationDTO>(
      `/api/v1/admin/users/${encodeURIComponent(userId)}/wallets/${encodeURIComponent(asset)}/freeze`,
      { reason },
      { headers: { 'Idempotency-Key': idempotencyKey } }
    ),

  unfreezeWallet: (userId: string, asset: string, reason: string, idempotencyKey: string) =>
    client.post<AdminOperationDTO>(
      `/api/v1/admin/users/${encodeURIComponent(userId)}/wallets/${encodeURIComponent(asset)}/unfreeze`,
      { reason },
      { headers: { 'Idempotency-Key': idempotencyKey } }
    ),
}
