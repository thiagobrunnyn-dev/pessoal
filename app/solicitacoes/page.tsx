import {filtersFromSearchRecord} from '../../lib/operation-filter-values';
import {requireOperator} from '../../lib/app-access';
import {guestRequestList} from '../../lib/guest-channel-management';
import {guestUuid} from '../../lib/guest-channel-model';
import {RequestError} from '../../lib/http-security';
import GuestRequests from '../components/guest-requests';
import RequestIntakeInbox from '../components/request-intake-inbox';

export const dynamic = 'force-dynamic';
export const metadata = {title: {absolute: 'Solicitações | MOBILIZA FACILITIES'}};

export default async function Page({searchParams}: {searchParams: Promise<Record<string, string | string[] | undefined>>}) {
  const query = await searchParams;
  const op = await requireOperator('/solicitacoes');
  if (query.origem!=='imovel' && (query.overview==='1' || (!query.property_id && !query.id))) return <RequestIntakeInbox displayName={op.actor.fullName || op.actor.displayName} accessTitle={op.title} initialId={typeof query.request_id==='string'?query.request_id:''} initialKind={typeof query.kind==='string'?query.kind:''} initialStatus={typeof query.status==='string'?query.status:''} overviewQuery={query.overview==='1'?filtersFromSearchRecord(query)+'&overview=1'+(typeof query.alert==='string'?'&alert='+encodeURIComponent(query.alert):''):''}/>;
  const property = typeof query.property_id === 'string' && guestUuid.test(query.property_id) ? query.property_id : '';
  const params = new URLSearchParams();
  if (property) params.set('property_id', property);
  const initialData = await guestRequestList(op, params).catch((error: unknown) => {
    if (!(error instanceof RequestError)) console.error('guest_requests_initial_read_failed');
    return null;
  });
  return <GuestRequests initialData={initialData} displayName={op.actor.fullName || op.actor.displayName} accessTitle={op.title}
    initialId={typeof query.id === 'string' ? query.id : ''} initialPropertyId={property}/>;
}
