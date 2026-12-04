import type {Metadata} from 'next';
import {env} from 'cloudflare:workers';
import {redirect} from 'next/navigation';
import {chatGPTSignInPath, safeRelativeReturnPath} from '../chatgpt-auth';
import PasswordSignInForm from './password-sign-in-form';
import './login.css';

export const metadata: Metadata = {title: 'Entrar no painel'};
export const dynamic = 'force-dynamic';

export default async function Page({searchParams}: {searchParams: Promise<{return_to?: string | string[]}>}) {
  const {return_to: returnTo} = await searchParams;
  const destination = safeRelativeReturnPath(typeof returnTo === 'string' ? returnTo : '/');
  if (env.MOBILIZA_SUPABASE_AUTH !== '1') redirect(chatGPTSignInPath(destination));

  return <main className="mobiliza-login">
    <aside className="ml-story" aria-label="Mobíliza Facilities">
      <a className="ml-brand" href="/" aria-label="Mobíliza Facilities, página inicial">
        <img src="/company-logos/mobiliza.png" alt="" width={86} height={86}/>
        <span className="ml-word">MOBÍLIZA<small>FACILITIES</small></span>
      </a>
      <div className="ml-hero">
        <div className="ml-eyebrow">CONTROLE &amp; GESTÃO</div>
        <p className="ml-slogan">Operação integrada<br/><span>Gestão presente</span></p>
        <p className="ml-description">Pessoas, imóveis e serviços.<br/>Uma visão integrada da sua operação.</p>
        <div className="ml-rule" aria-hidden="true"/>
      </div>
      <p className="ml-foot">MOBÍLIZA FACILITIES · PAINEL OPERACIONAL</p>
    </aside>
    <section className="ml-access" aria-labelledby="access-title">
      <div className="ml-box">
        <a className="ml-brand ml-mini" href="/" aria-label="Mobíliza Facilities, página inicial">
          <img src="/company-logos/mobiliza.png" alt="" width={72} height={72}/>
          <span className="ml-word">MOBÍLIZA<small>FACILITIES</small></span>
        </a>
        <div className="ml-section">SEU ESPAÇO DE GESTÃO</div>
        <h1 id="access-title">Bem-vindo de volta.</h1>
        <p className="ml-intro">Entre com o e-mail e a senha da sua conta Mobíliza.</p>
        <PasswordSignInForm returnTo={destination}/>
        <p className="ml-private">Acesso exclusivo a contas autorizadas.</p>
        <a className="ml-back" href="/">Voltar à página inicial</a>
      </div>
    </section>
  </main>;
}
