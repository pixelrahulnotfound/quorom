import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { MarketingLayout } from '../components/MarketingLayout';
import { Link, navigate } from '../router';
import { useApi } from '../hooks';
import { API_URL, devLogin, getAuthConfig, getSession, setTenant } from '../api';
import { ArrowRight, Check, QuorumMark, Shield } from '../icons';

export function LoginPage() {
  const configApi = useApi(() => getAuthConfig(), []);
  const sessionApi = useApi(() => getSession(), []);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (sessionApi.data?.authenticated) navigate(sessionApi.data.tenantId ? '/app' : '/onboarding', { replace: true });
  }, [sessionApi.data]);

  const config = configApi.data;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const value = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
      setError('Enter a valid email address.');
      return;
    }
    setBusy(true);
    try {
      const result = await devLogin({ email: value });
      if (result.tenantId) {
        setTenant(result.tenantId);
        navigate('/app', { replace: true });
      } else {
        navigate('/onboarding', { replace: true });
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <MarketingLayout>
      <div className="container auth-layout">
        <div className="auth-copy">
          <span className="eyebrow eyebrow-accent">WORKSPACE ACCESS</span>
          <h1>Sign in to review pull requests.</h1>
          <p>
            Connect GitHub, install the Quorum App on the repositories you choose, and every pull
            request gets a check run, inline findings, and a summary review.
          </p>
          <ul className="auth-points">
            <li>
              <Check size={15} /> Deterministic checks run before the model is consulted
            </li>
            <li>
              <Check size={15} /> Runs, policy, settings, and billing are scoped to your workspace
            </li>
            <li>
              <Check size={15} /> Your source stays in your repositories; only diffs are reviewed
            </li>
          </ul>
          <div className="auth-note">
            <Shield size={16} />
            <span>
              Sessions are HttpOnly cookies. API keys remain available for CI with scoped,
              revocable tokens.
            </span>
          </div>
        </div>

        <div className="auth-card">
          <div className="auth-card-head">
            <QuorumMark size={34} />
            <div>
              <strong>Quorum</strong>
              <span>{config?.githubOAuth ? 'Continue with GitHub' : 'Workspace sign-in'}</span>
            </div>
          </div>

          {configApi.error ? <p className="form-error">{configApi.error}</p> : null}

          {config?.githubOAuth ? (
            <a
              className="btn btn-primary btn-block btn-lg"
              href={`${API_URL}/v1/auth/github/start?redirect=${encodeURIComponent('/app')}`}
            >
              Continue with GitHub <ArrowRight size={16} />
            </a>
          ) : null}

          {config?.devAuth ? (
            <form className="stack-form" onSubmit={submit}>
              {config.githubOAuth ? (
                <p className="form-hint">Or use developer sign-in while GitHub OAuth is not configured.</p>
              ) : null}
              <label className="field">
                <span className="field-label">Email</span>
                <span className="field-hint">Creates a workspace if you do not belong to one yet.</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setError(null);
                  }}
                  placeholder="you@company.com"
                  autoComplete="email"
                />
              </label>

              {error ? <p className="form-error">{error}</p> : null}

              <button type="submit" className="btn btn-dark btn-block" disabled={busy}>
                {busy ? 'Signing in' : 'Continue with email'} <ArrowRight size={16} />
              </button>
            </form>
          ) : null}

          {!config?.githubOAuth && !config?.devAuth && !configApi.error ? (
            <p className="form-error">Sign-in is not configured on this deployment.</p>
          ) : null}

          <p className="auth-foot">
            By continuing you agree to the <Link to="/security#terms">terms</Link> and{' '}
            <Link to="/security#privacy">privacy note</Link>.
          </p>
        </div>
      </div>
    </MarketingLayout>
  );
}
