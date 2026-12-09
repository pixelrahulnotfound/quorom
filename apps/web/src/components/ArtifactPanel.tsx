import { useState } from 'react';

interface Props {
  artifact: unknown;
}

export function ArtifactPanel({ artifact }: Props) {
  const [copied, setCopied] = useState(false);
  const text = JSON.stringify(artifact, null, 2);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="artifact">
      <div className="artifact-bar">
        <span className="eyebrow eyebrow-dark">quorum.review/1</span>
        <button className="btn btn-ghost btn-sm" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy JSON'}
        </button>
      </div>
      <pre>{text}</pre>
    </div>
  );
}
