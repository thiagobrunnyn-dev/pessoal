'use client';
import {createContext,useContext,useEffect,useRef,type ReactNode} from 'react';
import {usePathname} from 'next/navigation';
import {AdminMenuLinks} from './admin-menu';
import PasswordSignOut from './password-sign-out';
import {LayoutDashboard,House,Wrench,FolderOpen,Shirt,Menu,ChevronDown,CalendarCheck,ClipboardList,MessageCircle,BedDouble} from 'lucide-react';

/** Menu entry that stands for each screen: detail screens light up the entry of their list. */
const MENU_ALIAS:Record<string,string>={'/equipamentos':'/centrais','/pessoas':'/cadastros','/hospedes':'/cadastros','/prestadores':'/cadastros','/veiculos':'/cadastros','/arquivados':'/cadastros'};
export function menuTarget(pathname:string){if(!pathname||pathname==='/')return '/';const first='/'+pathname.split('/')[1];return MENU_ALIAS[first]||first;}
const PROPERTY_PAGES=['/imoveis','/mobilizacoes','/entregas','/gestao-a-vista'],SERVICE_PAGES=['/centrais','/ordens','/limpeza','/servicos-laudos'];
const CurrentTarget=createContext('/');
/** Link to a screen of the panel; it marks itself when that screen is the one open. */
function NavLink({href,className,children}:{href:string;className?:string;children:ReactNode}){const active=useContext(CurrentTarget)===href;return <a href={href} className={[className,active&&'hub-nav-current'].filter(Boolean).join(' ')||undefined} aria-current={active?'page':undefined}>{children}</a>;}
function Links(){
 const current=useContext(CurrentTarget);
 return <nav aria-label="Áreas do painel" className="hub-navigation-links">
  <span className="hub-nav-group">Operação</span>
  <NavLink href="/"><LayoutDashboard size={19}/>Visão Executiva</NavLink>
  <NavLink href="/hoje"><CalendarCheck size={19}/>Tarefas de hoje</NavLink>
  <details open={PROPERTY_PAGES.includes(current)}>
   <summary><House size={19}/><span>Imóveis</span><ChevronDown size={16}/></summary>
   <div>
    <NavLink href="/imoveis">Fichas e endereços</NavLink>
    <a href="/imoveis?new=property">Cadastrar imóvel</a>
    <a href="/ocupacao?intent=guest">Cadastrar hóspede</a>
    <a href="/mobilizacoes?new=1">Nova mobilização</a>
    <NavLink href="/mobilizacoes">Consultar mobilizações</NavLink>
    <NavLink href="/entregas">Entrega e devolução</NavLink>
    <NavLink href="/gestao-a-vista">Gestão à Vista · PDFs do mural</NavLink>
   </div>
  </details>
  <NavLink href="/ocupacao"><BedDouble size={19}/>Ocupação</NavLink>
  <details open={SERVICE_PAGES.includes(current)}>
   <summary><Wrench size={19}/><span>Serviços</span><ChevronDown size={16}/></summary>
   <div>
    <NavLink href="/centrais">Centrais de ar</NavLink>
    <NavLink href="/ordens">Manutenção geral</NavLink>
    <NavLink href="/limpeza">Limpeza de imóveis</NavLink>
    <NavLink href="/servicos-laudos">Serviços e laudos</NavLink>
   </div>
  </details>
  <NavLink href="/lavanderia"><Shirt size={19}/>Lavanderia</NavLink>
  <span className="hub-nav-group">Atendimento</span>
  <NavLink href="/solicitacoes"><ClipboardList size={19}/>Solicitações</NavLink>
  <NavLink href="/whatsapp"><MessageCircle size={19}/>Central do WhatsApp</NavLink>
  <span className="hub-nav-group">Gestão</span>
  <NavLink href="/cadastros"><FolderOpen size={19}/>Cadastros</NavLink>
 </nav>;
}
type OperatorMenu = {displayName:string;accessTitle:string;regional:boolean;canManageAccess:boolean;passwordSession:boolean};

export default function HubNavigation(props:OperatorMenu | {shortcutsOnly:true}){
 const path=usePathname()||'/';
 return <CurrentTarget.Provider value={menuTarget(path)}>
 {'shortcutsOnly' in props ?
 <nav className="executive-tabs" aria-label="Atalhos do painel">
  <NavLink href="/">Painel</NavLink>
  <NavLink href="/imoveis">Imóveis</NavLink>
  <NavLink href="/ocupacao">Ocupação</NavLink>
  <NavLink href="/solicitacoes">Solicitações</NavLink>
  <NavLink href="/whatsapp">WhatsApp</NavLink>
  <NavLink href="/lavanderia">Lavanderia</NavLink>
 </nav>
 : <PanelMenu {...props} path={path}/>}
 </CurrentTarget.Provider>;
}

function PanelMenu({displayName,accessTitle,regional,canManageAccess,passwordSession,path}:OperatorMenu & {path:string}){
 const mobile=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{const close=()=>{if(mobile.current)mobile.current.open=false;};const outside=(e:PointerEvent)=>{if(mobile.current&&!mobile.current.contains(e.target as Node))close();};const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&mobile.current?.open){close();mobile.current.querySelector('summary')?.focus();}};document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);window.addEventListener('pageshow',close);return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);window.removeEventListener('pageshow',close);};},[]);
 return <details ref={mobile} className="hub-mobile-navigation no-print"><summary aria-label="Menu do painel" title="Menu do painel"><Menu size={21} aria-hidden="true"/></summary><div className="hub-mobile-menu" onClick={event=>{if((event.target as Element).closest('a')&&mobile.current)mobile.current.open=false;}}><div className="hub-mobile-user"><strong>{displayName}</strong><small>{accessTitle}{regional?' · Pará':''}</small></div><Links/><nav className="hub-navigation-links hub-mobile-admin" aria-label="Opções administrativas"><AdminMenuLinks compact currentPath={path} canManageAccess={canManageAccess} canManageCatalog={!regional}/></nav>{passwordSession&&<div className="hub-mobile-signout"><PasswordSignOut/></div>}</div></details>;
}
