export interface SampleFinding {
  severity: 'blocker' | 'major' | 'minor' | 'nit';
  category: string;
  title: string;
  body: string;
  path: string;
  line: number;
  evidence: string;
}

export interface SampleLevel {
  level: number;
  persona: string;
  role: string;
  status: 'clear' | 'blocked' | 'awaiting_human';
  mode: string;
  findings: number;
  summary: string;
}

export const SAMPLE_REVIEW = {
  repo: 'acme/orders',
  prNumber: 128,
  title: 'Add customer names to order exports',
  files: 4,
  verdict: 'Blocked',
  risk: 78,
  band: 'high',
  check: 'failure',
  summary:
    'The refund path changes an exported signature and reads customer records inside the export loop. Two findings need a fix before merge.',
  levels: [
    {
      level: 1,
      persona: 'Peer reviewer',
      role: 'Correctness',
      status: 'clear',
      mode: 'agent review',
      findings: 0,
      summary: 'The diff is scoped and the tests still cover the renamed helper.',
    },
    {
      level: 2,
      persona: 'Team lead',
      role: 'Design and scope',
      status: 'blocked',
      mode: 'agent review',
      findings: 1,
      summary: 'The refund path changes a public function signature without updating callers.',
    },
    {
      level: 3,
      persona: 'Domain owner',
      role: 'CODEOWNERS',
      status: 'blocked',
      mode: 'agent review',
      findings: 1,
      summary: 'The export loop now issues one customer query per order.',
    },
    {
      level: 4,
      persona: 'Security guild',
      role: 'Security and architecture',
      status: 'awaiting_human',
      mode: 'agent brief for human',
      findings: 0,
      summary: 'Risk crossed the escalation threshold. A human reviewer gets the brief.',
    },
  ] satisfies SampleLevel[],
  findings: [
    {
      severity: 'major',
      category: 'performance',
      title: 'One database query per order',
      body: 'The export loads customer details inside the loop. Exporting 1,000 orders adds 1,000 queries. Fetch the customer records in one batch before building the export.',
      path: 'internal/store/export.go',
      line: 42,
      evidence: 'diff hunk +3, caller exportOrders at internal/store/export.go:42',
    },
    {
      severity: 'blocker',
      category: 'contract',
      title: 'Removed symbol still has callers',
      body: 'formatRefund was renamed but two callers outside the diff still import the old name. The build will fail on the next deploy.',
      path: 'internal/refund/format.go',
      line: 18,
      evidence: 'removed export + callers in internal/refund/service.go:73 and cmd/api/main.go:41',
    },
  ] satisfies SampleFinding[],
};

export const HERO_META = [
  'Deterministic checks first',
  'Four-level review chain',
  'Evidence on every finding',
];

export const HERO_STATS = [
  { value: '14/14', label: 'PLANTED BUGS CAUGHT' },
  { value: '4', label: 'REVIEW LEVELS' },
  { value: '0', label: 'MODEL CALLS REQUIRED' },
  { value: '100%', label: 'DETERMINISTIC RECALL' },
];

export const REVIEW_STEPS = [
  {
    label: 'First review',
    title: 'Read the diff against the repo',
    body: 'Quorum checks removed symbols, stale callers, committed secrets, missing migrations, and missing tests before a model runs. The summary groups findings by review level.',
  },
  {
    label: 'Each new push',
    title: 'Review only what changed',
    body: 'New commits are reviewed against the previous pass. Findings keep their identity, so a resolved blocker is not posted twice and a regression is called out.',
  },
  {
    label: 'Before merge',
    title: 'Hand the human a brief',
    body: 'When risk crosses the policy threshold, the last level writes a brief: what changed, why it matters, where to look, and the questions to answer.',
  },
];

export const REVIEW_LEVELS = [
  {
    level: 'L1',
    title: 'Peer',
    body: 'Day-to-day correctness. Local style, edge cases, and tests that should move with the change.',
    detail: 'round robin or path match',
  },
  {
    level: 'L2',
    title: 'Team lead',
    body: 'Design and scope. Whether the change belongs here, how it fits the module, and who else depends on it.',
    detail: 'manager of the author',
  },
  {
    level: 'L3',
    title: 'Domain owner',
    body: 'CODEOWNERS and interface contracts. Public API changes, data shape, and migrations.',
    detail: 'CODEOWNERS lookup',
  },
  {
    level: 'L4',
    title: 'Security guild',
    body: 'Security, architecture, and anything the policy marks sensitive. Produces a brief instead of a verdict.',
    detail: 'human required',
  },
];

export const SECURITY_POINTS = [
  {
    title: 'Code is parsed, never executed',
    body: 'Diffs are read as text and ASTs. The review pipeline has no shell step and never runs repository code.',
  },
  {
    title: 'Secrets stop at the boundary',
    body: 'API keys, tokens, and email addresses are redacted before context leaves the process. Redaction patterns are configurable per tenant.',
  },
  {
    title: 'Tenant isolation by default',
    body: 'The self-hosted store enforces row-level security with a non-superuser role. Keys are stored as SHA-256 hashes.',
  },
  {
    title: 'Untrusted input is labeled',
    body: 'PR text and issue bodies are wrapped as untrusted context. The model cannot promote injected instructions into a blocker.',
  },
];

export const PLANS = [
  {
    name: 'Open source',
    price: '$0',
    cadence: 'forever',
    description: 'For public repositories and individual maintainers.',
    features: [
      'Unlimited public repositories',
      'Deterministic checks and four-level chain',
      'CLI, API, and A2A endpoint',
      'Community support',
    ],
    cta: 'Start with the demo',
    href: '/login',
    emphasis: false,
  },
  {
    name: 'Team',
    price: '$24',
    cadence: 'per reviewer / month',
    description: 'For teams that gate merges on review policy.',
    features: [
      'Private repositories',
      'Visual policy editor and gates',
      'Bring your own model key',
      'Metrics, run history, and audit trail',
      'GitHub App and Jira Forge app',
    ],
    cta: 'Start free',
    href: '/login',
    emphasis: true,
  },
  {
    name: 'Enterprise',
    price: 'Custom',
    cadence: 'annual',
    description: 'For regulated teams that run Quorum themselves.',
    features: [
      'Self-hosted control plane',
      'SSO and scoped API keys',
      'Custom adapters for DeepWiki and code graph',
      'Security review and support',
    ],
    cta: 'Talk to us',
    href: 'mailto:hello@quorum.dev?subject=Quorum%20Enterprise',
    emphasis: false,
  },
];

export const FOOTER_COLUMNS = [
  {
    title: 'Product',
    links: [
      { label: 'How it works', href: '/#how-it-works' },
      { label: 'Pricing', href: '/pricing' },
      { label: 'CLI', href: '/docs#cli' },
      { label: 'Forge app', href: '/docs#forge' },
    ],
  },
  {
    title: 'Docs',
    links: [
      { label: 'Getting started', href: '/docs#getting-started' },
      { label: 'API', href: '/docs#api' },
      { label: 'Configuration', href: '/docs#configuration' },
      { label: 'FAQ', href: '/docs#faq' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'Security', href: '/security' },
      { label: 'Privacy', href: '/security#privacy' },
      { label: 'Terms', href: '/security#terms' },
      { label: 'Status', href: '/app' },
    ],
  },
];
