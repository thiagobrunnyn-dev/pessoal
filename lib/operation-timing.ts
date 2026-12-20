import {AsyncLocalStorage} from 'node:async_hooks';

type Route = 'occupancy' | 'integrations/v1/occupancy' | 'laundry/automation';
type Stage = 'authenticate' | 'authorize' | 'operator' | 'scope' | 'body' | 'lookup' | 'read'
  | 'rooms' | 'properties' | 'stays' | 'people' | 'names' | 'photos' | 'commit' | 'serialize'
  | 'readiness' | 'claim' | 'render_pdf' | 'bridge' | 'settle' | 'receipt' | 'health_wait';
type Outcome = 'ready' | 'empty' | 'provider_recorded' | 'receipt_recorded' | 'uncertain' | 'failed';
type Trace = {
  request_id:string; route:Route; method:string; stages:Partial<Record<Stage,{ms:number;calls:number;errors:number}>>;
  outcome?:Outcome;
};
const current = new AsyncLocalStorage<Trace>();
const elapsed = (start:number) => Math.round(Math.max(0,performance.now()-start)*1000)/1000;

// Names are a closed set, never SQL, URLs, headers, event IDs, or text from a caller.
// Times are cumulative per stage; parallel queries overlap. Never sum them as wall time.
function count(trace:Trace, stage:Stage, start:number, failed:boolean) {
  const row = trace.stages[stage] ??= {ms:0,calls:0,errors:0};
  row.ms = Math.round((row.ms+elapsed(start))*1000)/1000;
  row.calls++;
  if(failed) row.errors++;
}
export function timedSync<T>(stage:Stage, fn:()=>T):T {
  const trace=current.getStore();
  if(!trace) return fn();
  const start=performance.now();
  let failed=true;
  try {const value=fn();failed=false;return value;}
  finally {count(trace,stage,start,failed);}
}
export async function timed<T>(stage:Stage, fn:()=>Promise<T>):Promise<T> {
  const trace=current.getStore();
  if(!trace) return fn();
  const start=performance.now();
  let failed=true;
  try {const value=await fn();failed=false;return value;}
  finally {count(trace,stage,start,failed);}
}
export function noteOutcome(outcome:Outcome) {
  const trace=current.getStore();
  if(trace) trace.outcome=outcome;
}

/** One server-generated correlation ID per HTTP attempt. It never replaces the
 * separate idempotency key in a mutation. A provider receipt is not a read receipt. */
export function traceRoute(route:Route, request:Request, run:()=>Promise<Response>):Promise<Response> {
  // Integration forwarding calls the same occupancy handler in this request.
  if(current.getStore()) return run();
  const start=performance.now();
  const method=['GET','POST','DELETE','PUT','PATCH'].includes(request.method)?request.method:'OTHER';
  const trace:Trace={request_id:crypto.randomUUID(),route,method,stages:{}};
  return current.run(trace,async()=>{
    let response:Response|undefined;
    try {
      response=await run();
      try {response.headers.set('X-Request-Id',trace.request_id);} catch { /* immutable upstream */ }
      return response;
    } finally {
      // Best effort only. The reporter cannot fail a transaction or force another send.
      try {
        console.info(JSON.stringify({event:'operation_timing',...trace,http_status:response?.status??null,
          duration_ms:elapsed(start),destination_verified:false}));
      } catch { /* ignore telemetry failures */ }
    }
  });
}
