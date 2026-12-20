import {activeNotice} from './operational-visibility';
import type {Operator} from './app-access';
import {RequestError} from './http-security';
import {n8nHeaders} from './n8n-service';
import {HEALTH_WORKFLOWS} from './n8n-health-events';
import {WHATSAPP_RETENTION_DAYS} from './whatsapp';
import {INTEGRATION_HEALTH_ROUTES,type IntegrationDeliveryHealth,type IntegrationHealthFailure,type IntegrationHealthQueue,type IntegrationHealthQueueKey,type IntegrationHealthReport,type IntegrationHealthRoute} from './integration-health-model';

type Dependencies={
  db:()=>D1Database;ownerId:string;legacyOwnerId:()=>string|undefined;now?:()=>Date;
  getAdministrator:()=>Promise<Operator|null>;recheckOperator:(op:Operator)=>Promise<void>;isRegionalRequest:()=>boolean;
  inspectDelivery:()=>Promise<IntegrationDeliveryHealth>;
  rpc:(name:string,parameters:Record<string,unknown>)=>Promise<unknown>;
};
const DEFINITIONS:Record<IntegrationHealthQueueKey,{label:string;source:'d1'|'supabase';states:readonly string[]}>= {
  groups:{label:'Envios para grupos',source:'d1',states:['queued','sending','sent','failed','cancelled','total']},
  requests:{label:'Avisos de solicitações',source:'d1',states:['queued','sending','sent','failed','cancelled','total']},
  analysis:{label:'Análise de mensagens',source:'d1',states:['pending','analyzed','total']},
  omie:{label:'Tarefas Omie',source:'supabase',states:['queued','sending','done','failed','uncertain','cancelled','review_required','total']},
  laundry:{label:'Lavanderia histórica',source:'supabase',states:['queued','sending','sent','failed','uncertain','total']},
  legacy_requests:{label:'Avisos históricos',source:'supabase',states:['queued','sending','sent','failed','uncertain','total']},
};
// Verified workflow names, reduced to public operational labels. Never use provider response text.
const WORKFLOW_LABELS:Readonly<Record<string,string>>={
  'example-workflow-01':'Solicitações · Fila automática',
  'example-workflow-02':'Omie · Compras e catálogos',
  'example-workflow-03':'Solicitações · Atendimento WhatsApp',
  'example-workflow-04':'WhatsApp · Captura para o CRM',
  'example-workflow-05':'WhatsApp · Central manual',
  'example-workflow-06':'Solicitações · Convites e PDFs',
  'example-workflow-07':'ROL digital · Fila automática',
  'example-workflow-08':'ROL digital · WhatsApp',
};
const number=(v:unknown):number|null=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
const date=(v:unknown):string|null=>typeof v==='string'&&v.length<=50&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
const object=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
function unavailable(key:IntegrationHealthQueueKey):IntegrationHealthQueue {
  const d=DEFINITIONS[key];return {key,label:d.label,source:d.source,state:'unavailable',counts:Object.fromEntries(d.states.map(s=>[s,null])),oldest_pending_at:null,last_success_at:null,errors_24h:null};
}
function queue(key:IntegrationHealthQueueKey,raw:unknown):IntegrationHealthQueue {
  const r=object(raw),counts=object(r?.counts);if(!r||!counts)return unavailable(key);
  const normalized=Object.fromEntries(DEFINITIONS[key].states.map(s=>[s,number(counts[s])]));
  if(Object.values(normalized).some(n=>n===null))return unavailable(key);
  return {key,label:DEFINITIONS[key].label,source:DEFINITIONS[key].source,state:'confirmed',counts:normalized,oldest_pending_at:date(r.oldest_pending_at),last_success_at:date(r.last_success_at),errors_24h:r.errors_24h===null||r.errors_24h===undefined?null:number(r.errors_24h)};
}
function delivery(value:unknown,now:Date):IntegrationDeliveryHealth {
  const v=object(value),n8n=v&&['reachable','unreachable','not_configured','unknown'].includes(String(v.n8n))?v.n8n as IntegrationDeliveryHealth['n8n']:'unknown';
  const status=v&&['WORKING','FAILED','STOPPED','STARTING','SCAN_QR_CODE','UNKNOWN'].includes(String(v.session_status))?v.session_status as string:null;
  const whatsapp=n8n==='reachable'&&v?.whatsapp==='connected'&&status==='WORKING'?'connected':n8n==='reachable'&&v?.whatsapp==='disconnected'&&status!==null&&['FAILED','STOPPED','STARTING','SCAN_QR_CODE'].includes(status)?'disconnected':'unknown';
  const message=whatsapp==='connected'?null:n8n==='not_configured'?'Consulta de entrega não configurada.':n8n==='unreachable'?'Não foi possível alcançar a ponte de entrega.':whatsapp==='disconnected'?'A sessão WhatsApp não está pronta para entregas.':'A conexão WhatsApp não foi confirmada nesta consulta.';
  return {checked_at:date(v?.checked_at)||now.toISOString(),n8n,whatsapp,session_status:status,message};
}

