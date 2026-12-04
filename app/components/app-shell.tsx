'use client';
import HubHeader from './hub-header';
import type {ReactNode} from 'react';
import '../hub.css';
import '../hub-theme.css';
import '../executive-system.css';

/**
 * Frame shared by the internal screens: the dashboard sidebar and header around the screen.
 * The screen keeps its own markup; app/theme.css turns its old top bar into a slim title strip.
 * Routes use it through <AppFrame op={...}>, which fills these props from the signed-in operator.
 */
export default function AppShell({displayName, accessTitle, canManageAccess, passwordSession, regional, children}: {
  displayName: string;
  accessTitle: string;
  canManageAccess: boolean;
  passwordSession: boolean;
  regional: boolean;
  children: ReactNode;
}) {
  return (
    <div className="hub-workspace app-workspace executive-design">
      <HubHeader displayName={displayName} accessTitle={accessTitle} regional={regional} canManageAccess={canManageAccess} passwordSession={passwordSession} logoutFirst/>
      <div className="app-content">{children}</div>
    </div>
  );
}
