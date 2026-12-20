import {personNumber} from './person-number';
import {uppercasePersonText as upper} from './person-text';
export type FilterablePerson={id:string;display_name:string;job_title:string;status:string;directory:string;sector?:string|null;state_code?:string|null;city?:string|null;control_number?:number|null;supervisor_profile_id?:string|null;supervisor_account_user_id?:string|null;client_id?:string|null;cost_center_id?:string|null;assignment_unavailable?:boolean;has_assignment?:boolean;client?:{id:string;name:string}|null;cost_center?:{id:string;client_id:string;name:string}|null};
export type PersonSupervisor={ref:string;display_name:string;aliases?:string[]};
export type PeopleFilters={state:string;city:string;supervisor:string;client:string;center:string;category?:string;sector?:string};
export const emptyPeopleFilters:PeopleFilters={state:'',city:'',supervisor:'',client:'',center:'',category:'',sector:''};
const normalize=(s:string)=>upper(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export const peopleCategories=[
 {id:'foreperson',name:'Encarregados'},
 {id:'collaborator',name:'Colaboradores'},
 {id:'technician',name:'Técnicos'},
 {id:'supervisor',name:'Supervisores'},
 {id:'guest',name:'Hóspedes'},
] as const;
export type PeopleCategory=typeof peopleCategories[number]['id'];
export function personCategoryKey(p:FilterablePerson):PeopleCategory{
 if(p.directory==='guest')return 'guest';
 const title=normalize(p.job_title||'').trim();
 if(/^(?:SUB[\s-]*)?ENCARREGAD[OA]\b/.test(title))return 'foreperson';
 if(/^SUPERVISORA?\b/.test(title))return 'supervisor';
 if(/^TECNIC[OA]\b/.test(title))return 'technician';
 return p.directory==='supervisor'?'supervisor':p.directory==='technician'?'technician':'collaborator';
}
export const peopleNoSector='__none__';
const sectorName=(p:FilterablePerson)=>upper((p.sector||'').replace(/\s+/g,' ').trim());
export const personSectorKey=(p:FilterablePerson)=>normalize(sectorName(p))||peopleNoSector;
export function groupPeopleBySector<T extends FilterablePerson>(rows:T[]):{id:string;name:string;rows:T[]}[]{
 const groups=new Map<string,{id:string;name:string;rows:T[]}>();
 for(const row of rows){
  const id=personSectorKey(row);
  let group=groups.get(id);
  if(!group){group={id,name:id===peopleNoSector?'Sem setor':sectorName(row),rows:[]};groups.set(id,group);}
  group.rows.push(row);
 }
 return [...groups.values()].sort((a,b)=>a.id===peopleNoSector?1:b.id===peopleNoSector?-1:a.name.localeCompare(b.name,'pt-BR',{sensitivity:'base'})||a.id.localeCompare(b.id));
}
export const peopleSectorOptions=(rows:FilterablePerson[])=>groupPeopleBySector(rows).map(({id,name})=>({id,name}));
export const personCityKey=(p:FilterablePerson)=>p.city?JSON.stringify([p.state_code||'',upper(p.city)]):'__none__';
export function personSupervisorKey(p:FilterablePerson,options:PersonSupervisor[]){const raw=p.supervisor_account_user_id?'account:'+p.supervisor_account_user_id:p.supervisor_profile_id?'person:'+p.supervisor_profile_id:'';return !raw?'__none__':options.find(o=>o.ref===raw||o.aliases?.includes(raw))?.ref||'__unavailable__';}
export const personClientKey=(p:FilterablePerson)=>p.assignment_unavailable?'__unavailable__':p.client_id||'__none__';
export const personCenterKey=(p:FilterablePerson)=>p.assignment_unavailable?'__unavailable__':p.cost_center_id||'__none__';
export function filterPeople<T extends FilterablePerson>(rows:T[],filters:PeopleFilters,search:string,supervisors:PersonSupervisor[]){
 const query=normalize(search.trim());
 const searchable=(value:string)=>value.replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const tokens=searchable(query).split(/\s+/).filter(Boolean);
 return rows.filter(p=>{
  if((filters.state&&(p.state_code||'__none__')!==filters.state)||(filters.city&&personCityKey(p)!==filters.city)||
   (filters.supervisor&&personSupervisorKey(p,supervisors)!==filters.supervisor)||(filters.client&&personClientKey(p)!==filters.client)||
   (filters.center&&personCenterKey(p)!==filters.center)||(filters.category&&personCategoryKey(p)!==filters.category)||
   (filters.sector&&personSectorKey(p)!==filters.sector))return false;
  if(!query||p.directory!=='guest'&&!tokens.length)return true;
  const number=personNumber(p.control_number);
  const fields=[number,p.display_name,p.job_title,p.city,p.state_code,p.client?.name,p.cost_center?.name,
   supervisors.find(o=>o.ref===personSupervisorKey(p,supervisors))?.display_name];
  if(p.directory!=='guest')fields.push(number?String(p.control_number):'',sectorName(p),peopleCategories.find(c=>c.id===personCategoryKey(p))?.name);
  const text=normalize(fields.filter(Boolean).join(' '));
  if(p.directory==='guest')return text.includes(query);
  const haystack=searchable(text);
  return tokens.every(token=>haystack.includes(token));
 });
}
export function missingPersonData(p:FilterablePerson){if(p.directory==='guest')return [];const missing:string[]=[];if(!p.job_title?.trim())missing.push('função');if(!p.state_code)missing.push('UF');if(!p.city?.trim())missing.push('cidade');if(!p.assignment_unavailable){if(!p.client_id)missing.push('empresa');if(!p.cost_center_id)missing.push('centro de custo');}return missing;}
