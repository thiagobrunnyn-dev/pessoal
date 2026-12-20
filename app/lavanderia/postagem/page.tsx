import {requireChatGPTUser} from '../../chatgpt-auth';
import {uniformesAccess} from '../../../lib/uniformes-access';
import UniformesFrame from '../uniformes-frame';

export const dynamic='force-dynamic';
export const metadata={title:'Postagem e recebimento de uniformes'};

export default async function PostagemPage({searchParams}: {searchParams:Promise<{p?:string; pacote?:string}>}) {
  const {p,pacote}=await searchParams;
  const point=typeof p==='string' && /^[a-f0-9-]{36}$/i.test(p) ? p : '';
  const packageId=typeof pacote==='string' && /^[A-Za-z0-9-]{4,64}$/.test(pacote) ? pacote : '';
  const target=new URLSearchParams(point ? {p:point} : packageId ? {pacote:packageId} : {});
  const returnTo='/lavanderia/postagem'+(target.size ? '?'+target.toString() : '');
  const user=await requireChatGPTUser(returnTo);
  if (!await uniformesAccess(user,'collaborator')) {
    return <section className="lavanderia-access">
      <h1>Postagem de uniformes</h1>
      <p>Use a conta do Mobíliza vinculada ao seu cadastro no ponto de coleta.</p>
    </section>;
  }
  const fragment=point ? '#point='+encodeURIComponent(point) : packageId ? '#package='+encodeURIComponent(packageId) : '';
  return <UniformesFrame view="postagem" fragment={fragment}/>;
}