/** All local queries are SELECTs over metadata, scoped to the server's fixed owner. */
export function createIntegrationHealth(d:Dependencies) {
  const first=async(sql:string,...args:unknown[])=>d.db().prepare(sql).bind(...args).first<Record<string,unknown>>();
  async function localQueue(key:'groups'|'requests'):Promise<IntegrationHealthQueue>{
    const table=key==='groups'?'whatsapp_outbox':'request_notices';
    try {
      const r=await first(`SELECT count(*) total,
        COALESCE(SUM(status='queued'),0) queued,COALESCE(SUM(status='sending'),0) sending,
        COALESCE(SUM(status='sent'),0) sent,COALESCE(SUM(status='failed'),0) failed,COALESCE(SUM(status='cancelled'),0) cancelled,
        MIN(CASE WHEN status IN ('queued','sending') THEN created_at END) oldest_pending_at,
        MAX(CASE WHEN status='sent' THEN sent_at END) last_success_at FROM ${table} WHERE owner_id=?${key==='requests'?' AND '+activeNotice('request_notices'):''}`,d.ownerId);
      if(!r)return unavailable(key);
      // These tables have no failed_at. Do not pretend created_at is the failure time.
      return queue(key,{counts:r,oldest_pending_at:r.oldest_pending_at,last_success_at:r.last_success_at,errors_24h:null});
    } catch{return unavailable(key);}
  }
  async function analysis(now:Date):Promise<IntegrationHealthQueue>{
    try {
      const r=await first(`SELECT count(*) total,COALESCE(SUM(m.analyzed_at IS NULL),0) pending,COALESCE(SUM(m.analyzed_at IS NOT NULL),0) analyzed,
        MIN(CASE WHEN m.analyzed_at IS NULL THEN m.sent_at END) oldest_pending_at,MAX(m.analyzed_at) last_success_at
        FROM whatsapp_messages m JOIN whatsapp_chats c ON c.id=m.chat_id AND c.owner_id=m.owner_id
        WHERE m.owner_id=? AND m.direction='in' AND m.body IS NOT NULL AND length(trim(m.body))>0
          AND c.monitored=1 AND (c.monitored_changed_at IS NULL OR m.sent_at>=c.monitored_changed_at)
          AND m.sent_at>=?`,d.ownerId,new Date(now.getTime()-WHATSAPP_RETENTION_DAYS*86400000).toISOString());
      return r?queue('analysis',{counts:r,oldest_pending_at:r.oldest_pending_at,last_success_at:r.last_success_at,errors_24h:null}):unavailable('analysis');
    } catch{return unavailable('analysis');}
  }
  async function legacy():Promise<IntegrationHealthQueue[]>{
    const keys=['omie','laundry','legacy_requests'] as const;
    try {
      const owner=d.legacyOwnerId();if(!owner||owner.length>200)return keys.map(unavailable);
      const result=object(await d.rpc('mobiliza_integration_health',{p_owner_id:owner}));
      if(result?.owner_found!==true||!Array.isArray(result.queues)||result.queues.length>3)return keys.map(unavailable);
      const rows:unknown[]=result.queues;
      return keys.map(key=>{const matches=rows.filter(row=>object(row)?.key===key);return matches.length===1?queue(key,matches[0]):unavailable(key);});
    }catch{return keys.map(unavailable);}
  }
  async function routes():Promise<IntegrationHealthRoute[]>{
    let rows:Record<string,unknown>[]=[];
    try{rows=(await d.db().prepare('SELECT route,last_attempt_at,last_ok_at,last_failure_at,last_http_status FROM integration_health_cycles WHERE owner_id=?').bind(d.ownerId).all<Record<string,unknown>>()).results;}catch{}
    return INTEGRATION_HEALTH_ROUTES.map(r=>{const v=rows.find(x=>x.route===r.key),status=number(v?.last_http_status);return {...r,last_attempt_at:date(v?.last_attempt_at),last_ok_at:date(v?.last_ok_at),last_failure_at:date(v?.last_failure_at),last_http_status:status!==null&&status>=100&&status<=599?status:null};});
  }
  async function failures(now:Date):Promise<IntegrationHealthReport['failures']>{
    try {
      const count=await first('SELECT count(*) total FROM n8n_health_events WHERE owner_id=? AND occurred_at>=?',d.ownerId,new Date(now.getTime()-86400000).toISOString());
      const rows=(await d.db().prepare('SELECT workflow_id,execution_id,event_type,occurred_at,received_at FROM n8n_health_events WHERE owner_id=? ORDER BY received_at DESC LIMIT 12').bind(d.ownerId).all<Record<string,unknown>>()).results;
      const recent:IntegrationHealthFailure[]=[];
      for(const r of rows){const occurred=date(r.occurred_at),received=date(r.received_at);if(typeof r.workflow_id!=='string'||!HEALTH_WORKFLOWS.includes(r.workflow_id)||!['workflow_failed','trigger_failed'].includes(String(r.event_type))||!(r.execution_id===null||typeof r.execution_id==='string'&&/^\d{1,30}$/.test(r.execution_id))||!occurred||!received)continue;
        recent.push({workflow_id:r.workflow_id,workflow_label:WORKFLOW_LABELS[r.workflow_id]??'Fluxo de integração',execution_id:r.execution_id as string|null,event_type:r.event_type as IntegrationHealthFailure['event_type'],occurred_at:occurred,received_at:received});}
      return {last24h:number(count?.total),recent};
    }catch{return {last24h:null,recent:[]};}
  }
  function restricted(op:Operator){if(!d.ownerId||op.ownerId!==d.ownerId||op.integrationId||!['owner','admin'].includes(op.role)||d.isRegionalRequest())throw new RequestError('Consulta restrita à administração com acesso geral.',403);}
  async function GET(request:Request):Promise<Response>{
    try {
      const op=await d.getAdministrator();if(!op)throw new RequestError('Acesso administrativo necessário.',401);
      restricted(op);await d.recheckOperator(op);
      if(request.method!=='GET')return Response.json({error:'Esta consulta aceita somente GET.'},{status:405,headers:n8nHeaders});
      if(new URL(request.url).search)throw new RequestError('Esta consulta não aceita parâmetros na URL.');
      const now=d.now?.()??new Date();
      const [groups,requests,pending,historical,lastRoutes,lastFailures,probe]=await Promise.all([
        localQueue('groups'),localQueue('requests'),analysis(now),legacy(),routes(),failures(now),
        Promise.resolve().then(()=>d.inspectDelivery()).then(v=>delivery(v,now)).catch(()=>delivery(null,now)),
      ]);
      await d.recheckOperator(op);restricted(op);
      const report:IntegrationHealthReport={checked_at:(d.now?.()??new Date()).toISOString(),checks:{delivery:probe},queues:[groups,requests,pending,...historical],routes:lastRoutes,failures:lastFailures};
      return Response.json(report,{headers:n8nHeaders});
    }catch(error){return Response.json({error:error instanceof RequestError?error.message:'Não foi possível consultar a saúde das integrações.'},{status:error instanceof RequestError?error.status:503,headers:n8nHeaders});}
  }
  return {GET};
}
