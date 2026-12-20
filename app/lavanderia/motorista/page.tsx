import {env} from 'cloudflare:workers';
import {requireChatGPTUser} from '../../chatgpt-auth';
import {uniformesAccess} from '../../../lib/uniformes-access';
import {forwardUniformes, uniformesBridgeOptions} from '../../../lib/uniformes-bridge';
import UniformesFrame from '../uniformes-frame';
import '../lavanderia.css';

export const dynamic = 'force-dynamic';
export const metadata = {title: 'Motorista da Lavanderia'};

export default async function MotoristaPage() {
  const actor = await requireChatGPTUser('/lavanderia/motorista');
  const access = await uniformesAccess(actor, 'driver');
  const response = access && await forwardUniformes(
    new Request('https://mobiliza.example.invalid/lavanderia/controle/motorista/entrada', {method: 'HEAD'}),
    'motorista/entrada',
    uniformesBridgeOptions(env, access),
  );
  if (response?.status === 200) return <UniformesFrame view="motorista"/>;

  return (
    <section className="lavanderia-access">
      <h1>Painel do motorista</h1>
      <p>{!response || response.status === 403
        ? 'Peça à administração para vincular sua conta de motorista à Lavanderia.'
        : 'A Lavanderia não conseguiu confirmar o acesso. Atualize a página para tentar novamente.'}</p>
      <a href="/lavanderia?aba=viagens">Voltar à Lavanderia</a>
    </section>
  );
}
