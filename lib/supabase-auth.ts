import {PASSWORD_REVISION_SQL} from './worksite-revision';
import {createHash, createHmac, randomBytes, randomUUID} from 'node:crypto';
import {canAdminister,memberTitle,operatorGuard,recheckOperator,type Operator} from './app-access';
import {RequestError} from './http-security';
import {isSupabaseMemberId, type MemberRole} from './member-roles';
import {SITE_OWNER_ID} from './owner-access';
import {NATIVE_SUPPRESSION_COOKIE, PASSWORD_COOKIE as COOKIE} from './sites-password-identity';

const ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=Strict';
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const SESSION_TOKEN = /^[a-f0-9]{64}$/;
const ACCESS_TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
// Supabase verifies the password at login. The portal issues a separate, revocable
// opaque session for one shift. No provider token is persisted or renewed.
const PORTAL_SESSION_SECONDS = 8 * 60 * 60;
const PASSWORD_LEASE_SECONDS = 60;

const now = () => Math.floor(Date.now() / 1000);
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const temporaryPassword = () => randomBytes(24).toString('base64url') + 'aA7!';
const denied = () => new RequestError('E-mail ou senha inválidos, ou acesso não autorizado.', 401);
const unavailable = () => new RequestError('O login está temporariamente indisponível. Tente novamente.', 503);
export class PasswordChangeRequired extends RequestError {
  constructor(message = 'Escolha uma senha definitiva para entrar no Mobíliza.') { super(message, 409); }
}

type Configuration = {
  origin: string;
  key: string;
  ownerId: string;
  members: ReadonlyMap<string, string>;
};

function configuration(env: Cloudflare.Env): Configuration {
  const origin = env.MOBILIZA_SUPABASE_URL?.trim().replace(/\/$/, '');
  const key = env.MOBILIZA_SUPABASE_PUBLISHABLE_KEY?.trim();
  const ownerId = env.MOBILIZA_SUPABASE_OWNER_ID?.trim().toLowerCase();
  if (!origin || !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(origin) ||
      !key || !/^sb_publishable_[A-Za-z0-9_-]{10,128}$/.test(key) ||
      !ownerId || !UUID.test(ownerId)) throw unavailable();

  let mappings: unknown;
  try { mappings = JSON.parse(env.MOBILIZA_SUPABASE_MEMBERS || '{}'); }
  catch { throw unavailable(); }
  if (!mappings || typeof mappings !== 'object' || Array.isArray(mappings)) throw unavailable();
  const members = new Map<string, string>();
  const linkedMembers = new Set<string>();
  const entries = Object.entries(mappings);
  if (entries.length > 200) throw unavailable();
  for (const [providerUserId, userId] of entries) {
    if (!UUID.test(providerUserId) || providerUserId === ownerId ||
        typeof userId !== 'string' || !userId || userId.length > 160 || userId === SITE_OWNER_ID || isSupabaseMemberId(userId) ||
        linkedMembers.has(userId)) throw unavailable();
    members.set(providerUserId, userId);
    linkedMembers.add(userId);
  }
  return {origin, key, ownerId, members};
}

function linkedUserId(config: Configuration, providerUserId: string) {
  if (config.ownerId === providerUserId) return SITE_OWNER_ID;
  return config.members.get(providerUserId) ?? 'supabase:' + providerUserId;
}

function sessionHash(request: Request) {
  const prefix = COOKIE + '=';
  const entries = (request.headers.get('cookie') ?? '').split(';')
    .map(part => part.trim()).filter(part => part.startsWith(prefix));
  if (entries.length !== 1) return null;
  const token = entries[0].slice(prefix.length);
  return SESSION_TOKEN.test(token) ? digest(token) : null;
}

async function authRequest(config: Configuration, path: string, options: RequestInit = {}, apiKey = config.key) {
  const headers = new Headers(options.headers);
  headers.set('apikey', apiKey);
  let response: Response;
  try {
    // Workers supports manual redirects, so credentials stay on the configured origin.
    response = await fetch(config.origin + '/auth/v1' + path, {
      ...options, headers, redirect: 'manual', signal: AbortSignal.timeout(8000),
    });
  } catch { throw unavailable(); }
  if (response.status >= 300 && response.status < 400) throw unavailable();
  return response;
}

