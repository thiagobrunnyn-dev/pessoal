import {requireChatGPTUser} from '../../chatgpt-auth';
import LodgingClientPanel from '../../components/lodging-client-panel';

export const dynamic = 'force-dynamic';
export const metadata = {title: 'Hospedagem por obra'};

export default async function LodgingClientPage() {
  await requireChatGPTUser('/hospedagem/cliente');
  return <LodgingClientPanel/>;
}
