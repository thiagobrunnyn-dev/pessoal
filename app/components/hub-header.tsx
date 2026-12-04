'use client';
import AdminMenu from './admin-menu';
import HubNavigation from './hub-navigation';
import PasswordSignOut from './password-sign-out';
import HelpVideoButton from './help-video';
import ThemeToggle from './theme-toggle';

export default function HubHeader({displayName,accessTitle,regional,canManageAccess,passwordSession,logoutFirst=false}:{
 displayName:string;accessTitle:string;regional:boolean;canManageAccess:boolean;passwordSession:boolean;logoutFirst?:boolean;
}){
 const desktopSignOut=passwordSession&&<div className="hub-desktop-signout"><PasswordSignOut/></div>;
 return <header className="hub-compact-header no-print">
  <a className="hub-mobile-brand" href="/" aria-label="MOBILIZA GESTÃO, visão geral"><img src="/icons/apple-touch-mobiliza-circuito-180.png" width={36} height={36} alt=""/><span>MOBILIZA GESTÃO</span></a>
  <div className="hub-header-options">
   <span className="hub-header-label">Mobiliza Facilities</span>
   {logoutFirst&&desktopSignOut}
   <HelpVideoButton/>
   <ThemeToggle/>
   {!logoutFirst&&desktopSignOut}
   <AdminMenu compact canManageAccess={canManageAccess} canManageCatalog={!regional}/>
  </div>
  <HubNavigation displayName={displayName} accessTitle={accessTitle} regional={regional} canManageAccess={canManageAccess} passwordSession={passwordSession}/>
 </header>;
}
