'use client';
// Interactive pieces of the public home. Everything here works on the visitor's device only:
// no assistant answer or theme preference is sent anywhere.
import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {AirVent, ArrowRight, BedDouble, Building2, Cog, LogIn, MoreVertical, Moon, Sparkles, Sun, Trees, WashingMachine, X, Zap, type LucideIcon} from 'lucide-react';
import {HOME_THEME_KEY} from './public-home-theme';
import styles from './public-home.module.css';

const ASSISTANT_EVENT = 'mobiliza:assistente';
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const NAV_LINKS = [
  {href: '#mobiliza', label: 'A Mobíliza'},
  {href: '#solucoes', label: 'Soluções'},
  {href: '#como', label: 'Como trabalhamos'},
  {href: '#historia', label: 'Nossa história'},
];

/** The public site's theme is local to this page and never writes the panel's cookie. */
function HomeThemeSwitch() {
  const button = useRef<HTMLButtonElement>(null);
  const [night, setNight] = useState(false);
  useEffect(() => {
    const root = button.current?.closest<HTMLElement>('[data-home-root]');
    if (root) setNight(root.dataset.homeTheme === 'dark');
  }, []);

  function toggle() {
    const root = button.current?.closest<HTMLElement>('[data-home-root]');
    if (!root) return;
    const next = root.dataset.homeTheme !== 'dark';
    const theme = next ? 'dark' : 'light';
    root.dataset.homeTheme = theme;
    setNight(next);
    try {window.localStorage.setItem(HOME_THEME_KEY, theme);} catch {/* Still works for this visit. */}
  }

  return (
    <button type="button" ref={button} className={styles.homeThemeSwitch} onClick={toggle} aria-pressed={night} aria-label="Modo escuro">
      <Moon size={18} className={styles.homeMoon} aria-hidden="true"/>
      <Sun size={18} className={styles.homeSun} aria-hidden="true"/>
    </button>
  );
}

/** On mobile, the same three-dot menu keeps navigation and panel access available. */
export function HomeNav({signInHref}: {signInHref: string}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => { if (menu.current) menu.current.open = false; };
  return (
    <div className={styles.headerControls}>
      <nav className={styles.nav} aria-label="Navegação principal">
        {NAV_LINKS.map(link => <a key={link.href} href={link.href}>{link.label}</a>)}
      </nav>
      <a className={`${styles.btn} ${styles.btnSmall} ${styles.headerCta}`} href="#contato">
        Fale com a Mobíliza <ArrowRight size={17} strokeWidth={1.8} aria-hidden="true"/>
      </a>
      <HomeThemeSwitch/>
      <details ref={menu} className={styles.teamMenu} onKeyDown={event => {
        if (event.key === 'Escape' && menu.current?.open) {
          close();
          menu.current.querySelector('summary')?.focus();
        }
      }}>
        <summary aria-label="Mais opções" title="Mais opções"><MoreVertical size={20} aria-hidden="true"/></summary>
        <div className={styles.teamDropdown}>
          <div className={styles.mobileNavLinks}>
            {NAV_LINKS.map(link => <a key={link.href} href={link.href} onClick={close}>{link.label}</a>)}
            <a href="#contato" onClick={close}>Fale com a Mobíliza</a>
          </div>
          <a href={signInHref} target="_top"><LogIn size={16} aria-hidden="true"/> Entrar no painel</a>
        </div>
      </details>
    </div>
  );
}

/**
 * Reveals sections as they enter the screen. Content stays visible when JavaScript is off,
 * when the visitor asks for reduced motion, or when the observer never reports.
 */
export function HomeMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('[data-home-root]');
    if (!root || !('IntersectionObserver' in window) || reducedMotion()) return;
    const targets = [...root.querySelectorAll<HTMLElement>('[data-reveal]')];
    const show = (element: HTMLElement) => {
      element.dataset.shown = 'true';
    };
    let reported = false;
    const observer = new IntersectionObserver(entries => {
      reported = true;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        show(entry.target as HTMLElement);
        observer.unobserve(entry.target);
      }
    }, {rootMargin: '0px 0px -8% 0px', threshold: 0.08});
    root.dataset.motion = 'ready';
    targets.forEach(target => observer.observe(target));
    const safety = window.setTimeout(() => {
      if (!reported) targets.forEach(show);
    }, 3000);
    return () => {
      window.clearTimeout(safety);
      observer.disconnect();
      delete root.dataset.motion;
      targets.forEach(target => {
        delete target.dataset.shown;
      });
    };
  }, []);
  return null;
}

