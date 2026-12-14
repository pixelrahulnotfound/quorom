import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, navigate, usePath } from '../../router';
import { getSession, getTenant, logout } from '../../api';
import { useApi } from '../../hooks';
import {
  ArrowUpRight,
  Book,
  Close,
  Gauge,
  Home,
  ListIcon,
  Menu,
  Plug,
  QuorumMark,
  Settings,
  Sliders,
} from '../../icons';

const NAV = [
  { label: 'Overview', href: '/app', icon: Home, match: (path: string) => path === '/app' },
  { label: 'Reviews', href: '/app/reviews', icon: ListIcon, match: (path: string) => path.startsWith('/app/reviews') },
  { label: 'Policies', href: '/app/policies', icon: Sliders, match: (path: string) => path.startsWith('/app/policies') },
  { label: 'Integrations', href: '/app/integrations', icon: Plug, match: (path: string) => path.startsWith('/app/integrations') },
  { label: 'Metrics', href: '/app/metrics', icon: Gauge, match: (path: string) => path.startsWith('/app/metrics') },
  { label: 'Settings', href: '/app/settings', icon: Settings, match: (path: string) => path.startsWith('/app/settings') },
];

function titleFor(path: string): string {
  if (path === '/app') return 'Overview';
  if (path.startsWith('/app/reviews/')) return 'Review detail';
  if (path.startsWith('/app/reviews')) return 'Reviews';
  if (path.startsWith('/app/policies')) return 'Policies';
  if (path.startsWith('/app/integrations')) return 'Integrations';
  if (path.startsWith('/app/metrics')) return 'Metrics';
  if (path.startsWith('/app/settings')) return 'Settings';
  return 'Workspace';
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePath();
  const fallbackTenant = getTenant();
  const sessionApi = useApi(() => getSession(), []);
  const session = sessionApi.data;
  const activeWorkspace = session?.workspaces?.find((entry) => entry.tenantId === session.tenantId);
  const tenant = activeWorkspace?.name ?? fallbackTenant;
  const initials = (session?.user?.name || session?.user?.email || tenant).slice(0, 2).toUpperCase();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!session) return;
    if (!session.authenticated) navigate('/login', { replace: true });
    else if (!session.tenantId) navigate('/onboarding', { replace: true });
  }, [session]);

  async function signOut() {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
      navigate('/login');
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? 'is-open' : ''}`}>
        <div className="sidebar-head">
          <Link to="/" className="brand brand-sm">
            <QuorumMark size={26} />
            <span>Quorum</span>
          </Link>
          <button
            type="button"
            className="icon-btn sidebar-close"
            onClick={() => setMenuOpen(false)}
            aria-label="Close navigation"
          >
            <Close size={18} />
          </button>
        </div>

        <Link to="/login" className="workspace-card">
          <span className="workspace-avatar">{tenant.slice(0, 1).toUpperCase()}</span>
          <span className="workspace-copy">
            <strong>{tenant}</strong>
            <em>{activeWorkspace ? `${activeWorkspace.plan} plan` : 'Workspace'}</em>
          </span>
          <ArrowUpRight size={15} />
        </Link>

        <nav className="sidebar-nav" aria-label="Workspace">
          <span className="sidebar-label">Workspace</span>
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = item.match(path);
            return (
              <Link
                key={item.href}
                to={item.href}
                className={`sidebar-link ${active ? 'is-active' : ''}`}
                onClick={() => setMenuOpen(false)}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <Link to="/docs" className="sidebar-link">
            <Book size={17} />
            <span>Documentation</span>
          </Link>
          <Link to="/login" className="sidebar-link">
            <ArrowUpRight size={17} />
            <span>Switch workspace</span>
          </Link>
          {session?.authenticated ? (
            <button
              type="button"
              className="sidebar-link"
              onClick={() => void signOut()}
              disabled={signingOut}
            >
              <ArrowUpRight size={17} />
              <span>{signingOut ? 'Signing out' : 'Sign out'}</span>
            </button>
          ) : null}
          <div className="sidebar-env">
            <span className="live-dot" aria-hidden />
            {session?.authenticated ? 'signed in' : 'dev auth enabled'}
          </div>
        </div>
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <button
            type="button"
            className="icon-btn topbar-menu"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={20} />
          </button>
          <div className="topbar-title">
            <span>Workspace</span>
            <strong>{titleFor(path)}</strong>
          </div>
          <div className="topbar-actions">
            <Link to="/docs" className="btn btn-text btn-sm topbar-docs">
              Docs
            </Link>
            <span className="topbar-tenant">
              <span className="live-dot" aria-hidden />
              {tenant}
            </span>
            <span className="avatar">{initials}</span>
          </div>
        </header>
        <div className="app-content">{children}</div>
      </div>

      {menuOpen ? <button type="button" className="sidebar-scrim" onClick={() => setMenuOpen(false)} aria-label="Close navigation" /> : null}
    </div>
  );
}
