import type {ChatGPTUser} from '../app/chatgpt-auth';
import {canAdminister, managerGuard, operatorFor} from './app-access';
import {first} from './maintenance';
import {isSupabaseMemberId} from './member-roles';
import {SITE_OWNER_ID} from './owner-access';

export type UniformesAccess = {role: 'owner' | 'operator' | 'driver' | 'collaborator'; actor: string};
export type UniformesArea = 'office' | 'driver' | 'collaborator' | 'collection-admin';
const legacySubject = /^[A-Za-z0-9_-]{1,160}$/;

export function uniformesMemberSubject(userId: string): string | null {
  if (isSupabaseMemberId(userId)) return 'mobiliza:' + userId;
  return legacySubject.test(userId) ? 'mobiliza:sites:' + userId : null;
}

export async function uniformesAccess(actor: ChatGPTUser | null, area: UniformesArea = 'office'): Promise<UniformesAccess | null> {
  if (!actor) return null;
  if (area === 'collaborator') {
    const subject = uniformesMemberSubject(actor.userId);
    return subject && await operatorFor(actor) ? {role: 'collaborator', actor: subject} : null;
  }
  if (area === 'collection-admin') {
    return canAdminister(await operatorFor(actor)) ? {role: 'owner', actor: 'mobiliza-uniformes-bridge'} : null;
  }
  if (actor.userId === SITE_OWNER_ID) return {role: 'owner', actor: 'mobiliza-uniformes-bridge'};
  const subject = uniformesMemberSubject(actor.userId);
  if (!subject) return null;

  const operator = await operatorFor(actor);
  if (!operator) return null;
  // The Uniformes service still requires an active driver membership for this identity.
  if (area === 'driver') return {role: 'driver', actor: subject};
  const guard = managerGuard(actor.userId, operator.revision, operator.role === 'admin');
  const member = await first(
    "SELECT 1 FROM app_members WHERE user_id=? AND uniformes_enabled=1 AND " + guard.sql,
    actor.userId, ...guard.args,
  );
  return member ? {role: 'operator', actor: subject} : null;
}
