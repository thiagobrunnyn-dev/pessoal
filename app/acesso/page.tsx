import {requireChatGPTUser} from '../chatgpt-auth';
import {redirect} from 'next/navigation';
import {isLodgingClientActor} from '../../lib/lodging-client-access';
import MemberAccess from '../member-access';
export const dynamic='force-dynamic';
export default async function Page(){
  const actor = await requireChatGPTUser('/acesso');
  if (await isLodgingClientActor(actor)) redirect('/hospedagem/cliente');
  return <MemberAccess/>;
}
