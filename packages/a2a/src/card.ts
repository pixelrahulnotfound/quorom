import { A2A_REVIEW_EXTENSION } from './artifact.js';

export interface AgentCardOptions {
  baseUrl: string;
  version?: string;
  streaming?: boolean;
  publicKey?: string;
}

export function buildAgentCard(options: AgentCardOptions) {
  const base = options.baseUrl.replace(/\/$/, '');
  return {
    protocolVersion: '1.0',
    name: 'Quorum Reviewer',
    description: 'Hierarchical, evidence-backed code review for AI-written changes.',
    url: `${base}/a2a`,
    version: options.version ?? '1.0.0',
    provider: { organization: 'Quorum', url: base },
    capabilities: {
      streaming: options.streaming ?? true,
      pushNotifications: false,
      stateTransitionHistory: true,
      extensions: [
        {
          uri: A2A_REVIEW_EXTENSION,
          description: 'Structured Quorum review artifacts and provenance',
          required: false,
        },
      ],
    },
    securitySchemes: {
      oauth2: {
        type: 'oauth2',
        flows: {
          clientCredentials: {
            tokenUrl: `${base}/oauth/token`,
            scopes: { 'review:write': 'Create reviews', 'review:read': 'Read reviews' },
          },
        },
      },
      apiKey: { type: 'apiKey', in: 'header', name: 'Authorization' },
      mtls: { type: 'mutualTLS' },
    },
    skills: [
      { id: 'review-diff', name: 'Review a diff before push', tags: ['code-review', 'pre-push'] },
      { id: 'review-pr', name: 'Review a pull request', tags: ['code-review', 'github'] },
      { id: 'simulate-policy', name: 'Simulate a review policy', tags: ['policy', 'simulation'] },
      { id: 'explain-finding', name: 'Explain a finding with evidence', tags: ['explainability'] },
      { id: 'get-status', name: 'Get review status', tags: ['status'] },
    ],
    ...(options.publicKey ? { signatures: [{ algorithm: 'RS256', publicKey: options.publicKey }] } : {}),
  };
}
