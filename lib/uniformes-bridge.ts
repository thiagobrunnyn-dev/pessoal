import {framePolicy} from './frame-policy';
import {readBoundedBody, RequestError, requireSameOrigin} from './http-security';
import type {UniformesAccess} from './uniformes-access';

const upstreamOrigin = 'https://lavanderia.example.invalid';
const driverMembershipPath = 'api/driver-members';
const collectionAdminPath = 'api/collection-admin';
const postingPrefix = 'postagem/';
const readPaths: Record<string, string> = {
  'entrada': 'text/html',
  'viagens': 'text/html',
  'styles.css': 'text/css',
  'management.css': 'text/css',
  'transport.css': 'text/css',
  'app.js': 'application/javascript',
  'theme.js': 'application/javascript',
  'transport.js': 'application/javascript',
  'vendor.js': 'application/javascript',
  'mobiliza.png': 'image/png',
  'dm-sans.woff2': 'font/woff2',
  'manrope.woff2': 'font/woff2',
  'api/health': 'application/json',
  'api/state': 'application/json',
  'api/corrections': 'application/json',
  'api/export': 'application/json',
  'api/trips': 'application/json',
  [collectionAdminPath]: 'application/json',
  [driverMembershipPath]: 'application/json',
  'rol-digital.js': 'application/javascript',
  'rol-digital.css': 'text/css',
  'rol-photo.js': 'application/javascript',
  'rol-admin.js': 'application/javascript',
  'motorista/entrada': 'text/html',
  'motorista/styles.css': 'text/css',
  'motorista/management.css': 'text/css',
  'motorista/theme.js': 'application/javascript',
  'motorista/driver.js': 'application/javascript',
  'motorista/vendor.js': 'application/javascript',
  'motorista/rol-photo.js': 'application/javascript',
  'motorista/mobiliza.png': 'image/png',
  'motorista/dm-sans.woff2': 'font/woff2',
  'motorista/manrope.woff2': 'font/woff2',
  'motorista/api/driver/trips': 'application/json',
  'postagem/entrada': 'text/html',
  'postagem/posting.js': 'application/javascript',
  'postagem/rol-photo.js': 'application/javascript',
  'postagem/posting.css': 'text/css',
  'postagem/styles.css': 'text/css',
  'postagem/management.css': 'text/css',
  'postagem/theme.js': 'application/javascript',
  'postagem/vendor.js': 'application/javascript',
  'postagem/mobiliza.png': 'image/png',
  'postagem/dm-sans.woff2': 'font/woff2',
  'postagem/manrope.woff2': 'font/woff2',
  'postagem/api/points': 'application/json',
};
const driverEventPath = 'motorista/api/driver/event';
const postingPath = 'postagem/api/posting';
const writePaths = new Set(['api/action', 'api/action-evidence', 'api/trips', 'api/trips/assign', 'api/trips/correct', driverEventPath, driverMembershipPath,
  collectionAdminPath, postingPath, 'postagem/api/receipt']);
const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
};
const unavailable = 'O Controle de Uniformes está temporariamente indisponível. Tente novamente.';
const driverDenied = 'Acesso ao painel do motorista disponível para contas com vínculo na Lavanderia.';
const encoder = new TextEncoder();
const hex = (value: ArrayBuffer) =>
  [...new Uint8Array(value)].map(byte => byte.toString(16).padStart(2, '0')).join('');

type BridgeOptions = {
  access: UniformesAccess;
  driverManagement?: boolean;
  key?: string;
  siteToken?: string;
  frameAncestors?: string;
  actorName?: string;
  fetcher?: typeof fetch;
};

export function uniformesResponseError(message: string, status: number) {
  return Response.json({error: message}, {status, headers});
}

export function uniformesBridgeOptions(env: Cloudflare.Env, access: UniformesAccess, actorName?: string): BridgeOptions {
  return {
    access,
    key: env.MOBILIZA_UNIFORMES_BRIDGE_KEY,
    siteToken: env.MOBILIZA_UNIFORMES_SITE_TOKEN,
    frameAncestors: env.MOBILIZA_FRAME_ANCESTORS,
    actorName,
  };
}

