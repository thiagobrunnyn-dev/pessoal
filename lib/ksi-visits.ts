import {all,first,db} from './maintenance';
import {operatorGuard,type Operator} from './app-access';
import {serviceReadGuard} from './service-providers';
import {RequestError} from './http-security';
import {BRAZIL_STATES} from './brazil-states';
import {KSI_STATUSES} from './ksi-model';
import {ksiValues} from './ksi-model';
import {serviceUuid} from './property-services-model';
export async function ksiList(op:Operator,query='',state='',status=''){
 state=state.trim().toUpperCase();
 if(state&&state!=='SEM_UF'&&!Object.hasOwn(BRAZIL_STATES,state))throw new RequestError('Selecione uma UF válida.');
 if(status&&!Object.hasOwn(KSI_STATUSES,status))throw new RequestError('Selecione um status válido.');
 if(op.integrationId)throw new RequestError('Use a conta de gestão no painel para consultar a área KSI.',403);
 if(query.length>180)throw new RequestError('Busca muito longa.');
 await serviceReadGuard(op);
 const normalizedState=`CASE WHEN UPPER(TRIM(COALESCE(p.state_code,''))) IN (${Object.keys(BRAZIL_STATES).map(s=>"'"+s+"'").join(',')}) THEN UPPER(TRIM(p.state_code)) ELSE 'SEM_UF' END`;
 const states=(await all(`SELECT DISTINCT ${normalizedState} state FROM properties p WHERE p.owner_id=? AND p.archived_at IS NULL ORDER BY state`,op.ownerId)).map(r=>r.state);
 const rows=await all(`SELECT p.id,p.name,p.address,p.control_number,p.state_code,p.worksite_id,COALESCE(s.version,0) scope_version,p.revision property_revision,v.revision,v.values_json,v.updated_at FROM properties p LEFT JOIN occupancy_property_scopes s ON s.property_id=p.id LEFT JOIN ksi_visits v ON v.property_id=p.id AND v.owner_id=p.owner_id AND v.state_code IS p.state_code AND v.worksite_id IS p.worksite_id AND v.scope_version=COALESCE(s.version,0) WHERE p.owner_id=? AND p.archived_at IS NULL AND (?='' OR ${normalizedState}=?) AND (?='' OR COALESCE(json_extract(v.values_json,'$.status'),'a_visitar')=?) AND (p.name LIKE ? OR p.address LIKE ? OR CAST(p.control_number AS TEXT) LIKE ?) ORDER BY p.control_number,p.name LIMIT 501`,op.ownerId,state,state,status,status,...Array(3).fill('%'+query+'%'));
 if(rows.length>500){await serviceReadGuard(op);return {properties:[],states,limit_message:'Mais de 500 imóveis neste filtro. Selecione uma UF ou refine a busca e toque em Buscar.'};}
 await serviceReadGuard(op);return {states,properties:rows.map(r=>({...r,values_json:undefined,values:r.values_json?JSON.parse(r.values_json):{status:'a_visitar',scheduled_on:'',responsible:'',notes:'',laudo_state:'nao_vinculado',links:[]},revision:r.revision||0}))};
}
export async function saveKsi(op:Operator,b:any){
 if(op.integrationId)throw new RequestError('Use a conta de gestão no painel para alterar a ficha KSI.',403);
 if(!b||Object.keys(b).some(k=>!['request_id','property_id','property_revision','scope_version','revision','values','confirmed'].includes(k))||!serviceUuid.test(b.request_id)||!serviceUuid.test(b.property_id)||b.confirmed!==true||![b.revision,b.property_revision,b.scope_version].every(x=>Number.isSafeInteger(x)&&x>=0))throw new RequestError('Confira a ficha antes de salvar.');
 let values;try{values=ksiValues(b.values);}catch(e){throw new RequestError((e as Error).message);}
 await serviceReadGuard(op);
 const p=await first('SELECT p.id,p.state_code,p.worksite_id,p.revision,COALESCE(s.version,0) scope_version FROM properties p LEFT JOIN occupancy_property_scopes s ON s.property_id=p.id WHERE p.id=? AND p.owner_id=? AND p.archived_at IS NULL',b.property_id,op.ownerId);
 if(!p)throw new RequestError('Imóvel indisponível neste acesso.',404);
 if(p.revision!==b.property_revision||p.scope_version!==b.scope_version)throw new RequestError('O imóvel mudou. Atualize a ficha antes de salvar.',409);
 const g=operatorGuard(op),id=b.request_id,now=new Date().toISOString(),json=JSON.stringify(values);
 const replay=await first('SELECT property_id,revision,values_json,actor_user_id,state_code,worksite_id,scope_version FROM ksi_visit_events WHERE id=? AND owner_id=?',id,op.ownerId);
 if(replay){if(replay.state_code!==p.state_code||replay.worksite_id!==p.worksite_id||replay.scope_version!==p.scope_version||replay.property_id!==p.id||replay.revision!==b.revision+1||replay.values_json!==json||replay.actor_user_id!==op.actor.userId)throw new RequestError('Este envio já foi utilizado com outros dados.',409);await serviceReadGuard(op);return {saved:true,revision:replay.revision,alreadySaved:true};}
 const guard=`${g.sql} AND EXISTS(SELECT 1 FROM properties WHERE id=? AND owner_id=? AND archived_at IS NULL AND revision=? AND state_code IS ? AND worksite_id IS ? AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=properties.id),0)=?)`;
 const uniqueLinks=`NOT EXISTS(SELECT 1 FROM ksi_visits other JOIN properties other_p ON other_p.id=other.property_id AND other_p.owner_id=other.owner_id JOIN json_each(other.values_json,'$.links') old_link JOIN json_each(?) new_link WHERE other.owner_id=? AND other.property_id<>? AND other.state_code IS other_p.state_code AND other.worksite_id IS other_p.worksite_id AND other.scope_version=COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=other_p.id),0) AND (json_extract(old_link.value,'$.code')=json_extract(new_link.value,'$.code') OR json_extract(old_link.value,'$.url')=json_extract(new_link.value,'$.url')))`;
 const args=[...g.args,p.id,op.ownerId,p.revision,p.state_code,p.worksite_id,p.scope_version,json.length?JSON.stringify(values.links):'[]',op.ownerId,p.id];
 const statement=b.revision===0?db().prepare(`INSERT INTO ksi_visits(id,property_id,owner_id,state_code,worksite_id,scope_version,revision,values_json,last_event_id,updated_at) SELECT ?,?,?,?,?,?,1,?,?,? WHERE ${guard} AND ${uniqueLinks} AND NOT EXISTS(SELECT 1 FROM ksi_visits WHERE property_id=? AND owner_id=? AND scope_version=?)`).bind(crypto.randomUUID(),p.id,op.ownerId,p.state_code,p.worksite_id,p.scope_version,json,id,now,...args,p.id,op.ownerId,p.scope_version):db().prepare(`UPDATE ksi_visits SET revision=revision+1,values_json=?,last_event_id=?,updated_at=? WHERE property_id=? AND owner_id=? AND revision=? AND state_code IS ? AND worksite_id IS ? AND scope_version=? AND ${guard} AND ${uniqueLinks}`).bind(json,id,now,p.id,op.ownerId,b.revision,p.state_code,p.worksite_id,p.scope_version,...args);
 const result=await db().batch([statement,db().prepare(`INSERT INTO ksi_visit_events(id,property_id,owner_id,state_code,worksite_id,scope_version,revision,values_json,actor_user_id,created_at) SELECT ?,property_id,owner_id,state_code,worksite_id,scope_version,revision,values_json,?,? FROM ksi_visits WHERE property_id=? AND owner_id=? AND last_event_id=?`).bind(id,op.actor.userId,now,p.id,op.ownerId,id)]);
 if(!result[0].meta.changes)throw new RequestError('A ficha, o acesso ou um vínculo KSI mudou. Confira se o laudo já está em outra unidade e atualize antes de salvar.',409);
 await serviceReadGuard(op);return {saved:true,revision:b.revision+1};
}
