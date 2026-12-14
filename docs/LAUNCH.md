# Launch Kit

Positioning: **Code review that follows your chain of command.**

Do not market this as production SaaS. Market it as a working, open-source prototype with a
real deterministic review path and an honest list of gaps. Engineers reward that.

## Before posting

- [ ] `handout.md` is not in git
- [ ] Production slice is committed and pushed
- [ ] Fresh clone runs `pnpm install && pnpm -r typecheck && pnpm -r test`
- [ ] `./scripts/demo.sh` produces a block artifact and exit code `2`
- [ ] README hero and demo GIF render on GitHub
- [ ] Repo description: "Hierarchical, evidence-backed code review with deterministic checks, A2A, and a self-hosted control plane."
- [ ] Topics: `code-review`, `ai-agents`, `a2a`, `typescript`, `postgres`, `developer-tools`
- [ ] Pin the repo and the launch thread

## Launch thread

1. Most AI reviewers give every team the same generic comments. The problem is not the model.
   It is that a single reviewer has no org chart, no policy, and no evidence standard.

2. I built Quorum: an open-source review control plane that replays a real hierarchy —
   peer -> lead -> domain owner -> security/architecture guild.

3. Deterministic checks run first. A committed secret is blocked without asking a model.
   `quorum review --diff change.diff` exits `2` and emits a `quorum.review/1` artifact.
   [attach demo.gif]

4. Every finding carries evidence. Every escalation says why the level entered. Risk decides
   how far the chain goes; policy decides who must be human.

5. Taste is treated as policy: mined from review history, versioned, consent-gated, and bounded.
   A taste rule cannot create a blocker without code evidence.

6. It also speaks A2A 1.0. An agent can submit a diff, poll status, cancel, and receive the same
   structured artifact the CLI gets.

7. What is implemented locally: engine, production API/worker, CLI, Postgres/RLS, idempotency,
   A2A, deterministic review, GitHub App publishing code, OAuth sessions, and the production
   dashboard, retention/deletion sweeps, and Docker images for API and worker. What is not
   verified: real GitHub/OAuth/Stripe credentials, hosted HTTPS staging, and several context
   adapters. The gaps are documented in the roadmap status.

8. I am looking for 5 teams to try it and staff engineers to tear the design apart. Repo and
   demo: [link]

## Single-post version

Most AI code review is one generic reviewer with no org chart, no policy, and no evidence bar.

I built Quorum: an open-source control plane that replays peer -> lead -> domain owner ->
security, runs deterministic checks first, and emits evidence-backed `quorum.review/1`
artifacts over API, CLI, and A2A.

Working prototype. Gaps documented. Looking for teams to try it.

[link]

## 45-second demo video script

| Time | Screen | Voiceover |
|---|---|---|
| 0-4s | Terminal | "This diff commits what looks like a live Stripe key." |
| 4-10s | `quorum review --diff change.diff` | "Quorum reviews the diff before it reaches a pull request." |
| 10-18s | Verdict block | "The deterministic secret check blocks it. No model needed." |
| 18-26s | Finding line | "The finding points at the exact file and line, with evidence." |
| 26-34s | Artifact JSON | "The same result is a versioned artifact for CLI, API, and agents." |
| 34-40s | Exit code 2 | "The hook fails closed. A human or a policy decides what happens next." |
| 40-45s | Repo | "Open source. Working prototype. Link in the post." |

Record with a clean shell, large font, and no unrelated tabs. The `docs/assets/demo.gif` file is
a placeholder visual; replace it with a real recording when available.

## Outreach

Send to people who publicly complain about AI review noise. Ask for critique, not a job.

```text
Hey — I saw your post about AI review comments being noisy. I built an open-source prototype
that runs deterministic checks first and only escalates through a review hierarchy with evidence.
Would value a blunt critique of the design: [link]. No pitch, just looking for where it breaks.
```

```text
I am looking for one team to run Quorum on a real PR this week. It is self-hosted, Postgres plus
one worker, and it fails closed on secrets. Happy to set it up and hand over the artifact. Would
that be useful?
```

Do not mass-tag maintainers or competitors. Reply in threads with a concrete opinion first; drop
the link only when relevant.

## Two-week posting plan

- Day 1: launch thread + demo GIF
- Day 2: "Why deterministic checks run before the model" short post
- Day 4: "Taste rules cannot create blockers without evidence" short post
- Day 6: A2A artifact walkthrough with a JSON snippet
- Day 8: "What I deliberately did not build yet" honesty post
- Day 10: ask for one team to trial it
- Day 12: share one concrete critique you received and what you changed
- Day 14: recap with numbers: stars, installs, reviews run, bugs found

Cross-post the launch to LinkedIn, r/ExperiencedDevs, Lobsters, and Show HN. Submit to developer
newsletters after the first real user trial, not before.

## Metrics that matter

- Repo stars and clones
- People who run `./scripts/demo.sh`
- Inbound messages from engineers with a concrete critique
- At least one real repository reviewed
- Time from clone to first artifact under 5 minutes

## Do not

- Claim production readiness or SOC 2
- Invent users, benchmarks, or customers
- Post the same link repeatedly in unrelated threads
- Hide the degraded-mode output; it is a feature of the design
