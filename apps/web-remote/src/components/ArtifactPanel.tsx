import { useState } from 'react';
import { Check, FileCode } from '../icons';

export function ArtifactPanel({ artifact }: { artifact: unknown }) {
  const [copied, setCopied] = useState(false);
  const text = JSON.stringify(artifact, null, 2);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="artifact">
      <div className="artifact-head">
        <span>
          <FileCode size={16} /> quorum.review/1
        </span>
        <button type="button" className="btn btn-ghost-dark btn-xs" onClick={() => void copy()}>
          {copied ? <Check size={14} /> : null}
          {copied ? 'Copied' : 'Copy JSON'}
        </button>
      </div>
      <pre>
        <code>{text}</code>
      </pre>
    </div>
  );
}
