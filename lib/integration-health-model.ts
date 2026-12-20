export type IntegrationHealthRouteKey = 'events' | 'groups' | 'requests' | 'health' | 'omie' | 'laundry';
export type IntegrationHealthQueueKey = 'groups' | 'requests' | 'analysis' | 'omie' | 'laundry' | 'legacy_requests';

export type IntegrationDeliveryHealth = {
  checked_at: string;
  n8n: 'reachable' | 'unreachable' | 'not_configured' | 'unknown';
  whatsapp: 'connected' | 'disconnected' | 'unknown';
  session_status: string | null;
  message: string | null;
};
export type IntegrationHealthQueue = {
  key: IntegrationHealthQueueKey;
  label: string;
  source: 'd1' | 'supabase';
  state: 'confirmed' | 'unavailable';
  counts: Record<string, number | null>;
  oldest_pending_at: string | null;
  last_success_at: string | null;
  errors_24h: number | null;
};
export type IntegrationHealthRoute = {
  key: IntegrationHealthRouteKey;
  path: string;
  last_attempt_at: string | null;
  last_ok_at: string | null;
  last_failure_at: string | null;
  last_http_status: number | null;
};
export type IntegrationHealthFailure = {
  workflow_id: string;
  workflow_label: string;
  execution_id: string | null;
  event_type: 'workflow_failed' | 'trigger_failed';
  occurred_at: string;
  received_at: string;
};
export type IntegrationHealthReport = {
  checked_at: string;
  checks: {delivery: IntegrationDeliveryHealth};
  queues: IntegrationHealthQueue[];
  routes: IntegrationHealthRoute[];
  failures: {last24h: number | null; recent: IntegrationHealthFailure[]};
};

export const INTEGRATION_HEALTH_ROUTES: ReadonlyArray<{key: IntegrationHealthRouteKey; path: string}> = [
  {key: 'events', path: '/api/whatsapp/events'},
  {key: 'groups', path: '/api/whatsapp/group-automation'},
  {key: 'requests', path: '/api/request-messaging/automation'},
  {key: 'health', path: '/api/operations-health/events'},
  {key: 'omie', path: '/api/omie/worker'},
  {key: 'laundry', path: '/api/laundry/automation'},
];
