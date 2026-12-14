import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { MarketingLayout } from '../components/MarketingLayout';
import { Field } from '../components/app/ui';
import { createWorkspace, getSession, setTenant } from '../api';
import { useApi } from '../hooks';
import { Link, navigate } from '../router';
import { ArrowRight, QuorumMark } from '../icons';

function slugFor(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').replace(/-+/g, '-').slice(0, 50);
}

export function OnboardingPage() {
  const sessionApi = useApi(() => getSession(), []);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const session = sessionApi.data;
    if (!session?.authenticated) return;
    if (session.tenantId) {
      navigate('/app/integrations', { replace: true });
      return;
    }
    const defaultName = session.user?.name?.trim() || session.user?.email?.split('@')[0] || '';
    if (defaultName) {
      setName((current) => current || `${defaultName}'s workspace`);
      setSlug((current) => current || slugFor(defaultName));
    }
  }, [sessionApi.data]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await createWorkspace({ name: name.trim(), slug: slugFor(slug) });
      setTenant(created.tenantId);
      navigate('/app/integrations', { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create the workspace.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <MarketingLayout>
      <div className="container auth-layout">
        <div className="auth-copy">
          <span className="eyebrow eyebrow-accent">FIRST STEP</span>
          <h1>Create your workspace.</h1>
          <p>Choose a team name, then install the GitHub App on only the repositories you want reviewed.</p>
        </div>
        <div className="auth-card">
          <div className="auth-card-head">
            <QuorumMark size={34} />
            <div><strong>New workspace</strong><span>One minute to set up</span></div>
          </div>
          {sessionApi.loading ? <p className="form-hint">Checking your sign-in…</p> : null}
          {sessionApi.error ? <p className="form-error">{sessionApi.error}</p> : null}
          {!sessionApi.loading && !sessionApi.data?.authenticated ? (
            <Link to="/login" className="btn btn-primary btn-block">Sign in to continue <ArrowRight size={15} /></Link>
          ) : null}
          {sessionApi.data?.authenticated && !sessionApi.data.tenantId ? (
            <form className="stack-form" onSubmit={(event) => void submit(event)}>
              <Field label="Workspace name">
                <input value={name} onChange={(event) => { setName(event.target.value); if (!slug) setSlug(slugFor(event.target.value)); }} required maxLength={120} />
              </Field>
              <Field label="Workspace URL" hint="Lowercase letters, numbers, and dashes">
                <input value={slug} onChange={(event) => setSlug(slugFor(event.target.value))} required minLength={2} maxLength={50} />
              </Field>
              {error ? <p className="form-error">{error}</p> : null}
              <button type="submit" className="btn btn-primary btn-block" disabled={busy || !slugFor(slug)}>
                {busy ? 'Creating workspace' : 'Create workspace'} <ArrowRight size={15} />
              </button>
            </form>
          ) : null}
        </div>
      </div>
    </MarketingLayout>
  );
}
