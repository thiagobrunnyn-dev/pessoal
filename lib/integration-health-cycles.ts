import {INTEGRATION_HEALTH_ROUTES,type IntegrationHealthRouteKey} from './integration-health-model';

/** Metadata only; never receives a Request, payload, token, exception or provider body. */
export async function recordIntegrationCycle(db:D1Database,ownerId:string,route:IntegrationHealthRouteKey,attemptedAt:Date,finishedAt:Date,status:number) {
  if (!ownerId || ownerId.length>160 || !INTEGRATION_HEALTH_ROUTES.some(r=>r.key===route) || !Number.isFinite(attemptedAt.getTime()) || !Number.isFinite(finishedAt.getTime()) || !Number.isInteger(status) || status<100 || status>599) return;
  const ok=status>=200&&status<300,attempt=attemptedAt.toISOString(),finished=finishedAt.toISOString();
  await db.prepare(`INSERT INTO integration_health_cycles
    (owner_id,route,last_attempt_at,last_ok_at,last_failure_at,last_http_status) VALUES(?,?,?,?,?,?)
    ON CONFLICT(owner_id,route) DO UPDATE SET
      last_attempt_at=MAX(integration_health_cycles.last_attempt_at,excluded.last_attempt_at),
      last_ok_at=CASE WHEN excluded.last_ok_at IS NOT NULL AND (integration_health_cycles.last_ok_at IS NULL OR excluded.last_ok_at>integration_health_cycles.last_ok_at) THEN excluded.last_ok_at ELSE integration_health_cycles.last_ok_at END,
      last_failure_at=CASE WHEN excluded.last_failure_at IS NOT NULL AND (integration_health_cycles.last_failure_at IS NULL OR excluded.last_failure_at>integration_health_cycles.last_failure_at) THEN excluded.last_failure_at ELSE integration_health_cycles.last_failure_at END,
      last_http_status=CASE WHEN excluded.last_attempt_at>=integration_health_cycles.last_attempt_at THEN excluded.last_http_status ELSE integration_health_cycles.last_http_status END`)
    .bind(ownerId,route,attempt,ok?finished:null,ok?null:finished,status).run();
}

/** A missing/unavailable telemetry table must never change the API result. */
export async function recordIntegrationCycleBestEffort(write:()=>Promise<unknown>,waitUntil?:(pending:Promise<unknown>)=>void) {
  let timer:ReturnType<typeof setTimeout>|undefined;
  const pending=Promise.resolve().then(write).catch(()=>undefined);
  // Keep the write attached to the Worker lifetime even if the response wait expires.
  try {waitUntil?.(pending);} catch {}
  try {
    await Promise.race([
      pending,
      new Promise<void>(resolve=>{timer=setTimeout(resolve,750);}),
    ]);
  } catch {} finally {if(timer!==undefined)clearTimeout(timer);}
}