function adminKey(env: Cloudflare.Env) {
  const secret = env.MOBILIZA_SUPABASE_SECRET_KEY?.trim();
  return secret && /^sb_secret_[A-Za-z0-9_-]{10,128}$/.test(secret) ? secret : null;
}

export async function passwordMemberAdminReady(env: Cloudflare.Env): Promise<boolean> {
  try {
    const secret = adminKey(env);
    if (env.MOBILIZA_SUPABASE_AUTH !== '1' || !env.DB || !secret) return false;
    const config = configuration(env);
    const response = await authRequest(config, '/admin/users/' + config.ownerId, {method: 'GET'}, secret);
    return response.ok && (await response.json<{id?: unknown}>()).id === config.ownerId;
  } catch {
    return false;
  }
}

async function confirmedIdentity(config: Configuration, email: string, password: string) {
  const issuedAfter = now();
  const result = await authRequest(config, '/token?grant_type=password', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email, password}),
  });
  if (result.status === 429) throw new RequestError('Muitas tentativas. Aguarde antes de tentar novamente.', 429);
  if ([400, 401, 403, 422].includes(result.status)) throw denied();
  if (!result.ok) throw unavailable();

  const token = await result.json<{access_token?: unknown; expires_in?: unknown}>();
  if (typeof token.access_token !== 'string' || token.access_token.length > 6000 ||
      !ACCESS_TOKEN.test(token.access_token) || typeof token.expires_in !== 'number' ||
      !Number.isSafeInteger(token.expires_in) || token.expires_in <= 0) throw unavailable();
  const response = await authRequest(config, '/user', {
    headers: {Authorization: 'Bearer ' + token.access_token},
  });
  if ([401, 403, 404].includes(response.status)) throw denied();
  if (!response.ok) throw unavailable();
  const user = await response.json<{id?: unknown; email?: unknown; email_confirmed_at?: unknown; is_anonymous?: unknown}>();
  if (typeof user.id !== 'string' || !UUID.test(user.id) || typeof user.email !== 'string' ||
      user.email.toLowerCase() !== email || typeof user.email_confirmed_at !== 'string' ||
      !Number.isFinite(Date.parse(user.email_confirmed_at)) || user.is_anonymous === true) throw denied();
  if (now() - issuedAfter >= token.expires_in) throw unavailable();
  return {id: user.id, email, accessToken: token.access_token};
}

async function activeMember(db: D1Database, userId: string, email: string) {
  const member = await db.prepare(`SELECT user_id AS userId, email, display_name AS fullName, role, revision,
    password_change_required AS passwordChangeRequired
    FROM app_members WHERE user_id=? AND lower(email)=? AND status='active'`)
    .bind(userId, email).first<{userId: string; email: string; fullName: string | null; role: string; revision: number; passwordChangeRequired: number}>();
  return member && memberTitle(member) ? member : null;
}

async function limitPasswordAttempt(db: D1Database, request: Request) {
  const window = Math.floor(now() / 300);
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const id = 'password:' + window + ':' + digest(ip + ':' + window);
  const limit = await db.prepare(`INSERT INTO visit_rate_limits (id, attempts, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(id) DO UPDATE SET attempts=attempts+1 WHERE attempts < 12 RETURNING attempts`)
    .bind(id, (window + 1) * 300).first();
  if (!limit) throw new RequestError('Muitas tentativas. Aguarde antes de tentar novamente.', 429);
  await db.prepare(`DELETE FROM visit_rate_limits WHERE id IN (
    SELECT id FROM visit_rate_limits WHERE id LIKE 'password:%' AND expires_at < unixepoch() LIMIT 50)`).run();
}