/** Optional looping clip over a hero panel. It plays muted, only on screen and never with reduced motion. */
export function PanelVideo({src, poster}: {src: string; poster: string}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    if (!element || !('IntersectionObserver' in window) || reducedMotion()) return;
    element.muted = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void element.play().catch(() => {/* The still image stays in place. */});
      else element.pause();
    }, {threshold: 0.2});
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <video ref={video} className={styles.panelVideo} src={src} poster={poster} muted loop playsInline preload="metadata" aria-hidden="true" tabIndex={-1}/>;
}

type Category = 'pessoas' | 'espacos';
const SOLUTIONS: {number: string; name: string; lines: [string, string]; detail: string; category: Category; icon: LucideIcon; featured?: boolean}[] = [
  {number: '01', name: 'Hospedagem corporativa', lines: ['Hospedagem', 'corporativa'], detail: 'Hospedagem para profissionais e equipes a trabalho.', category: 'pessoas', icon: BedDouble, featured: true},
  {number: '02', name: 'Lavanderia industrial', lines: ['Lavanderia', 'industrial'], detail: 'Lavagem de itens têxteis utilizados na operação.', category: 'pessoas', icon: WashingMachine},
  {number: '03', name: 'Manutenção predial', lines: ['Manutenção', 'predial'], detail: 'Cuidados com a manutenção de prédios e instalações.', category: 'espacos', icon: Building2},
  {number: '04', name: 'Áreas verdes', lines: ['Áreas', 'verdes'], detail: 'Conservação de jardins e áreas verdes.', category: 'espacos', icon: Trees},
  {number: '05', name: 'Climatização e refrigeração', lines: ['Climatização', 'e refrigeração'], detail: 'Manutenção de sistemas de climatização e refrigeração.', category: 'espacos', icon: AirVent},
  {number: '06', name: 'Serviços elétricos', lines: ['Serviços', 'elétricos'], detail: 'Serviços de manutenção elétrica em instalações.', category: 'espacos', icon: Zap},
  {number: '07', name: 'Manutenção de equipamentos', lines: ['Manutenção', 'de equipamentos'], detail: 'Manutenção de equipamentos utilizados na operação.', category: 'espacos', icon: Cog},
];
const FILTERS: {key: 'all' | Category; label: string}[] = [
  {key: 'all', label: 'Todas as soluções'},
  {key: 'pessoas', label: 'Apoio às equipes'},
  {key: 'espacos', label: 'Espaços e infraestrutura'},
];

/** Service cards with the two group filters. "Tenho interesse" leva ao contato comercial. */
export function SolutionsBoard() {
  const [filter, setFilter] = useState<'all' | Category>('all');
  return (
    <>
      <div className={styles.filters} role="group" aria-label="Filtrar soluções">
        {FILTERS.map(option => (
          <button key={option.key} type="button" className={filter === option.key ? styles.filterActive : undefined} aria-pressed={filter === option.key} onClick={() => setFilter(option.key)}>
            {option.label}
          </button>
        ))}
      </div>
      <div className={styles.cards} data-reveal>
        {SOLUTIONS.map((solution, index) => (
          <article key={solution.number} className={solution.featured ? `${styles.serviceCard} ${styles.featured}` : styles.serviceCard} hidden={filter !== 'all' && solution.category !== filter} style={{'--card-index': index} as CSSProperties}>
            <span className={styles.number}>{solution.number}</span>
            <div className={styles.lineIcon}><solution.icon size={36} strokeWidth={1.4} aria-hidden="true"/></div>
            <h3>{solution.lines[0]}<br/>{solution.lines[1]}</h3>
            <p>{solution.detail}</p>
            <a href="#contato" className={styles.cardContact} aria-label={`Tenho interesse: ${solution.name}`}>
              Tenho interesse <ArrowRight size={17} strokeWidth={1.8} aria-hidden="true"/>
            </a>
          </article>
        ))}
        <div className={`${styles.serviceCard} ${styles.question}`} style={{'--card-index': SOLUTIONS.length} as CSSProperties}>
          <p>Precisa de mais<br/>de um serviço?</p>
          <h3>Conte o que<br/>você precisa.</h3>
          <a href="#contato" className={styles.textLink}>Fale com a Mobíliza <ArrowRight size={17} strokeWidth={1.8} aria-hidden="true"/></a>
        </div>
      </div>
    </>
  );
}

