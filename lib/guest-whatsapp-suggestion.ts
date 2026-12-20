import {activeIntake} from './operational-visibility';
import {normalizeGuestWhatsapp} from './guest-whatsapp';
import {requestAgentSenderHash} from './request-agent';

type Sender = {sender_hash: string; revision: number};
type Candidate = {guest_whatsapp: string; guest_name: string; property_id: string|null; property_name: string|null};
export type GuestWhatsappSuggestion = {guest_name: string; property_id: string; property_name: string};

const REQUEST = `SELECT a.sender_hash,r.revision FROM request_agent_intakes a
 JOIN request_intakes r ON r.id=a.intake_id AND r.owner_id=a.owner_id
 WHERE r.owner_id=? AND r.id=? AND a.session=? AND r.status<>'closed'
 AND r.assigned_at IS NULL AND r.property_id IS NULL AND ${activeIntake('r')}`;
const MAX_CANDIDATES=1000;

export async function guestWhatsappSuggestion(database:D1Database,options:{
 ownerId:string; id:string; identityKey?:string; session?:string; now?:Date;
}):Promise<GuestWhatsappSuggestion|null>{
 const {ownerId,id,identityKey,session,now=new Date()}=options;
 if(!identityKey||!/^[a-f0-9]{64}$/.test(identityKey)||!session||
  !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(session))return null;
 const lookup=database.prepare(REQUEST+' LIMIT 2').bind(ownerId,id,session);
 const {results:senders}=await lookup.all<Sender>();
 if(senders.length!==1||!/^[a-f0-9]{64}$/.test(senders[0].sender_hash))return null;
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Belem',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const {results}=await database.prepare(`
  SELECT g.guest_whatsapp,g.display_name AS guest_name,p.id AS property_id,p.name AS property_name
  FROM person_profiles g
  LEFT JOIN occupancy_stays s ON s.owner_id=g.owner_id AND s.person_profile_id=g.id
   AND s.exit_on IS NULL AND s.entry_on<=? AND s.state_code=g.state_code
  LEFT JOIN occupancy_rooms r ON r.id=s.room_id AND r.owner_id=s.owner_id AND r.property_id=s.property_id
   AND r.state_code IS s.state_code AND r.worksite_id IS s.worksite_id AND r.scope_version=s.scope_version
  LEFT JOIN properties p ON p.id=r.property_id AND p.owner_id=r.owner_id AND p.archived_at IS NULL
   AND p.state_code IS r.state_code AND p.worksite_id IS r.worksite_id
   AND r.scope_version=COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)
  WHERE g.owner_id=? AND g.directory='guest' AND g.status='active' AND g.guest_whatsapp_verified=1
   AND g.guest_whatsapp IS NOT NULL LIMIT ?
 `).bind(today,ownerId,MAX_CANDIDATES+1).all<Candidate>();
 if(results.length>MAX_CANDIDATES)return null;
 // Include verified profiles without a current stay when checking for duplicate numbers.
 const matching=results.filter(row=>{
  const number=normalizeGuestWhatsapp(row.guest_whatsapp);
  return number===row.guest_whatsapp&&requestAgentSenderHash(identityKey,session,number.slice(1)+'@c.us')===senders[0].sender_hash;
 });
 if(matching.length!==1)return null;
 const [{guest_name,property_id,property_name}]=matching;
 if(!property_id||!property_name)return null;
 const {results:current}=await lookup.all<Sender>();
 if(current.length!==1||current[0].revision!==senders[0].revision||current[0].sender_hash!==senders[0].sender_hash)return null;
 return {guest_name,property_id,property_name};
}
