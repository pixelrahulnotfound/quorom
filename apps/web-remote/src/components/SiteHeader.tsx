import { useState } from 'react';
import { Link } from '../router';
import { ArrowRight, ChevronDown, Close, Menu, QuorumMark, Spark } from '../icons';

const NAV = [
  { label: 'Product', href: '/app' },
  { label: 'Docs', href: '/docs' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Security', href: '/security' },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);

  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link to="/" className="brand" aria-label="Quorum home">
          <QuorumMark size={30} />
          <span>Quorum</span>
        </Link>

        <nav className={`site-nav ${open ? 'is-open' : ''}`} aria-label="Main">
          {NAV.map((item) => (
            <Link key={item.href} to={item.href} onClick={() => setOpen(false)}>
              {item.label}
            </Link>
          ))}
          <Link to="/docs" className="nav-docs-mobile" onClick={() => setOpen(false)}>
            Docs
          </Link>
        </nav>

        <div className="header-actions">
          <Link to="/login" className="btn btn-text header-signin">
            Sign in
          </Link>
          <Link to="/login" className="btn btn-primary btn-sm">
            Install free
            <ArrowRight size={15} />
          </Link>
          <button
            type="button"
            className="icon-btn mobile-toggle"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <Close size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
    </header>
  );
}

export function AnnouncementBar() {
  const [open, setOpen] = useState(true);
  if (!open) return null;

  return (
    <div className="announcement">
      <div className="container announcement-inner">
        <span className="announcement-dot" aria-hidden />
        <span>
          Quorum is in open beta. Run the full review chain on the demo pull request.
        </span>
        <Link to="/app" className="announcement-link">
          Open the workspace <ArrowRight size={14} />
        </Link>
        <button
          type="button"
          className="announcement-close"
          onClick={() => setOpen(false)}
          aria-label="Dismiss announcement"
        >
          <Close size={16} />
        </button>
      </div>
    </div>
  );
}

export function MiniBrand({ small = false }: { small?: boolean }) {
  return (
    <span className={`mini-brand ${small ? 'is-small' : ''}`}>
      <QuorumMark size={small ? 22 : 26} />
      <span>Quorum</span>
    </span>
  );
}

export function PlanBadge() {
  return (
    <span className="plan-badge">
      <Spark size={13} />
      Beta
      <ChevronDown size={12} />
    </span>
  );
}