const ASSISTANT_REPLIES = {
  hospedagem: 'A hospedagem corporativa atende profissionais e equipes a trabalho. Para preparar sua demanda, informe a cidade, a quantidade aproximada de pessoas e o período desejado.',
  lavanderia: 'A lavanderia industrial atende às necessidades têxteis da operação. Para preparar sua demanda, descreva os tipos de peças, o volume estimado e a frequência necessária.',
  manutencao: 'As frentes incluem manutenção predial, áreas verdes, climatização e refrigeração, serviços elétricos e manutenção de equipamentos. Conte qual estrutura precisa de atenção e em que local.',
  integradas: 'Você pode reunir hospedagem corporativa, lavanderia industrial e manutenção em uma mesma descrição. Para cada frente, informe o serviço desejado, local, período e detalhes relevantes. Para conversar sobre sua necessidade, use o WhatsApp comercial na seção de contato. A demonstração não envia nem executa nada.',
};
const ASSISTANT_OPTIONS: {key: keyof typeof ASSISTANT_REPLIES; label: string}[] = [
  {key: 'hospedagem', label: 'Hospedagem corporativa'},
  {key: 'lavanderia', label: 'Lavanderia industrial'},
  {key: 'manutencao', label: 'Manutenção e facilities'},
  {key: 'integradas', label: 'Soluções integradas'},
];

/** Opens the assistant demonstration from anywhere on the page. */
export function AssistantOpenButton() {
  return (
    <button type="button" className={styles.btn} onClick={() => window.dispatchEvent(new Event(ASSISTANT_EVENT))}>
      Experimente a demonstração <ArrowRight size={17} strokeWidth={1.8} aria-hidden="true"/>
    </button>
  );
}

/** Assistant demonstration: fixed answers, no AI and no data leaving the page. */
export function AssistantDemo() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [reply, setReply] = useState('');
  const close = () => dialog.current?.close();
  useEffect(() => {
    const open = () => {
      const element = dialog.current;
      if (element && !element.open) element.showModal();
    };
    window.addEventListener(ASSISTANT_EVENT, open);
    return () => window.removeEventListener(ASSISTANT_EVENT, open);
  }, []);
  return (
    <>
      <button type="button" className={styles.assistantTrigger} aria-haspopup="dialog" onClick={() => window.dispatchEvent(new Event(ASSISTANT_EVENT))}>
        <Sparkles size={15} aria-hidden="true"/> <span>Assistente virtual</span> <b>24h*</b>
      </button>
      <dialog ref={dialog} className={styles.assistant} aria-label="Jarvis, assistente Mobíliza (demonstração)" onClick={event => {
        if (event.target === dialog.current) close();
      }}>
        <div className={styles.dialogTop}>
          <div>
            <p><Sparkles size={15} aria-hidden="true"/> Jarvis · Assistente Mobíliza</p>
            <small>Demonstração de apoio às soluções integradas</small>
          </div>
          <button type="button" aria-label="Fechar assistente" onClick={close}><X size={20} aria-hidden="true"/></button>
        </div>
        <div className={styles.dialogBody}>
          <p>Olá! Explore as soluções da Mobíliza e veja quais informações ajudam a descrever sua necessidade.</p>
          <div className={styles.assistantOptions}>
            {ASSISTANT_OPTIONS.map(option => <button key={option.key} type="button" aria-pressed={reply === ASSISTANT_REPLIES[option.key]} onClick={() => setReply(ASSISTANT_REPLIES[option.key])}>{option.label}</button>)}
          </div>
          <p className={styles.chatResponse} aria-live="polite">{reply}</p>
          <a href="#contato" className={styles.chatContact} onClick={close}>Ir para o contato comercial <ArrowRight size={17} strokeWidth={1.8} aria-hidden="true"/></a>
          <small>*Demonstração com respostas pré-definidas. Sem IA conectada, sistemas integrados, atendimento real ou envio de dados. A proposta de disponibilidade 24h depende de implementação.</small>
        </div>
      </dialog>
    </>
  );
}
