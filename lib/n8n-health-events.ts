import {createHash} from 'node:crypto';
import {RequestError} from './http-security';
import {objectBody, onlyFields} from './n8n-service';

export const HEALTH_WORKFLOWS = [
  'example-workflow-01', 'example-workflow-02', 'example-workflow-03', 'example-workflow-04',
  'example-workflow-05', 'example-workflow-06', 'example-workflow-07', 'example-workflow-08',
];

export function createN8nHealthEvents(d: {db: () => D1Database; ownerId: string; now?: () => Date}) {
  return async (value: unknown) => {
    const body = objectBody(value);
    onlyFields(body, ['workflow_id', 'execution_id', 'event_type', 'occurred_at']);
    const {workflow_id, execution_id, event_type, occurred_at} = body;
    const now = d.now?.() ?? new Date();
    if (typeof workflow_id !== 'string' || !HEALTH_WORKFLOWS.includes(workflow_id) ||
        execution_id !== null && (typeof execution_id !== 'string' || !/^\d{1,30}$/.test(execution_id)) ||
        typeof event_type !== 'string' || !['workflow_failed', 'trigger_failed'].includes(event_type) || typeof occurred_at !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T/.test(occurred_at) || !Number.isFinite(Date.parse(occurred_at)) ||
        Date.parse(occurred_at) > now.getTime() + 300_000 || Date.parse(occurred_at) < now.getTime() - 90 * 86400_000) {
      throw new RequestError('Metadados de falha inválidos.');
    }
    const at = new Date(occurred_at).toISOString();
    // Error-trigger retries have a stable execution identity; null ids use their event timestamp.
    const id = createHash('sha256').update(JSON.stringify([d.ownerId, workflow_id, execution_id ?? at, event_type])).digest('hex');
    const row = await d.db().prepare(`INSERT INTO n8n_health_events
      (id,owner_id,workflow_id,execution_id,event_type,occurred_at,received_at)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id`)
      .bind(id, d.ownerId, workflow_id, execution_id, event_type, at, now.toISOString()).first();
    await d.db().prepare(`DELETE FROM n8n_health_events WHERE id IN
      (SELECT id FROM n8n_health_events WHERE owner_id=? AND received_at<? LIMIT 100)`)
      .bind(d.ownerId, new Date(now.getTime() - 90 * 86400_000).toISOString()).run();
    return {stored: !!row, duplicate: !row};
  };
}
