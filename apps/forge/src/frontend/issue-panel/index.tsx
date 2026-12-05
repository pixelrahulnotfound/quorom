import React, { useEffect, useState } from 'react';
import { invoke, view } from '@forge/bridge';
import { Box, Heading, Stack, Text } from '@forge/react';

interface ReviewRow {
  id: string;
  repo: string;
  prNumber: number;
  status: string;
  riskBand: string | null;
}

export default function IssuePanel() {
  const [issueKey, setIssueKey] = useState<string | null>(null);
  const [items, setItems] = useState<ReviewRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void view.getContext().then((context) => {
      const key = (context as { extension?: { issue?: { key?: string } } })?.extension?.issue?.key ?? null;
      setIssueKey(key);
    });
  }, []);

  useEffect(() => {
    if (!issueKey) return;
    void (async () => {
      try {
        const response = (await invoke('getIssueReviews', { issueKey })) as { items: ReviewRow[] };
        setItems(response.items ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load reviews');
      }
    })();
  }, [issueKey]);

  return (
    <Box padding="space.200">
      <Stack space="space.100">
        <Heading as="h3">Quorum Reviews</Heading>
        {issueKey ? <Text>{issueKey}</Text> : null}
        {error ? <Text>{error}</Text> : null}
        {items.length === 0 ? <Text>No linked review runs yet. Open the Quorum Hub to run the demo.</Text> : null}
        {items.map((item) => (
          <Text key={item.id}>
            {item.repo}#{item.prNumber} · {item.status} · risk {item.riskBand ?? '—'}
          </Text>
        ))}
      </Stack>
    </Box>
  );
}
