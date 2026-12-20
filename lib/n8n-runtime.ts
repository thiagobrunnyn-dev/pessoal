import {env,waitUntil} from 'cloudflare:workers';
import type {Operator} from './app-access';
import {db} from './maintenance';
import {SITE_OWNER_ID} from './owner-access';
import {createWhatsappApi} from './whatsapp-api';
import {createN8nApi} from './n8n-api';
import {createN8nDelivery} from './n8n-delivery';
import {createN8nSupabaseRpc} from './n8n-supabase-rpc';
import {n8nHeaders} from './n8n-service';

const delivery = createN8nDelivery(() => ({url: env.MOBILIZA_N8N_DELIVERY_URL,
  token: env.MOBILIZA_N8N_DELIVERY_TOKEN, session: env.MOBILIZA_WHATSAPP_REQUEST_SESSION}));
// This capability is private to the authenticated adapter, scoped to one owner and one
// operation (ingest). It is never derived from a body/header impersonating a visitor.
const machine: Operator = {ownerId: SITE_OWNER_ID, role: 'owner', title: 'Captura n8n', revision: 0,
  integrationId: 'n8n-compat-events', actor: {userId: 'integration:n8n-compat-events', displayName: 'n8n', fullName: 'n8n', email: ''}};
const central = createWhatsappApi({db,
  getOperator: async () => machine, recheckOperator: async () => {},
  operatorGuard: () => ({sql: '1', args: []}), isRegionalRequest: () => false,
  first: <T>(sql: string, ...args: unknown[]) => db().prepare(sql).bind(...args).first<T>(),
  all: async <T>(sql: string, ...args: unknown[]) => (await db().prepare(sql).bind(...args).all<T>()).results,
  noCache: n8nHeaders,
});
export const n8nApi = createN8nApi({db, ownerId: SITE_OWNER_ID, waitUntil,
  config: () => ({token: env.MOBILIZA_N8N_API_TOKEN, session: env.MOBILIZA_WHATSAPP_REQUEST_SESSION,
    legacyOwnerId: env.LEGACY_AUTOMATION_OWNER_ID}),
  ingest: body => central.POST(new Request('https://mobilizafacilities.com.br/api/whatsapp', {
    method: 'POST', headers: {Origin: 'https://mobilizafacilities.com.br', 'Content-Type': 'application/json'}, body: JSON.stringify(body),
  })),
  rpc: createN8nSupabaseRpc(() => ({origin: env.MOBILIZA_SUPABASE_URL, key: env.MOBILIZA_SUPABASE_SECRET_KEY})),
  ...delivery,
});
