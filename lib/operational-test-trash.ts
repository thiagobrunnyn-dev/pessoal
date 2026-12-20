import {canAdminister, operatorGuard, recheckOperator, type Operator} from './app-access';
import {all, db} from './maintenance';
import {RequestError} from './http-security';
import {isRegionalRequest} from './regional-access';

type Source = 'maintenance' | 'request_intake';
const sources: Source[] = ['maintenance','request_intake'];

// Free text in the description (for example, "teste de pressão") never qualifies.
// The maintenance flag belongs to the record, not its parent equipment.
const v = "CASE WHEN json_valid(x.values_json) THEN x.values_json ELSE '{}' END";
const location = "trim(json_extract("+v+",'$.location'))";
const submitter = "lower(trim(json_extract("+v+",'$.name')))";
// Only a matching last event from an operator who closed a verified pilot qualifies.
// A person's name or the word "teste" in an ordinary description is insufficient.
// Long, accented literals must not be used as LIKE patterns on the hosted database.
const closedPilot = `x.status='closed' AND EXISTS(
  SELECT 1 FROM request_intake_events ev
  WHERE ev.id=x.last_event_id AND ev.owner_id=x.owner_id AND ev.intake_id=x.id
    AND ev.action='close' AND ev.after_status='closed' AND ev.revision=x.revision
    AND ev.actor_user_id IS NOT NULL AND (
      ((instr(lower(trim(ev.note)),'pedido de teste da atendente ninna v2')=1
        OR instr(lower(trim(ev.note)),'pedido de teste da atendente nina v2')=1)
        AND instr(lower(trim(ev.note)),'teste autorizado.')>0)
      OR instr(lower(trim(ev.note)),'teste end-to-end do ramo de localização da ninna v2')=1
      OR instr(lower(trim(ev.note)),'teste automatizado do atendimento whatsapp (ninna v2)')=1
    ))`;
const eligible = {
  request_intake: {
    table: 'request_intakes',
    label: 'x.protocol',
    detail: `CASE WHEN (${closedPilot}) THEN 'Teste da Ninna confirmado no encerramento' ELSE ${location} END`,
    marker: `(${closedPilot}) OR (${submitter} IN ('teste mobiliza','teste mobíliza','simulação mobiliza','simulação mobíliza')
      AND (instr(lower(${location}),'fictício')>0 OR instr(lower(${location}),'ficticio')>0)
      AND (instr(lower(${location}),'teste')>0 OR instr(lower(${location}),'simulação')>0))`,
    safe: `x.linked_order_id IS NULL AND x.status NOT IN ('approved','linked_order')
      AND NOT EXISTS(SELECT 1 FROM request_notices n WHERE n.owner_id=x.owner_id
        AND n.source='intake' AND n.source_id=x.id AND n.status IN ('queued','sending'))`,
  },
  maintenance: {
    table: 'maintenance',
    label: "'Manutenção de teste · ' || substr(x.service_date,9,2) || '/' || substr(x.service_date,6,2) || '/' || substr(x.service_date,1,4)",
    detail: "coalesce((SELECT e.name FROM equipment e WHERE e.id=x.equipment_id AND e.owner_id=x.owner_id),'Central') || ' · ' || x.photo_count || ' foto(s)'",
    marker: 'x.is_test=1',
    safe: `NOT EXISTS(SELECT 1 FROM maintenance_schedule s WHERE s.owner_id=x.owner_id AND s.cycle_id=x.id)
      AND NOT EXISTS(SELECT 1 FROM service_reviews r WHERE r.owner_id=x.owner_id AND r.item_type='maintenance' AND r.item_id=x.id)
      AND NOT EXISTS(SELECT 1 FROM execution_acceptances a WHERE a.owner_id=x.owner_id AND a.entity_type='maintenance' AND a.entity_id=x.id)`,
  },
} as const;

