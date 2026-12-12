import type { ReactNode } from 'react';
import type { Notice } from '../../hooks';
import { Alert, Check, Close, Refresh } from '../../icons';

export type Tone = 'ok' | 'warn' | 'bad' | 'neutral' | 'accent';

export function StatusPill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`pill tone-${tone}`}>{children}</span>;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        {eyebrow ? <span className="eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: Tone;
}) {
  return (
    <div className={`kpi tone-border-${tone}`}>
      <span className="kpi-label">{label}</span>
      <strong className="kpi-value">{value}</strong>
      {sub ? <span className="kpi-sub">{sub}</span> : null}
    </div>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="state-box">
      <span className="spinner" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state-box state-error">
      <Alert size={20} />
      <div>
        <strong>The review service did not answer.</strong>
        <p>{message}</p>
      </div>
      {onRetry ? (
        <button type="button" className="btn btn-dark btn-sm" onClick={onRetry}>
          <Refresh size={15} /> Retry
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-mark" aria-hidden />
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  );
}

export function NoticeBar({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  return (
    <div className={`notice notice-${notice.tone}`} role="status">
      {notice.tone === 'ok' ? <Check size={16} /> : <Alert size={16} />}
      <span>{notice.text}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss">
        <Close size={14} />
      </button>
    </div>
  );
}

export function BarList({
  items,
  total,
}: {
  items: { label: string; value: number; tone?: Tone }[];
  total: number;
}) {
  return (
    <div className="bar-list">
      {items.map((item) => {
        const width = total > 0 ? Math.max(2, Math.round((item.value / total) * 100)) : 0;
        return (
          <div key={item.label} className="bar-row">
            <span className="bar-label">{item.label}</span>
            <span className="bar-track">
              <span className={`bar-fill tone-bg-${item.tone ?? 'neutral'}`} style={{ width: `${width}%` }} />
            </span>
            <span className="bar-value">{item.value}</span>
          </div>
        );
      })}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {hint ? <span className="field-hint">{hint}</span> : null}
      {children}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <label className="toggle-row">
      <span className="toggle-copy">
        <strong>{label}</strong>
        {description ? <span>{description}</span> : null}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="toggle-track" aria-hidden>
        <span className="toggle-thumb" />
      </span>
    </label>
  );
}

export function SectionCardNote({ children }: { children: ReactNode }) {
  return <p className="panel-note">{children}</p>;
}
