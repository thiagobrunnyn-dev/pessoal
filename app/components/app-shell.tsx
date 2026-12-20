'use client';
import HubHeader from './hub-header';
import type {ReactNode} from 'react';
import '../hub.css';
import '../hub-theme.css';
import '../executive-system.css';
import '../panel-navigation.css';
import '../executive-console.css';
import '../system-console.css';
import '../housing-console.css';
import '../operations-console.css';

/**
 * Internal screens share the dashboard navigation, theme and actions.
 * The screen keeps its own markup; app/theme.css turns its old top bar into a slim title strip.
 * Routes use it through <AppFrame op={...}>, which fills these props from the signed-in operator.
 */
export default function AppShell({day, displayName, accessTitle, canManageAccess, passwordSession, regional, children}: {
  day: string;
  displayName: string;
  accessTitle: string;
  canManageAccess: boolean;
  passwordSession: boolean;
  regional: boolean;
  children: ReactNode;
}) {
  return (
    <div className="hub-workspace app-workspace executive-design">
      <HubHeader day={day} displayName={displayName} accessTitle={accessTitle} regional={regional} canManageAccess={canManageAccess} passwordSession={passwordSession} logoutFirst/>
      <div className="app-content">{children}</div>
    </div>
  );
}