export async function forwardUniformes(request: Request, path: string, options: BridgeOptions) {
  const {access, key, siteToken, frameAncestors, actorName, driverManagement = false, fetcher = fetch} = options;
  // The membership route may only be called through the portal's dedicated administrator API.
  if ((path === driverMembershipPath) !== driverManagement || (driverManagement && access.role !== 'owner')) {
    return uniformesResponseError('Rota não encontrada.', 404);
  }
  const {method} = request;
  const write = method === 'POST';
  const readType = Object.hasOwn(readPaths, path) ? readPaths[path]
    : /^api\/evidence\/EVI-[a-f0-9-]{36}$/.test(path) ? 'image/jpeg'
    : /^api\/rol-pdf\/ROL-(?:[A-F0-9]{12}|[A-F0-9]{16})$/.test(path) ? 'application/pdf' : null;
  const read = method === 'GET' || (method === 'HEAD' && readType !== 'application/json');
  const mediaType = write && writePaths.has(path) ? 'application/json'
    : read ? readType : null;
  if (!mediaType) return uniformesResponseError('Rota não encontrada.', 404);
  const driverPath = path.startsWith('motorista/');
  const collaboratorPath = path.startsWith(postingPrefix);
  if (collaboratorPath !== (access.role === 'collaborator') ||
      (path === collectionAdminPath && access.role !== 'owner')) {
    return uniformesResponseError('Acesso restrito à área autorizada da Lavanderia.', 403);
  }
  if ((access.role === 'driver' && !driverPath) || (access.role === 'operator' && driverPath) ||
      (path === driverEventPath && access.role !== 'driver')) {
    return uniformesResponseError(driverDenied, 403);
  }
  if (path === 'api/export' && access.role !== 'owner') {
    return uniformesResponseError('A cópia completa é exclusiva do sócio-administrador.', 403);
  }

  const search = new URL(request.url).search;
  if (search && (mediaType !== 'application/json' || search !== '?mode=live')) {
    return uniformesResponseError('Parâmetros inválidos.', 400);
  }
  if (!key || !/^[a-f0-9]{64}$/.test(key) || !siteToken) return uniformesResponseError(unavailable, 503);

  try {
    const contentType = request.headers.get('content-type');
    if (write) {
      requireSameOrigin(request);
      if (contentType?.split(';', 1)[0].toLowerCase() !== 'application/json') {
        throw new RequestError('Formato inválido.', 415);
      }
    }
    const limit = path === 'api/action' ? 10000 : ['api/action-evidence',postingPath,'postagem/api/receipt'].includes(path) ? 60000 : 20000;
    const body = write ? await readBoundedBody(request, limit) : new Uint8Array();
    const pathname = '/__mobiliza/' + path;
    const timestamp = String(Math.floor(Date.now() / 1000));
    const hash = hex(await crypto.subtle.digest('SHA-256', new Uint8Array(body)));
    const signingKey = await crypto.subtle.importKey('raw', encoder.encode(key), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
    const displayName = actorName?.replace(/[\u0000-\u001f\u007f]/g,' ').trim();
    const nameHeader = displayName ? encodeURIComponent([...displayName].slice(0,120).join('')) : null;
    const signedFields = [method, pathname, timestamp, hash, access.role, access.actor, ...(nameHeader ? [nameHeader] : [])];
    const signature = hex(await crypto.subtle.sign(
      'HMAC', signingKey, encoder.encode(signedFields.join('\n')),
    ));
    const credentials = new Headers({
      'OAI-Sites-Authorization': 'Bearer ' + siteToken,
      'X-Mobiliza-Uniformes-Time': timestamp,
      'X-Mobiliza-Uniformes-Signature': signature,
      'X-Mobiliza-Uniformes-Role': access.role,
      'X-Mobiliza-Uniformes-Actor': access.actor,
    });
    if (nameHeader) credentials.set('X-Mobiliza-Uniformes-Actor-Name', nameHeader);
    if (write) credentials.set('Content-Type', 'application/json');

    const upstream = await fetcher(upstreamOrigin + pathname, {
      method,
      headers: credentials,
      body: write ? new Uint8Array(body) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
    });
    if (driverPath && upstream.status === 403 && upstream.headers.get('X-Mobiliza-Uniformes-Driver') === 'denied') {
      await upstream.body?.cancel();
      return uniformesResponseError(driverDenied, 403);
    }
    if ((upstream.status >= 300 && upstream.status < 400) ||
        upstream.status === 401 || (upstream.status === 403 && !collaboratorPath) || upstream.status >= 500 ||
        upstream.headers.get('content-type')?.split(';', 1)[0] !== mediaType) {
      await upstream.body?.cancel();
      return uniformesResponseError(unavailable, 503);
    }

    const responseHeaders = new Headers(headers);
    responseHeaders.set('Content-Type', upstream.headers.get('content-type')!);
    if (mediaType === 'application/pdf') {
      responseHeaders.set('Content-Disposition', 'attachment; filename="' + path.split('/').at(-1) + '.pdf"');
    }
    if (mediaType === 'text/html') {
      const framing = framePolicy(frameAncestors);
      responseHeaders.set('Content-Security-Policy', [
        "default-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        framing.contentSecurityPolicy,
      ].join('; '));
      if (!framing.sameOriginOnly) responseHeaders.delete('X-Frame-Options');
      responseHeaders.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    }
    return new Response(upstream.body, {status: upstream.status, headers: responseHeaders});
  } catch (error) {
    if (error instanceof RequestError) return uniformesResponseError(error.message, error.status);
    return uniformesResponseError(unavailable, 503);
  }
}
