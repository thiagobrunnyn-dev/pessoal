import {personCategoryKey} from './people-filters';

type Candidate={ref:string; title?:string; profile_id?:string; allowed_state_code?:string|null; aliases?:string[]};
type Profile={id:string;display_name:string;job_title:string;directory:string;status:string;app_member_user_id?:string|null};

export function selectableDirectSupervisors<T extends Candidate>(options:T[],profiles:Profile[],state:string,self?:Profile){
  const byId=new Map(profiles.map(p=>[p.id,p]));
  return options.filter(o=>{
    const p=o.profile_id ? byId.get(o.profile_id) : undefined;
    if(o.allowed_state_code&&o.allowed_state_code!==state)return false;
    if(self&&(o.profile_id===self.id||o.ref==='person:'+self.id||
      (self.app_member_user_id&&(o.ref==='account:'+self.app_member_user_id||o.aliases?.includes('account:'+self.app_member_user_id)))))return false;
    if(p&&(p.status!=='active'||p.directory==='guest'))return false;
    const title=(p?.job_title??o.title??'').trim();
    // An explicit job title takes precedence over a legacy directory category.
    // An unlinked management account qualifies only with a matching job title.
    const category=personCategoryKey({id:p?.id??o.ref,display_name:p?.display_name??'',status:'active',
      job_title:title,directory:title?'collaborator':p?.directory??'collaborator'});
    return category==='foreperson'||category==='supervisor';
  });
}
