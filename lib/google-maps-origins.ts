// Public, exact origins only. Sharing an allowlist does not permit cross-origin messages:
// the editor and its parent must still have the SAME origin.
export const MAPS_SITE_ORIGINS = [
  'https://mobilizafacilities.com.br',
  'https://mobiliza.example.invalid',
] as const;

export function isMapsSiteOrigin(origin: string | null): origin is string {
  return typeof origin === 'string' && MAPS_SITE_ORIGINS.some(allowed => allowed === origin);
}

export function isMapsSameOriginRequest(request: Request): boolean {
  const origin = new URL(request.url).origin;
  const fetchSite = request.headers.get('sec-fetch-site');
  return isMapsSiteOrigin(origin) && request.headers.get('origin') === origin &&
    (!fetchSite || fetchSite === 'same-origin');
}
