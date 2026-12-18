import React, { useEffect, useState } from 'react';
import { invoke, view } from '@forge/bridge';
import ForgeReconciler, { Box, Heading, Inline, Lozenge, Stack, Text } from '@forge/react';
import { runAppearance } from '../lib';

interface ReviewRow {
  id: string;
  repo: string;
  prNumber: number;
  status: string;
  riskBand: string | null;
  checkConclusion: string | null;
  findings: number;
}

export default function IssuePanel() {
  const [issueKey, setIssueKey] = useState<string | null>(null);
  const [items, setItems] = useState<ReviewRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void view.getContext().then((context) => {
      const key =
        (context as { extension?: { issue?: { key?: string } } })?.extension?.issue?.key ?? null;
      setIssueKey(key);
    });
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const response = (await invoke('getIssueReviews', { issueKey })) as { items: ReviewRow[] };
        setItems(response.items ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load reviews.');
      }
    })();
  }, [issueKey]);

  return (
    <Box padding="space.200">
      <Stack space="space.150">
        <Heading as="h3">Quorum reviews</Heading>
        {issueKey ? <Text>{issueKey}</Text> : null}
        {error ? <Text>{error}</Text> : null}
        {items.length === 0 ? (
          <Text>No reviews yet. Open the Quorum Hub and run the demo review.</Text>
        ) : null}
        {items.slice(0, 5).map((item) => (
          <Stack key={item.id} space="space.050">
            <Inline space="space.100" shouldWrap>
              <Lozenge appearance={runAppearance(item.status)}>{item.status}</Lozenge>
              <Text>
                {item.repo}#{item.prNumber}
              </Text>
            </Inline>
            <Text>
              Risk {item.riskBand ?? 'unknown'} · {item.findings} findings · check{' '}
              {item.checkConclusion ?? 'none'}
            </Text>
          </Stack>
        ))}
        {items.length > 0 ? <Text>Latest runs for this site.</Text> : null}
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(<IssuePanel />);
