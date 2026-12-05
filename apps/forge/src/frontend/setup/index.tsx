import React, { useCallback, useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import { Box, Button, Heading, SectionMessage, Spinner, Stack, Text } from '@forge/react';

interface SetupStatus {
  connected: boolean;
  selftest?: { ok?: boolean; checks?: Record<string, boolean> };
  error?: string;
}

export default function SetupPage() {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setStatus((await invoke('getSetupStatus')) as SetupStatus);
    } catch (error) {
      setStatus({ connected: false, error: error instanceof Error ? error.message : 'Remote unavailable' });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Box padding="space.400">
      <Stack space="space.300">
        <Heading as="h1">Quorum setup</Heading>
        <Text>Quorum reviews pull requests with the documented taste of your review chain.</Text>
        {busy ? <Spinner size="medium" /> : null}
        {status?.connected ? (
          <SectionMessage appearance="success" title="Remote connected">
            <Text>The review engine answered the self-test.</Text>
          </SectionMessage>
        ) : null}
        {status && !status.connected ? (
          <SectionMessage appearance="error" title="Remote not connected">
            <Text>{status.error ?? 'The remote returned an error.'}</Text>
          </SectionMessage>
        ) : null}
        <Button appearance="primary" onClick={() => void load()} isDisabled={busy}>
          Run self-test
        </Button>
        <Text>
          Next: connect GitHub from the Quorum Hub, or open Demo mode to run the planted-bug review without a GitHub
          App. Judges can run the demo from the Hub in one click.
        </Text>
      </Stack>
    </Box>
  );
}