async function authorize(op:Operator){
  if(!canAdminister(op) || op.integrationId || isRegionalRequest()) throw new RequestError('Acesso restrito à administração geral.',403);
  await recheckOperator(op);
}

function trashFailure(type:Source,error:unknown){
  const message=error instanceof Error ? error.message : '';
  const code=/no such column/i.test(message)?'coluna':/no such table/i.test(message)?'tabela':
    /not authorized/i.test(message)?'acesso':/pattern too complex/i.test(message)?'padrão':
    /syntax error/i.test(message)?'sintaxe':/no such function/i.test(message)?'função':'consulta';
  const subject=type==='maintenance'?'manutenções':'solicitações';
  console.error('operational-test-trash',subject,code);
  return new RequestError('Falha ao conferir '+subject+' de teste ('+code+').',503);
}

export async function listOperationalTests(op:Operator){
  await authorize(op);
  const groups = await Promise.all(sources.map(async type=>{
    const src=eligible[type];
    const rows=await all(`SELECT x.id,x.revision,${src.label} AS label,${src.detail} AS detail,
      t.deleted_at AS deletedAt, CASE WHEN (${src.safe}) THEN 1 ELSE 0 END AS canDelete
      FROM ${src.table} x LEFT JOIN archived_operational_tests t
        ON t.owner_id=x.owner_id AND t.item_id=x.id AND t.item_type=?
      WHERE x.owner_id=? AND ((${src.marker}) OR t.item_id IS NOT NULL) ORDER BY x.id`,type,op.ownerId).catch(error=>{ throw trashFailure(type,error); });
    return rows.map(row=>({...row,type,canDelete:row.canDelete===1}));
  }));
  await authorize(op);
  return {items:groups.flat()};
}

export async function updateOperationalTest(op:Operator,input:unknown){
  await authorize(op);
  const body=input as Record<string,unknown>;
  if(!body || typeof body!=='object' || Array.isArray(body) || body.confirmed!==true ||
     (body.type!=='maintenance' && body.type!=='request_intake') ||
     (body.action!=='restore' && body.action!=='delete') ||
     typeof body.id!=='string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.id) ||
     typeof body.revision!=='number' || !Number.isSafeInteger(body.revision) || body.revision<0 ||
     (body.action==='delete' ? body.expectedDeletedAt!==null : typeof body.expectedDeletedAt!=='string' || body.expectedDeletedAt.length!==24)){
    throw new RequestError('Confira o registro e confirme a ação.');
  }

  const {type,id,revision}=body;
  const guard=operatorGuard(op), src=eligible[type];
  // One conditional write. Permissions, exact owner, revision, classification and
  // current relationships are checked again by SQLite at the instant of the change.
  const result=body.action==='delete'
    ? await db().prepare(`INSERT INTO archived_operational_tests(owner_id,item_type,item_id,revision,deleted_at,deleted_by)
        SELECT x.owner_id,?,x.id,x.revision,?,? FROM ${src.table} x
        WHERE x.owner_id=? AND x.id=? AND x.revision=? AND (${src.marker}) AND (${src.safe})
          AND (${guard.sql}) ON CONFLICT(owner_id,item_type,item_id) DO NOTHING`)
        .bind(type,new Date().toISOString(),op.actor.userId,op.ownerId,id,revision,...guard.args).run()
    : await db().prepare(`DELETE FROM archived_operational_tests
        WHERE owner_id=? AND item_type=? AND item_id=? AND revision=? AND deleted_at=?
          AND EXISTS(SELECT 1 FROM ${src.table} x WHERE x.id=? AND x.owner_id=? AND x.revision=?)
          AND (${guard.sql})`)
        .bind(op.ownerId,type,id,revision,body.expectedDeletedAt,id,op.ownerId,revision,...guard.args).run();
  if(result.meta.changes!==1)throw new RequestError('O registro mudou ou tem vínculo ativo. Atualize a lista antes de continuar.',409);
  return {ok:true};
}
