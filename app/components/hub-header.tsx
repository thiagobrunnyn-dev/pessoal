'use client';
import AdminMenu from './admin-menu';
import HubNavigation from './hub-navigation';
import PasswordSignOut from './password-sign-out';
import HelpVideoButton from './help-video';
import ThemeToggle from './theme-toggle';
import {CalendarDays} from 'lucide-react';

export default function HubHeader({displayName,accessTitle,regional,canManageAccess,passwordSession,logoutFirst=false,day}:{
 displayName:string;accessTitle:string;regional:boolean;canManageAccess:boolean;passwordSession:boolean;logoutFirst?:boolean;day?:string;
}){
 const desktopSignOut=passwordSession&&<div className="hub-desktop-signout"><PasswordSignOut iconOnly/></div>;
 return <header className="hub-compact-header no-print">
  <a className="hub-mobile-brand" href="/" aria-label="Mobíliza, visão geral" title="Mobíliza, visão geral"><img src="/icons/apple-touch-mobiliza-circuito-180.png" width={36} height={36} alt=""/><strong>Mobíliza</strong></a>
  <HubNavigation shortcutsOnly/>
  {day ? <time className="hub-top-context" dateTime={day}>
    <CalendarDays size={17} aria-hidden="true"/>
    <span>{new Date(day+'T12:00:00Z').toLocaleDateString('pt-BR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})}</span>
  </time> : null}
  <div className="hub-header-options">
   {logoutFirst&&desktopSignOut}
   <HelpVideoButton/>
   <ThemeToggle/>
   {!logoutFirst&&desktopSignOut}
   <AdminMenu compact canManageAccess={canManageAccess} canManageCatalog={!regional}/>
  </div>
  <HubNavigation displayName={displayName} accessTitle={accessTitle} regional={regional} canManageAccess={canManageAccess} passwordSession={passwordSession}/>
 </header>;
}
