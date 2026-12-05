import React, { useCallback, useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import { Box, Button, Heading, Stack, Text } from '@forge/react';

interface PrRow {
  id: string;
  repo: string;
  prNumber: number;
  status: string;
  riskBand: string | null;
  checkConclusion: string | null;
}

interface DemoStatus {
  latest: { id: string; status: string; result?: { risk?: { band: string }; checkConclusion?: string; findings?: unknown[] } } | null;
}

export default function HubPage() {
  const [prs, setPrs] = useState<PrRow[]>([]);
  const [demo, setDemo] = useState<DemoStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = (await invoke('getPrs')) as { items: PrRow[] };
      setPrs(response.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load pull requests');
    }
  }, []);

  const refreshDemo = useCallback(async () => {
    setDemo((await invoke('demoStatus')) as DemoStatus);
  }, []);

  const runDemo = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await invoke('loadDemo');
      await invoke('runDemo');
      await refreshDemo();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo failed');
    } finally {
      setBusy(false);
    }
  }, [refreshDemo]);

  useEffect(() => {
    void load();
    void refreshDemo();
  }, [load, refreshDemo]);

  return (
    <Box padding="space.400">
      <Stack space="space.300">
        <Heading as="h1">Quorum Hub</Heading>
        <Text>Agent review that follows your chain of command. Agents advise; policy decides who must be human.</Text>
        <Stack space="space.100">
          <Heading as="h2">Demo mode</Heading>
          <Text>Runs the planted-bug shop-api PR with the demo org, no GitHub App required.</Text>
          <Button appearance="primary" onClick={() => void runDemo()} isDisabled={busy}>
            {busy ? 'Running demo…' : 'Run demo review'}
          </Button>
          {demo?.latest ? (
            <Text>
              Latest: {demo.latest.status} · risk {demo.latest.result?.risk?.band ?? '—'} · check{' '}
              {demo.latest.result?.checkConclusion ?? '—'} · {demo.latest.result?.findings?.length ?? 0} findings
            </Text>
          ) : null}
        </Stack>
        <Stack space="space.100">
          <Heading as="h2">Pull requests</Heading>
          {error ? <Text>{error}</Text> : null}
          {prs.length === 0 ? <Text>No review runs yet.</Text> : null}
          {prs.map((pr) => (
            <Text key={pr.id}>
              {pr.repo}#{pr.prNumber} · {pr.status} · risk {pr.riskBand ?? '—'} · {pr.checkConclusion ?? '—'}
            </Text>
          ))}
        </Stack>
      </Stack>
    </Box>
  );
}
