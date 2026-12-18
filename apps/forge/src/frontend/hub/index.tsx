import React, { useCallback, useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import {
  Box,
  Button,
  Code,
  Heading,
  Inline,
  List,
  ListItem,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Strong,
  Text,
} from '@forge/react';
import ForgeReconciler from '@forge/react';
import type { DemoStatus, ReviewResult } from '../lib';
import {
  bandAppearance,
  chainAppearance,
  chainText,
  runAppearance,
  severityAppearance,
  sortFindings,
  verdictAppearance,
  verdictText,
} from '../lib';

type Phase = 'idle' | 'loading' | 'running' | 'ready' | 'error';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'The remote did not answer.';
}

export default function HubPage() {
  const [demo, setDemo] = useState<DemoStatus | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);

  const settle = useCallback(async (): Promise<DemoStatus> => {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const next = (await invoke('demoStatus')) as DemoStatus;
      const latest = next.latest;
      if (latest && latest.status !== 'queued' && latest.status !== 'running') return next;
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    return (await invoke('demoStatus')) as DemoStatus;
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const next = (await invoke('demoStatus')) as DemoStatus;
        if (active) {
          setDemo(next);
          setPhase('ready');
        }
      } catch (err) {
        if (active) {
          setError(errorText(err));
          setPhase('error');
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const run = useCallback(async () => {
    setPhase('running');
    setError(null);
    try {
      await invoke('loadDemo');
      await invoke('runDemo');
      setDemo(await settle());
      setPhase('ready');
    } catch (err) {
      setError(errorText(err));
      setPhase('error');
    }
  }, [settle]);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      setDemo((await invoke('demoStatus')) as DemoStatus);
      setPhase('ready');
    } catch (err) {
      setError(errorText(err));
      setPhase('error');
    }
  }, []);

  const latest = demo?.latest ?? null;
  const result: ReviewResult | null = latest?.result ?? null;
  const briefLevel = result?.chain.find((level) => level.brief);
  const busy = phase === 'loading' || phase === 'running';

  return (
    <Box padding="space.400">
      <Stack space="space.400">
        <Stack space="space.100">
          <Heading as="h1">Quorum</Heading>
          <Text>Review runs peer, lead, domain owner, and security on one pull request.</Text>
        </Stack>

        <Stack space="space.200">
          <Heading as="h2">Demo review</Heading>
          <Text>
            Runs the shop-api pull request with the demo org. It needs no GitHub App and no model
            key.
          </Text>
          <Inline space="space.100" shouldWrap>
            <Button appearance="primary" onClick={() => void run()} isDisabled={busy}>
              {phase === 'running' ? 'Running review' : 'Run demo review'}
            </Button>
            <Button appearance="default" onClick={() => void refresh()} isDisabled={busy}>
              Refresh
            </Button>
          </Inline>
          {busy ? (
            <Inline space="space.100">
              <Spinner size="small" />
              <Text>Working through the review chain.</Text>
            </Inline>
          ) : null}
          {error ? (
            <SectionMessage appearance="error" title="Remote unavailable">
              <Text>{error}</Text>
            </SectionMessage>
          ) : null}
        </Stack>

        {result ? (
          <Stack space="space.300">
            <SectionMessage
              appearance={result.status === 'failed' ? 'warning' : 'information'}
              title={`${verdictText(result.status)} · risk ${result.risk.band} ${result.risk.score}/100`}
            >
              <Text>{result.summary}</Text>
            </SectionMessage>

            <Stack space="space.100">
              <Heading as="h3">Risk</Heading>
              <ProgressBar value={result.risk.score / 100} ariaLabel="Risk score out of 100" />
              <Inline space="space.100" shouldWrap>
                <Lozenge appearance={bandAppearance(result.risk.band)}>{result.risk.band}</Lozenge>
                <Text>Top factors: {result.risk.topFactors.join(', ')}</Text>
              </Inline>
              <Text>
                Check: {result.checkConclusion}. Degraded: {result.degraded.length ? result.degraded.join(', ') : 'none'}.
              </Text>
            </Stack>

            <Stack space="space.200">
              <Heading as="h3">Review chain</Heading>
              {result.chain.map((level) => (
                <Stack key={`${level.level}-${level.persona}`} space="space.050">
                  <Inline space="space.100" shouldWrap>
                    <Lozenge appearance="default">{`L${level.level}`}</Lozenge>
                    <Lozenge appearance={chainAppearance(level.status)}>
                      {chainText(level.status)}
                    </Lozenge>
                    <Text>
                      <Strong>{level.persona}</Strong>
                    </Text>
                  </Inline>
                  <Text>
                    {level.mode.replace(/_/g, ' ')} · {level.findings.length} findings
                  </Text>
                  {level.summary ? <Text>{level.summary}</Text> : null}
                </Stack>
              ))}
            </Stack>

            <Stack space="space.200">
              <Heading as="h3">Findings</Heading>
              {result.findings.length === 0 ? <Text>No findings on this run.</Text> : null}
              {sortFindings(result.findings).map((finding) => (
                <Stack key={finding.id} space="space.050">
                  <Inline space="space.100" shouldWrap>
                    <Lozenge appearance={severityAppearance(finding.severity)}>
                      {finding.severity}
                    </Lozenge>
                    <Text>{finding.category}</Text>
                    <Code>{`${finding.path}:${finding.lineStart}`}</Code>
                  </Inline>
                  <Text>
                    <Strong>{finding.title}</Strong>
                  </Text>
                  <Text>{finding.body}</Text>
                  <Inline space="space.100" shouldWrap>
                    {finding.evidence.map((item) => (
                      <Code key={`${item.kind}-${item.ref}`}>{`${item.kind}: ${item.ref}`}</Code>
                    ))}
                  </Inline>
                </Stack>
              ))}
            </Stack>

            {briefLevel?.brief ? (
              <Stack space="space.200">
                <Heading as="h3">Human brief</Heading>
                <Text>
                  <Strong>{briefLevel.persona}</Strong>
                </Text>
                <Text>
                  <Strong>{briefLevel.brief.headline}</Strong>
                </Text>
                <Text>{briefLevel.brief.whyItMatters}</Text>

                <Text>
                  <Strong>What changed</Strong>
                </Text>
                <List type="unordered">
                  {briefLevel.brief.whatChanged.map((item) => (
                    <ListItem key={item}>{item}</ListItem>
                  ))}
                </List>

                <Text>
                  <Strong>Focus areas</Strong>
                </Text>
                <List type="unordered">
                  {briefLevel.brief.focusAreas.map((item) => (
                    <ListItem key={`${item.path}-${item.question}`}>
                      <Inline space="space.100" shouldWrap>
                        <Code>{item.line ? `${item.path}:${item.line}` : item.path}</Code>
                        <Text>{item.question}</Text>
                      </Inline>
                    </ListItem>
                  ))}
                </List>

                <Text>
                  <Strong>Questions to answer</Strong>
                </Text>
                <List type="unordered">
                  {briefLevel.brief.suggestedQuestions.map((item) => (
                    <ListItem key={item}>{item}</ListItem>
                  ))}
                </List>

                <Text>
                  Blast radius: {briefLevel.brief.blastRadius.symbols} symbols across{' '}
                  {briefLevel.brief.blastRadius.files} files. About{' '}
                  {briefLevel.brief.estimatedReviewMinutes} minutes of review.
                </Text>
              </Stack>
            ) : null}

            <Stack space="space.100">
              <Heading as="h3">Usage</Heading>
              <Text>
                {result.tokensIn} tokens in, {result.tokensOut} tokens out, ${result.costUsd.toFixed(4)}{' '}
                estimated cost.
              </Text>
            </Stack>
          </Stack>
        ) : (
          <Text>No demo review yet. Run the demo to load the shop-api pull request.</Text>
        )}

        {demo && demo.runs.length > 0 ? (
          <Stack space="space.100">
            <Heading as="h3">Recent runs</Heading>
            {demo.runs.slice(0, 6).map((entry) => (
              <Inline key={entry.id} space="space.100" shouldWrap>
                <Lozenge appearance={runAppearance(entry.status)}>{entry.status}</Lozenge>
                <Text>
                  {entry.repo}#{entry.prNumber}
                </Text>
                <Text>
                  {entry.result ? `${entry.result.findings.length} findings` : 'No result'}
                </Text>
              </Inline>
            ))}
          </Stack>
        ) : null}
      </Stack>
    </Box>
  );
}

ForgeReconciler.render(<HubPage />);
