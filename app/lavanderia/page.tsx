import {requireChatGPTUser} from '../chatgpt-auth';
import {uniformesAccess} from '../../lib/uniformes-access';
import UniformesFrame from './uniformes-frame';
import './lavanderia.css';

export const dynamic = 'force-dynamic';
export const metadata = {title: 'Controle de Uniformes'};

export default async function LavanderiaPage({searchParams}: {searchParams: Promise<{aba?: string | string[]}>}) {
  const view = (await searchParams).aba === 'viagens' ? 'viagens' : 'entrada';
  const actor = await requireChatGPTUser(view === 'viagens' ? '/lavanderia?aba=viagens' : '/lavanderia');
  const access = await uniformesAccess(actor);
  if (!access) return (
    <section className="lavanderia-access">
      <h1>Controle de Uniformes</h1>
      <p>Peça à administração para liberar o Controle de Uniformes para sua conta na área Equipe.</p>
      <a href="/">Voltar à Visão Executiva</a>
    </section>
  );

  return <UniformesFrame view={view}/>;
}
