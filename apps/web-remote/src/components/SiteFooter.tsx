import { Link } from '../router';
import { FOOTER_COLUMNS } from '../content';
import { QuorumMark } from '../icons';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div className="footer-brand">
          <Link to="/" className="brand">
            <QuorumMark size={30} />
            <span>Quorum</span>
          </Link>
          <p>Code review that follows the chain of command.</p>
          <span className="footer-note">Apache-2.0 · self-hosted prototype</span>
        </div>

        {FOOTER_COLUMNS.map((column) => (
          <div key={column.title} className="footer-column">
            <h4>{column.title}</h4>
            <ul>
              {column.links.map((link) => (
                <li key={`${column.title}-${link.label}`}>
                  {link.href.startsWith('http') || link.href.startsWith('mailto') ? (
                    <a href={link.href}>{link.label}</a>
                  ) : (
                    <Link to={link.href}>{link.label}</Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="container footer-bottom">
        <span>© 2026 Quorum</span>
        <div className="footer-bottom-links">
          <Link to="/security">Security</Link>
          <Link to="/security#privacy">Privacy</Link>
          <Link to="/security#terms">Terms</Link>
          <a href="https://github.com/pixelrahulnotfound/quorom">GitHub</a>
        </div>
      </div>
    </footer>
  );
}
