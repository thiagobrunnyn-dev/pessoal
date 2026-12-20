import {n8nApi} from '../../../../lib/n8n-runtime';
export const dynamic = 'force-dynamic';
const api = n8nApi.route('laundry');
export const GET = api.GET;
export const POST = api.POST;
