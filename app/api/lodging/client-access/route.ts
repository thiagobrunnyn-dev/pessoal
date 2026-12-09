import {getAdministrator, operatorGuard, recheckOperator} from '../../../../lib/app-access';
import {boundedJson, RequestError, requireSameOrigin} from '../../../../lib/http-security';
import {db, noCache} from '../../../../lib/maintenance';
import {isSupabaseMemberId, LODGING_CLIENT_ROLE} from '../../../../lib/member-roles';

export const dynamic = 'force-dynamic';
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const reply = (body: unknown, status = 200) => Response.json(body, {status, headers: noCache});

export async function GET() {
  try {
    const admin = await getAdministrator();
    if (!admin) return reply({error: 'Acesso exclusivo da administração.'}, 403);
    const [worksites, members, grants] = await Promise.all([
      db().prepare("SELECT id,name FROM cost_centers WHERE owner_id=? AND archived_at IS NULL ORDER BY name,id").bind(admin.ownerId).all(),
      db().prepare("SELECT user_id,display_name FROM app_members WHERE status='active' AND role=? ORDER BY display_name,user_id").bind(LODGING_CLIENT_ROLE).all(),
      db().prepare("SELECT worksite_id,user_id FROM lodging_client_grants WHERE owner_id=? AND revoked_at IS NULL").bind(admin.ownerId).all(),
    ]);
    await recheckOperator(admin);
    return reply({worksites: worksites.results, members: members.results, grants: grants.results});
  } catch {
    return reply({error: 'Não foi possível consultar os acessos por obra.'}, 503);
  }
}

export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    const admin = await getAdministrator();
    if (!admin) return reply({error: 'Acesso exclusivo da administração.'}, 403);
    const input = await boundedJson(request, 2048);
    if (!input || typeof input.worksite_id !== 'string' || !UUID.test(input.worksite_id) ||
        typeof input.user_id !== 'string' || !isSupabaseMemberId(input.user_id) ||
        !['grant', 'revoke'].includes(input.action) || input.confirmed !== true) {
      throw new RequestError('Confira a conta, a obra e a confirmação.');
    }
    const {worksite_id: worksite, user_id: user} = input;
    const now = new Date().toISOString();
    const auth = operatorGuard(admin);
    const result = input.action === 'grant'
      ? await db().prepare(`INSERT INTO lodging_client_grants(owner_id,worksite_id,user_id,revision,updated_at,updated_by)
          SELECT ?,?,?,1,?,? WHERE ${auth.sql}
            AND EXISTS(SELECT 1 FROM app_members WHERE user_id=? AND role=? AND status='active')
            AND EXISTS(SELECT 1 FROM cost_centers WHERE id=? AND owner_id=? AND archived_at IS NULL)
          ON CONFLICT(owner_id,worksite_id,user_id) DO UPDATE SET revision=revision+1,
            updated_at=excluded.updated_at,updated_by=excluded.updated_by,revoked_at=NULL
          WHERE revoked_at IS NOT NULL`)
        .bind(admin.ownerId, worksite, user, now, admin.actor.userId, ...auth.args, user, LODGING_CLIENT_ROLE, worksite, admin.ownerId).run()
      : await db().prepare(`UPDATE lodging_client_grants SET revoked_at=?,updated_at=?,updated_by=?,revision=revision+1
          WHERE owner_id=? AND worksite_id=? AND user_id=? AND revoked_at IS NULL AND ${auth.sql}`)
        .bind(now, now, admin.actor.userId, admin.ownerId, worksite, user, ...auth.args).run();
    await recheckOperator(admin);
    if (input.action === 'grant' && !result.meta.changes && !await db().prepare(`
      SELECT 1 FROM lodging_client_grants g JOIN app_members m ON m.user_id=g.user_id
      JOIN cost_centers c ON c.id=g.worksite_id AND c.owner_id=g.owner_id
      WHERE g.owner_id=? AND g.worksite_id=? AND g.user_id=? AND g.revoked_at IS NULL
        AND m.role=? AND m.status='active' AND c.archived_at IS NULL`)
      .bind(admin.ownerId, worksite, user, LODGING_CLIENT_ROLE).first()) {
      throw new RequestError('A conta ou a obra deixou de estar disponível. Atualize a consulta.', 409);
    }
    return reply({changed: !!result.meta.changes});
  } catch (error) {
    return reply({error: error instanceof RequestError ? error.message : 'Não foi possível atualizar o acesso por obra.'},
      error instanceof RequestError ? error.status : 503);
  }
}
