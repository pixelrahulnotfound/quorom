import React, { useCallback, useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  Button,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
} from '@forge/react';
import ForgeReconciler from '@forge/react';
import type { SetupStatus } from '../lib';
import { checkLabel } from '../lib';

export default function SetupPage() {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setStatus((await invoke('getSetupStatus')) as SetupStatus);
    } catch (error) {
      setStatus({
        connected: false,
        error: error instanceof Error ? error.message : 'The remote did not answer.',
      });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const checks = status?.selftest?.checks ?? {};
  const checkEntries = Object.entries(checks);

  return (
    <Box padding="space.400">
      <Stack space="space.300">
        <Stack space="space.100">
          <Heading as="h1">Quorum setup</Heading>
          <Text>Check the connection between this Forge app and the Quorum remote.</Text>
        </Stack>

        {busy ? (
          <Inline space="space.100">
            <Spinner size="small" />
            <Text>Checking the remote.</Text>
          </Inline>
        ) : null}

        {status?.connected ? (
          <SectionMessage appearance="success" title="Remote connected">
            <Text>
              The self-test answered. Optional services can stay off for the deterministic demo.
            </Text>
          </SectionMessage>
        ) : null}

        {status && !status.connected ? (
          <SectionMessage appearance="error" title="Remote not connected">
            <Text>{status.error ?? 'The remote returned an error.'}</Text>
          </SectionMessage>
        ) : null}

        <Inline space="space.100">
          <Button appearance="primary" onClick={() => void load()} isDisabled={busy}>
            Run self-test
          </Button>
        </Inline>

        <Stack space="space.150">
          <Heading as="h3">Self-test</Heading>
          {checkEntries.length === 0 ? (
            <Text>Run the self-test to see which services are configured.</Text>
          ) : null}
          {checkEntries.map(([key, value]) => (
            <Inline key={key} space="space.100" shouldWrap>
              <Lozenge appearance={value ? 'success' : 'default'}>
                {value ? 'ready' : 'off'}
              </Lozenge>
              <Text>
                <Strong>{checkLabel(key)}</Strong>
              </Text>
              <Text>{value ? 'configured' : 'not configured'}</Text>
            </Inline>
          ))}
        </Stack>

        <Stack space="space.100">
          <Text>
            The demo path needs the store and the queue. GitHub, the language model, DeepWiki, and
            the code graph are optional.
          </Text>
          <Text>Open the Quorum Hub to run the demo review.</Text>
        </Stack>
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(<SetupPage />);
