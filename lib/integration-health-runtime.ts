import {env} from 'cloudflare:workers';
import {getAdministrator,recheckOperator} from './app-access';
import {db} from './maintenance';
import {SITE_OWNER_ID} from './owner-access';
import {isRegionalRequest} from './regional-access';
import {createN8nDelivery} from './n8n-delivery';
import {createN8nSupabaseRpc} from './n8n-supabase-rpc';
import {createIntegrationHealth} from './integration-health';

const bridge=createN8nDelivery(()=>({url:env.MOBILIZA_N8N_DELIVERY_URL,token:env.MOBILIZA_N8N_DELIVERY_TOKEN,session:env.MOBILIZA_WHATSAPP_REQUEST_SESSION}));
export const integrationHealth=createIntegrationHealth({db,ownerId:SITE_OWNER_ID,
  getAdministrator,recheckOperator,isRegionalRequest,legacyOwnerId:()=>env.LEGACY_AUTOMATION_OWNER_ID,
  inspectDelivery:bridge.inspect,
  rpc:createN8nSupabaseRpc(()=>({origin:env.MOBILIZA_SUPABASE_URL,key:env.MOBILIZA_SUPABASE_SECRET_KEY})),
});