async function replaceInitialPassword(db: D1Database, config: Configuration, member: NonNullable<Awaited<ReturnType<typeof activeMember>>>,
  accessToken: string, password: string, newPassword: string | undefined) {
  if (!newPassword || newPassword === password || [...newPassword].length < 12 || Buffer.byteLength(newPassword) > 72) {
    throw new PasswordChangeRequired('Escolha uma senha diferente da temporária, com pelo menos 12 caracteres e até 72 bytes.');
  }
  const lock = now();
  const claim = await db.prepare(`UPDATE app_members SET password_change_required=?
    WHERE user_id=? AND status='active' AND revision=?
    AND password_change_required BETWEEN 1 AND ? RETURNING user_id`)
    .bind(lock, member.userId, member.revision, lock - PASSWORD_LEASE_SECONDS).first();
  if (!claim) throw new PasswordChangeRequired('A troca de senha está em andamento. Tente novamente em instantes.');
  try {
    const updated = await authRequest(config, '/user', {
      method: 'PUT',
      headers: {Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json'},
      body: JSON.stringify({password: newPassword}),
    });
    if (!updated.ok) throw new PasswordChangeRequired('A nova senha foi recusada. Escolha outra e tente novamente.');
    const saved = await db.prepare(`UPDATE app_members SET password_change_required=0, ${PASSWORD_REVISION_SQL}
      WHERE user_id=? AND status='active' AND revision=? AND password_change_required=?`)
      .bind(member.userId, member.revision, lock).run();
    if (saved.meta.changes !== 1) throw denied();
    return member.revision + 1;
  } catch (error) {
    await db.prepare('UPDATE app_members SET password_change_required=1 WHERE user_id=? AND password_change_required=?')
      .bind(member.userId, lock).run();
    throw error;
  }
}

export async function signInWithPassword(request: Request, env: Cloudflare.Env, email: string, password: string, newPassword?: string) {
  const config = configuration(env);
  const db = env.DB;
  if (!db) throw unavailable();
  await limitPasswordAttempt(db, request);
  // Record the member revision before authenticating. A password accepted as a reset
  // was starting must not be able to create a session for the new revision.
  const {results: membersAtStart} = await db.prepare(`SELECT user_id AS userId, revision, password_change_required AS phase
    FROM app_members WHERE lower(email)=? AND status='active'`)
    .bind(email).all<{userId: string; revision: number; phase: number}>();
  const identity = await confirmedIdentity(config, email, password);
  const userId = linkedUserId(config, identity.id);
  const member = userId === SITE_OWNER_ID ? null : await activeMember(db, userId, identity.email);
  if (!member && userId !== SITE_OWNER_ID) throw denied();
  if (member && !membersAtStart.some(item => item.userId === userId && item.revision === member.revision &&
      item.phase === member.passwordChangeRequired)) throw denied();
  if (member && member.passwordChangeRequired < 0) {
    throw new RequestError('A redefinição da senha está pendente. Fale com o administrador que iniciou o processo.', 409);
  }
  let revision = member?.revision ?? null;
  if (member?.passwordChangeRequired) {
    revision = await replaceInitialPassword(db, config, member, identity.accessToken, password, newPassword);
  }

  const token = randomBytes(32).toString('hex');
  const existing = sessionHash(request);
  const expiresAt = now() + PORTAL_SESSION_SECONDS;
  await db.batch([
    db.prepare(`INSERT INTO password_sessions
      (session_hash, provider_origin, provider_user_id, user_id, email, member_revision, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(digest(token), config.origin, identity.id, userId, identity.email, revision, expiresAt),
    db.prepare(`DELETE FROM password_sessions WHERE session_hash=? OR session_hash IN (
      SELECT session_hash FROM password_sessions WHERE expires_at<=unixepoch() LIMIT 50)`).bind(existing),
  ]);
  const cookie = COOKIE + '=' + token + '; ' + ATTRIBUTES + '; Max-Age=' + Math.max(0, expiresAt - now());
  // Use the identity just authenticated, even if a different session sent this request.
  return {cookie, useDashboard: userId === SITE_OWNER_ID || member?.role === 'admin'};
}

export async function resolvePasswordSession(request: Request, env: Cloudflare.Env): Promise<{
  userId: string; email: string; fullName: string | null; revision: number | null;
} | null> {
  const hash = sessionHash(request);
  if (!hash) return null;
  if (!env.DB) throw unavailable();
  const config = configuration(env);
  const row = await env.DB.prepare(`SELECT provider_user_id AS providerUserId, user_id AS userId, email, member_revision AS revision
    FROM password_sessions WHERE session_hash=? AND provider_origin=? AND expires_at>unixepoch()`)
    .bind(hash, config.origin)
    .first<{providerUserId: string; userId: string; email: string; revision: number | null}>();
  if (!row || linkedUserId(config, row.providerUserId) !== row.userId) return null;
  if (row.userId === SITE_OWNER_ID) return {userId: row.userId, email: row.email, fullName: null, revision: null};
  const member = await activeMember(env.DB, row.userId, row.email);
  return member?.revision === row.revision && member.passwordChangeRequired === 0 ? member : null;
}

export async function revokePasswordSession(request: Request, db: D1Database) {
  const hash = sessionHash(request);
  if (hash) await db.prepare('DELETE FROM password_sessions WHERE session_hash=?').bind(hash).run();
}

export function clearPasswordSessionCookie() {
  return COOKIE + '=; ' + ATTRIBUTES + '; Max-Age=0';
}

export function suppressNativeSiteSessionCookie() {
  return NATIVE_SUPPRESSION_COOKIE + '=1; ' + ATTRIBUTES;
}

export async function createPasswordMember(env: Cloudflare.Env, input: {name: string; email: string; role: MemberRole}, admin: Operator) {
  if (!canAdminister(admin)) throw new RequestError('Apenas o administrador pode cadastrar usuários.', 403);
  const config = configuration(env);
  const secret = adminKey(env);
  const db = env.DB;
  if (!db || !secret) {
    throw new RequestError('O cadastro de usuários ainda precisa ser configurado.', 503);
  }
  const providerId = randomUUID();
  const userId = 'supabase:' + providerId;
  const password = temporaryPassword();
  const createdAt = new Date().toISOString();
  const auth = operatorGuard(admin);
  const reservation = await db.prepare(`INSERT INTO app_members
    (user_id, email, display_name, role, status, revision, requested_at, password_change_required)
    SELECT ?, ?, ?, ?, 'provisioning', 0, ?, 1
    WHERE NOT EXISTS (SELECT 1 FROM app_members WHERE lower(email)=?) AND ${auth.sql}`)
    .bind(userId, input.email, input.name, input.role, createdAt, input.email, ...auth.args).run();
  if (reservation.meta.changes !== 1) {
    await recheckOperator(admin);
    throw new RequestError('Já existe um cadastro ou uma criação pendente para este e-mail.', 409);
  }
  try {
    await recheckOperator(admin);
  } catch (error) {
    await db.prepare("DELETE FROM app_members WHERE user_id=? AND status='provisioning'").bind(userId).run();
    throw error;
  }

  const pending = () => new RequestError('O cadastro está pendente. Confira a conta no Supabase antes de repetir.', 503);
  let response: Response;
  try {
    response = await authRequest(config, '/admin/users', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({id: providerId, email: input.email, password, email_confirm: true}),
    }, secret);
  } catch { throw pending(); }
  if ([400, 401, 403, 409, 422, 429].includes(response.status)) {
    await db.prepare("DELETE FROM app_members WHERE user_id=? AND status='provisioning'").bind(userId).run();
    if ([409, 422].includes(response.status)) throw new RequestError('O Supabase recusou o cadastro. Confira se já existe uma conta para este e-mail.', 409);
    throw new RequestError('O Supabase recusou a criação da conta. Confira a configuração e tente novamente.', 503);
  }
  if (!response.ok) throw pending();
  const created = await response.json<{id?: unknown; email?: unknown}>();
  if (created.id !== providerId || created.email !== input.email) throw pending();
  const active = await db.prepare(`UPDATE app_members SET status='active', revision=1, approved_at=?, approved_by=?
    WHERE user_id=? AND status='provisioning' AND email=? AND ${auth.sql}`)
    .bind(createdAt, admin.actor.userId, userId, input.email, ...auth.args).run();
  if (active.meta.changes !== 1) throw pending();
  return {email: input.email, temporary_password: password};
}

type AdminIdentity = {
  id?: unknown;
  email?: unknown;
  email_confirmed_at?: unknown;
  is_anonymous?: unknown;
  banned_until?: unknown;
  deleted_at?: unknown;
};

function matchesActiveIdentity(user: AdminIdentity | null, providerId: string, email: string) {
  const bannedUntil = user?.banned_until;
  return user?.id === providerId && typeof user.email === 'string' && user.email.toLowerCase() === email.toLowerCase() &&
    typeof user.email_confirmed_at === 'string' && Number.isFinite(Date.parse(user.email_confirmed_at)) &&
    (user.is_anonymous === undefined || user.is_anonymous === false) &&
    (user.deleted_at === undefined || user.deleted_at === null || user.deleted_at === '') &&
    (bannedUntil === undefined || bannedUntil === null || bannedUntil === '' ||
      (typeof bannedUntil === 'string' && Number.isFinite(Date.parse(bannedUntil)) && Date.parse(bannedUntil) <= Date.now()));
}

export async function resetPasswordMember(env: Cloudflare.Env, input: {userId: string; revision: number}, admin: Operator) {
  if (!canAdminister(admin)) throw new RequestError('Apenas administradores podem redefinir senhas.', 403);
  if (input.userId === admin.actor.userId || !isSupabaseMemberId(input.userId)) {
    throw new RequestError('Escolha outra conta vinculada ao Supabase.');
  }
  const config = configuration(env);
  const secret = adminKey(env);
  const db = env.DB;
  if (!db || !secret) throw new RequestError('A redefinição de senhas ainda precisa ser configurada.', 503);

  const providerId = input.userId.slice('supabase:'.length);
  if (linkedUserId(config, providerId) !== input.userId) throw new RequestError('Este vínculo não pode ser redefinido aqui.');
  const member = await db.prepare(`SELECT email, role, revision, password_change_required AS passwordChangeRequired
    FROM app_members WHERE user_id=? AND status='active'`)
    .bind(input.userId).first<{email: string; role: string; revision: number; passwordChangeRequired: number}>();
  if (!member || !memberTitle({...member, userId: input.userId})) {
    throw new RequestError('Conta ativa não encontrada.', 404);
  }
  const conflict = () => new RequestError('A conta mudou ou já está com uma troca de senha em andamento. Atualize a lista e tente novamente.', 409);
  if (member.revision !== input.revision || Math.abs(member.passwordChangeRequired) > now() - PASSWORD_LEASE_SECONDS) {
    throw conflict();
  }

  const path = '/admin/users/' + providerId;
  const identity = await authRequest(config, path, {method: 'GET'}, secret);
  if (identity.status === 404) throw new RequestError('Conta não encontrada no Supabase.', 404);
  if (!identity.ok) throw new RequestError('O Supabase recusou a consulta da conta. Confira a configuração e tente novamente.', 503);
  if (!matchesActiveIdentity(await identity.json<AdminIdentity>(), providerId, member.email)) {
    throw new RequestError('Confira o e-mail confirmado e a situação da conta no Supabase antes de redefinir a senha.', 409);
  }

  // A negative timestamp denotes an admin reset. A member's self-change lease
  // uses a positive timestamp and cannot consume a reset with an uncertain outcome.
  const lease = -now();
  const revision = member.revision + 1;
  const guard = operatorGuard(admin);
  const claim = await db.prepare(`UPDATE app_members SET password_change_required=?, ${PASSWORD_REVISION_SQL}
    WHERE user_id=? AND email=? AND status='active' AND revision=? AND password_change_required=? AND ${guard.sql}`)
    .bind(lease, input.userId, member.email, member.revision, member.passwordChangeRequired, ...guard.args).run();
  if (claim.meta.changes !== 1) {
    await recheckOperator(admin);
    throw conflict();
  }
  const release = () => db.prepare(`UPDATE app_members SET password_change_required=?
    WHERE user_id=? AND status='active' AND revision=? AND password_change_required=?`)
    .bind(member.passwordChangeRequired, input.userId, revision, lease).run();
  try {
    await recheckOperator(admin);
  } catch (error) {
    await release();
    throw error;
  }

  const password = temporaryPassword();
  const pending = () => new RequestError('A redefinição ficou pendente. Atualize a lista e tente novamente em um minuto.', 503);
  let result: Response;
  try {
    result = await authRequest(config, path, {
      method: 'PUT',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({password}),
    }, secret);
  } catch { throw pending(); }
  if ([400, 401, 403, 404, 409, 422, 429].includes(result.status)) {
    await release();
    throw new RequestError('O Supabase recusou a redefinição. Confira a configuração e tente novamente.', 503);
  }
  if (!result.ok || !matchesActiveIdentity(await result.json<AdminIdentity>().catch(() => null), providerId, member.email)) throw pending();

  const saved = await db.prepare(`UPDATE app_members SET password_change_required=1
    WHERE user_id=? AND email=? AND status='active' AND revision=? AND password_change_required=? AND ${guard.sql}`)
    .bind(input.userId, member.email, revision, lease, ...guard.args).run();
  if (saved.meta.changes !== 1) throw pending();
  await recheckOperator(admin);
  return {email: member.email, temporary_password: password};
}

export async function linkExistingPasswordMember(env: Cloudflare.Env,
  input: {providerUserId: string; name: string; email: string; role: MemberRole}, admin: Operator) {
  if (!canAdminister(admin)) throw new RequestError('Apenas o administrador pode vincular usuários.', 403);
  await recheckOperator(admin);
  const config = configuration(env);
  const secret = adminKey(env);
  const db = env.DB;
  if (!db || !secret) {
    throw new RequestError('O vínculo de usuários ainda precisa ser configurado.', 503);
  }
  if (!UUID.test(input.providerUserId) || input.providerUserId === config.ownerId || config.members.has(input.providerUserId)) {
    throw new RequestError('Esta conta não pode receber um novo vínculo por esta opção.');
  }

  const response = await authRequest(config, '/admin/users/' + input.providerUserId, {method: 'GET'}, secret);
  if (response.status === 404) throw new RequestError('Conta não encontrada no Supabase.', 404);
  if (!response.ok) throw unavailable();
  if (!matchesActiveIdentity(await response.json<AdminIdentity>(), input.providerUserId, input.email)) {
    throw new RequestError('Confira o UID, o e-mail confirmado e a situação da conta no Supabase.', 409);
  }
  await recheckOperator(admin);

  const userId = 'supabase:' + input.providerUserId;
  const conflict = () => new RequestError('Já existe um cadastro com este UID ou e-mail. Confira o vínculo na área Equipe.', 409);
  const matches = () => db.prepare(`SELECT user_id, email, display_name, role, status
    FROM app_members WHERE user_id=? OR lower(email)=?`)
    .bind(userId, input.email).all<{user_id: string; email: string; display_name: string | null; role: string; status: string}>();
  const exactMatch = (rows: Awaited<ReturnType<typeof matches>>['results']) => rows.length === 1 &&
    rows[0].user_id === userId && rows[0].email.toLowerCase() === input.email &&
    rows[0].display_name === input.name && rows[0].role === input.role && rows[0].status === 'active';
  const existing = await matches();
  if (existing.results.length && !exactMatch(existing.results)) throw conflict();

  const linked = {user_id: userId, email: input.email, name: input.name, role: input.role};
  if (existing.results.length) {
    await recheckOperator(admin);
    return {...linked, alreadyLinked: true};
  }

  const createdAt = new Date().toISOString();
  const auth = operatorGuard(admin);
  const result = await db.prepare(`INSERT INTO app_members
    (user_id, email, display_name, role, status, revision, requested_at, approved_at, approved_by, password_change_required)
    SELECT ?, ?, ?, ?, 'active', 1, ?, ?, ?, 0
    WHERE NOT EXISTS (SELECT 1 FROM app_members WHERE user_id=? OR lower(email)=?) AND ${auth.sql}`)
    .bind(userId, input.email, input.name, input.role, createdAt, createdAt, admin.actor.userId,
      userId, input.email, ...auth.args).run();
  await recheckOperator(admin);
  const saved = await matches();
  if (!exactMatch(saved.results)) throw conflict();
  return {...linked, alreadyLinked: result.meta.changes !== 1};
}

// Admin-created Supabase accounts may have email_confirmed_at even for placeholder
// addresses. Only verified mailbox/UID pairs from the private environment qualify.
type Recovery = {origin: string; members: Map<string,string>; config: Configuration; secret: string};

function recoverySettings(env: Cloudflare.Env): Recovery | null {
  try {
    const secret = adminKey(env);
    const origin = env.MOBILIZA_PASSWORD_RECOVERY_ORIGIN?.trim();
    if (!secret || !origin || env.MOBILIZA_SUPABASE_AUTH !== '1' || !env.DB) return null;
    const url = new URL(origin);
    if (url.origin !== origin || (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)))) return null;
    const config = configuration(env);
    const pairs = JSON.parse(env.MOBILIZA_PASSWORD_RECOVERY_MEMBERS ?? '{}');
    if (!pairs || typeof pairs !== 'object' || Array.isArray(pairs)) return null;
    const members = new Map<string,string>();
    for (const [uid, value] of Object.entries(pairs)) {
      if (!UUID.test(uid) || linkedUserId(config, uid) !== 'supabase:' + uid ||
          typeof value !== 'string' || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return null;
      const email = value.toLowerCase();
      if (members.has(email)) return null;
      members.set(email, uid);
    }
    return members.size ? {config, origin, secret, members} : null;
  } catch { return null; }
}

export function recoveryEnabled(env: Cloudflare.Env, userId?: string, email?: string) {
  const settings = recoverySettings(env);
  if (!settings) return false;
  if (!userId) return true;
  const uid = settings.members.get(email?.toLowerCase() ?? '');
  return !!uid && userId === 'supabase:' + uid;
}

async function recoveryLimit(db: D1Database, kind: string, value: string, seconds: number, maximum: number) {
  const id = 'password-link:' + kind + ':' + digest(value);
  const limited = await db.prepare(`INSERT INTO visit_rate_limits(id,attempts,expires_at) VALUES(?,1,?)
    ON CONFLICT(id) DO UPDATE SET
      attempts=CASE WHEN expires_at<=unixepoch() THEN 1 ELSE attempts+1 END,
      expires_at=CASE WHEN expires_at<=unixepoch() THEN excluded.expires_at ELSE expires_at END
    WHERE expires_at<=unixepoch() OR attempts<? RETURNING attempts`)
    .bind(id, now() + seconds, maximum).first();
  if (!limited) throw new RequestError('Muitas tentativas. Aguarde antes de tentar novamente.', 429);
}

export async function limitRecoveryRequest(env: Cloudflare.Env, request: Request, finish: boolean) {
  if (!env.DB || !recoveryEnabled(env)) throw unavailable();
  await recoveryLimit(env.DB, finish ? 'verify' : 'request', request.headers.get('cf-connecting-ip') || 'unknown', 900, 12);
  await env.DB.prepare(`DELETE FROM visit_rate_limits WHERE id IN (
    SELECT id FROM visit_rate_limits WHERE id LIKE 'password-link:%' AND expires_at<=unixepoch() LIMIT 30)`).run();
}

const invalidLink = () => new RequestError('Link inválido ou expirado. Confira o e-mail ou solicite um novo link.', 400);
const recoveryConflict = () => new RequestError('A conta mudou ou há outra troca em andamento. Solicite um novo link em instantes.', 409);

async function recoveryAccount(env: Cloudflare.Env, email: string) {
  const settings = recoverySettings(env);
  const uid = settings?.members.get(email);
  if (!settings || !uid || !env.DB) throw invalidLink();
  const userId = 'supabase:' + uid;
  const member = await activeMember(env.DB, userId, email);
  if (!member || Math.abs(member.passwordChangeRequired) > now() - PASSWORD_LEASE_SECONDS) throw invalidLink();
  // A successful send starts a 30-minute window. A new send supersedes the
  // preceding one. Revisions, including an ADM reset, invalidate earlier links.
  const windowId = 'password-link:sent:' + digest(JSON.stringify([settings.origin, settings.config.origin, uid, email, member.revision]));
  // The server initiates PKCE and performs the exchange, so a message requested
  // by an ADM can be opened on the recipient's iPhone. No verifier in URLs or D1.
  const verifier = (expiresAt: number) => createHmac('sha256', settings.secret)
    .update('mobiliza/password-recovery/pkce/v1:' + windowId + ':' + expiresAt).digest('base64url');
  return {...settings, db: env.DB, uid, member, windowId, verifier};
}

export async function requestPasswordLink(env: Cloudflare.Env, email: string, byAdmin?: {admin: Operator; userId: string; revision: number}) {
  const {config, origin, secret, db, member, uid, windowId, verifier} = await recoveryAccount(env, email);
  if (byAdmin) {
    if (!canAdminister(byAdmin.admin) || byAdmin.admin.actor.userId === member.userId) throw denied();
    if (byAdmin.userId !== member.userId || byAdmin.revision !== member.revision) throw recoveryConflict();
  }
  await recoveryLimit(db, 'cadence', uid, 90, 1);
  await recoveryLimit(db, 'hour', uid, 3600, 3);
  const identity = await authRequest(config, '/admin/users/' + uid, {method: 'GET'}, secret);
  if (!identity.ok || !matchesActiveIdentity(await identity.json<AdminIdentity>(), uid, email)) {
    throw new RequestError('Verifique o vínculo e o e-mail confirmado no Supabase antes de enviar o link.', 409);
  }
  if (byAdmin) await recheckOperator(byAdmin.admin);
  const current = await activeMember(db, member.userId, email);
  if (!current || current.revision !== member.revision || current.passwordChangeRequired !== member.passwordChangeRequired) throw recoveryConflict();
  const expiresAt = now() + 30 * 60;
  const challenge = createHash('sha256').update(verifier(expiresAt)).digest('base64url');
  const destination = origin + '/entrar?redefinir=1';
  const sent = await authRequest(config, '/recover?redirect_to=' + encodeURIComponent(destination), {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email, code_challenge: challenge, code_challenge_method: 's256'}),
  });
  if (!sent.ok) throw new RequestError('O Supabase recusou o envio. Confira o serviço de e-mail e tente novamente.', 503);
  await db.prepare(`INSERT INTO visit_rate_limits(id,attempts,expires_at) VALUES(?,1,?)
    ON CONFLICT(id) DO UPDATE SET attempts=attempts+1, expires_at=excluded.expires_at`).bind(windowId, expiresAt).run();
}

export async function sendMemberPasswordLink(env: Cloudflare.Env, input: {userId: string; revision: number}, admin: Operator) {
  if (!canAdminister(admin) || input.userId === admin.actor.userId) throw new RequestError('Selecione outra conta da equipe.', 403);
  const account = await env.DB?.prepare("SELECT email FROM app_members WHERE user_id=? AND status='active'")
    .bind(input.userId).first<{email:string}>();
  if (!account || !recoveryEnabled(env, input.userId, account.email)) {
    throw new RequestError('Recuperação por e-mail indisponível para esta conta. Confira o vínculo da caixa de entrada.', 409);
  }
  await requestPasswordLink(env, account.email.toLowerCase(), {...input, admin});
}

export async function finishPasswordRecovery(env: Cloudflare.Env, email: string, code: string, password: string) {
  if (!/^[a-zA-Z0-9_-]{20,256}$/.test(code)) throw invalidLink();
  if ([...password].length < 12 || Buffer.byteLength(password) > 72) {
    throw new RequestError('Use pelo menos 12 caracteres e no máximo 72 bytes.');
  }
  const {config, db, uid, member, windowId, verifier} = await recoveryAccount(env, email);
  const window = await db.prepare('SELECT expires_at FROM visit_rate_limits WHERE id=? AND expires_at>unixepoch()')
    .bind(windowId).first<{expires_at: number}>();
  if (!window) throw invalidLink();
  const exchange = await authRequest(config, '/token?grant_type=pkce', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({auth_code: code, code_verifier: verifier(window.expires_at)}),
  });
  if (!exchange.ok) throw invalidLink();
  const session = await exchange.json<{access_token?: unknown; user?: AdminIdentity}>();
  const token = session.access_token;
  if (typeof token !== 'string' || token.length > 6000 || !ACCESS_TOKEN.test(token) ||
      !matchesActiveIdentity(session.user ?? null, uid, email)) throw invalidLink();

  // Same lease as an administrator reset. An uncertain remote write fails closed.
  const lease = -now();
  const claim = await db.prepare(`UPDATE app_members SET password_change_required=?, ${PASSWORD_REVISION_SQL}
    WHERE user_id=? AND email=? AND status='active' AND revision=? AND password_change_required=?
      AND EXISTS(SELECT 1 FROM visit_rate_limits WHERE id=? AND expires_at=? AND expires_at>unixepoch())`)
    .bind(lease, member.userId, member.email, member.revision, member.passwordChangeRequired, windowId, window.expires_at).run();
  if (claim.meta.changes !== 1) throw recoveryConflict();
  const finish = (phase: number) => db.prepare(`UPDATE app_members SET password_change_required=?
    WHERE user_id=? AND status='active' AND revision=? AND password_change_required=?`)
    .bind(phase, member.userId, member.revision + 1, lease).run();
  const changed = await authRequest(config, '/user', {
    method: 'PUT', headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
    body: JSON.stringify({password}),
  });
  if ([400, 401, 403, 422, 429].includes(changed.status)) {
    await finish(member.passwordChangeRequired);
    throw new RequestError('A nova senha foi recusada. Solicite outro link e escolha uma senha diferente.');
  }
  if (!changed.ok || !matchesActiveIdentity(await changed.json<AdminIdentity>(), uid, email)) throw unavailable();
  if ((await finish(0)).meta.changes !== 1) throw recoveryConflict();
}
