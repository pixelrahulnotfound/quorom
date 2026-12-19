import { useState } from 'react';
import type { FormEvent } from 'react';
import { MarketingLayout } from '../components/MarketingLayout';
import { navigate, Link } from '../router';
import { getTenant, setTenant } from '../api';
import { ArrowRight, Check, QuorumMark, Shield } from '../icons';

export function LoginPage() {
  const [workspace, setWorkspace] = useState(getTenant());
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = workspace.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    if (value.length < 2) {
      setError('Use at least two characters.');
      return;
    }
    setTenant(value);
    navigate('/app');
  }

  return (
    <MarketingLayout>
      <div className="container auth-layout">
        <div className="auth-copy">
          <span className="eyebrow eyebrow-accent">WORKSPACE ACCESS</span>
          <h1>Sign in to the review workspace.</h1>
          <p>
            The local remote runs with developer auth. A workspace id is enough to open an isolated
            tenant. The seeded demo lives in <code>demo-cloud</code>.
          </p>
          <ul className="auth-points">
            <li>
              <Check size={15} /> No GitHub App or model key needed for the demo
            </li>
            <li>
              <Check size={15} /> Runs, policy, settings, and metrics are scoped to the workspace
            </li>
            <li>
              <Check size={15} /> Switch workspaces at any time from the sidebar
            </li>
          </ul>
          <div className="auth-note">
            <Shield size={16} />
            <span>
              This is developer sign-in, not SSO. Production deployments replace it with OIDC and
              scoped API keys.
            </span>
          </div>
        </div>

        <form className="auth-card" onSubmit={submit}>
          <div className="auth-card-head">
            <QuorumMark size={34} />
            <div>
              <strong>Quorum</strong>
              <span>Developer sign-in</span>
            </div>
          </div>

          <label className="field">
            <span className="field-label">Workspace id</span>
            <span className="field-hint">Lowercase letters, numbers, and hyphens.</span>
            <input
              value={workspace}
              onChange={(event) => {
                setWorkspace(event.target.value);
                setError(null);
              }}
              placeholder="demo-cloud"
              autoComplete="off"
              spellCheck={false}
            />
          </label>

          {error ? <p className="form-error">{error}</p> : null}

          <button type="submit" className="btn btn-primary btn-block btn-lg">
            Continue to workspace <ArrowRight size={16} />
          </button>

          <button
            type="button"
            className="btn btn-dark btn-block"
            onClick={() => {
              setTenant('demo-cloud');
              navigate('/app');
            }}
          >
            Use the seeded demo
          </button>

          <p className="auth-foot">
            By continuing you agree to the <Link to="/security#terms">terms</Link> and{' '}
            <Link to="/security#privacy">privacy note</Link>.
          </p>
        </form>
      </div>
    </MarketingLayout>
  );
}
