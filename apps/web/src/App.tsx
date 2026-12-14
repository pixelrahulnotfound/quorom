import { usePath } from './router';
import { MarketingLayout } from './components/MarketingLayout';
import { LandingPage } from './pages/Landing';
import { DocsPage } from './pages/Docs';
import { PricingPage } from './pages/Pricing';
import { SecurityPage } from './pages/Security';
import { LoginPage } from './pages/Login';
import { OnboardingPage } from './pages/Onboarding';
import { OverviewPage } from './pages/app/Overview';
import { ReviewsPage } from './pages/app/Reviews';
import { ReviewDetailPage } from './pages/app/ReviewDetail';
import { PoliciesPage } from './pages/app/Policies';
import { SettingsPage } from './pages/app/Settings';
import { MetricsPage } from './pages/app/Metrics';
import { IntegrationsPage } from './pages/app/Integrations';
import { Link } from './router';
import { ArrowRight } from './icons';

function NotFoundPage() {
  return (
    <MarketingLayout>
      <div className="container not-found">
        <span className="eyebrow">404</span>
        <h1>That page is not in the chain.</h1>
        <p>The link may be old, or the review may have been cleared with the workspace.</p>
        <div className="not-found-actions">
          <Link to="/" className="btn btn-primary">
            Back home <ArrowRight size={15} />
          </Link>
          <Link to="/app" className="btn btn-ghost">
            Open workspace
          </Link>
        </div>
      </div>
    </MarketingLayout>
  );
}

export default function App() {
  const path = usePath().replace(/\/+$/, '') || '/';

  if (path === '/') return <LandingPage />;
  if (path === '/docs') return <DocsPage />;
  if (path === '/pricing') return <PricingPage />;
  if (path === '/security') return <SecurityPage />;
  if (path === '/login') return <LoginPage />;
  if (path === '/onboarding') return <OnboardingPage />;

  if (path === '/app') return <OverviewPage />;
  if (path === '/app/reviews') return <ReviewsPage />;
  if (path.startsWith('/app/reviews/')) return <ReviewDetailPage />;
  if (path === '/app/policies') return <PoliciesPage />;
  if (path === '/app/settings') return <SettingsPage />;
  if (path === '/app/metrics') return <MetricsPage />;
  if (path === '/app/integrations') return <IntegrationsPage />;

  return <NotFoundPage />;
}
