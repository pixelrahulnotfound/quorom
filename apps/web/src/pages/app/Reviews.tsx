import { useMemo, useState } from 'react';
import { AppShell } from '../../components/app/AppShell';
import { ErrorState, Loading, PageHeader } from '../../components/app/ui';
import { RunTable } from '../../components/RunTable';
import { useApi } from '../../hooks';
import { getRuns } from '../../api';
import { Link } from '../../router';
import { ArrowRight, Refresh, Search } from '../../icons';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'succeeded', label: 'Succeeded' },
  { value: 'failed', label: 'Failed' },
  { value: 'running', label: 'Running' },
  { value: 'queued', label: 'Queued' },
  { value: 'canceled', label: 'Canceled' },
];

export function ReviewsPage() {
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const runsApi = useApi(
    () => getRuns({ limit: 100, ...(status === 'all' ? {} : { status }) }),
    [status],
  );

  const runs = useMemo(() => {
    const items = runsApi.data?.items ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter(
      (run) =>
        run.repo.toLowerCase().includes(needle) ||
        String(run.prNumber).includes(needle) ||
        run.id.toLowerCase().includes(needle),
    );
  }, [runsApi.data, query]);

  return (
    <AppShell>
      <PageHeader
        eyebrow="REVIEWS"
        title="Run history"
        description="Every review in this workspace, with the verdict, risk, and findings attached."
        actions={
          <>
            <button type="button" className="btn btn-dark btn-sm" onClick={() => runsApi.reload()}>
              <Refresh size={15} /> Refresh
            </button>
            <Link to="/app/integrations" className="btn btn-primary btn-sm">
              Request a review <ArrowRight size={15} />
            </Link>
          </>
        }
      />

      <div className="toolbar">
        <div className="filter-pills">
          {FILTERS.map((filter) => (
            <button
              key={filter.value}
              type="button"
              className={`filter-pill ${status === filter.value ? 'is-active' : ''}`}
              onClick={() => setStatus(filter.value)}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <label className="search-field">
          <Search size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search repo or pull request"
            aria-label="Search reviews"
          />
        </label>
      </div>

      <section className="panel">
        <header className="panel-head">
          <div>
            <span className="eyebrow">{status === 'all' ? 'ALL RUNS' : status.toUpperCase()}</span>
            <h2>
              {runs.length} {runs.length === 1 ? 'review' : 'reviews'}
            </h2>
          </div>
        </header>

        {runsApi.loading && runs.length === 0 ? <Loading label="Loading reviews" /> : null}
        {runsApi.error ? (
          <ErrorState message={runsApi.error} onRetry={() => runsApi.reload()} />
        ) : null}
        {!runsApi.loading && !runsApi.error ? (
          <RunTable
            runs={runs}
            empty={
              query
                ? 'No review matches that search.'
                : 'Run the demo review from the overview, or request a review from a linked pull request.'
            }
          />
        ) : null}
      </section>
    </AppShell>
  );
}
