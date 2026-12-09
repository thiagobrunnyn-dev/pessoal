import {getChatGPTUser, type ChatGPTUser} from '../app/chatgpt-auth';
import {db} from './maintenance';
import {isSupabaseMemberId, LODGING_CLIENT_ROLE} from './member-roles';
import {SITE_OWNER_ID} from './owner-access';

export type LodgingClientAccess = {
  actor: ChatGPTUser;
  ownerId: string;
  worksiteId: string;
  grantRevision: number;
};
export type LodgingClientWorksite = {id: string; name: string; revision: number};

const membership = `m.user_id=? AND lower(m.email)=? AND m.status='active' AND m.role=?
  AND m.revision=? AND m.password_change_required=0`;
const membershipArgs = (actor: ChatGPTUser) => [
  actor.userId, actor.email.toLowerCase(), LODGING_CLIENT_ROLE, actor.passwordSessionRevision!,
];
const isPasswordMember = (actor: ChatGPTUser) =>
  actor.passwordSession && Number.isSafeInteger(actor.passwordSessionRevision) && isSupabaseMemberId(actor.userId);

export async function isLodgingClientActor(actor: ChatGPTUser): Promise<boolean> {
  if (!isPasswordMember(actor)) return false;
  return !!await db().prepare('SELECT 1 FROM app_members m WHERE ' + membership).bind(...membershipArgs(actor)).first();
}

export async function listLodgingClientWorksites(actor: ChatGPTUser): Promise<LodgingClientWorksite[]> {
  if (!isPasswordMember(actor)) return [];
  const {results} = await db().prepare(`
    SELECT c.id,c.name,g.revision
    FROM lodging_client_grants g
    JOIN app_members m ON m.user_id=g.user_id
    JOIN cost_centers c ON c.id=g.worksite_id AND c.owner_id=g.owner_id
    WHERE g.owner_id=? AND g.revoked_at IS NULL AND c.archived_at IS NULL AND ${membership}
    ORDER BY c.name,c.id`)
    .bind(SITE_OWNER_ID, ...membershipArgs(actor)).all<LodgingClientWorksite>();
  return results;
}

export async function getLodgingClientAccess(worksiteId: string): Promise<LodgingClientAccess | null> {
  const actor = await getChatGPTUser();
  if (!actor) return null;
  const worksite = (await listLodgingClientWorksites(actor)).find(item => item.id === worksiteId);
  return worksite ? {actor, ownerId: SITE_OWNER_ID, worksiteId, grantRevision: worksite.revision} : null;
}

export function lodgingClientGuard(access: LodgingClientAccess) {
  return {
    sql: `EXISTS(SELECT 1 FROM lodging_client_grants g
      JOIN app_members m ON m.user_id=g.user_id
      JOIN cost_centers c ON c.id=g.worksite_id AND c.owner_id=g.owner_id
      WHERE g.owner_id=? AND g.worksite_id=? AND g.revision=? AND g.revoked_at IS NULL
        AND c.archived_at IS NULL AND ${membership})`,
    args: [access.ownerId, access.worksiteId, access.grantRevision, ...membershipArgs(access.actor)],
  };
}
