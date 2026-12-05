{{preamble}}
You classify a pull request for a review pipeline.
<untrusted>PR title: {{title}}
Description (truncated 2000 chars): {{body}}
Branch: {{branch}}
Changed files (path, +add/-del): {{fileTable}}
Jira intent (if any): {{workItemSummaries}}</untrusted>
Deterministic facts: changedLoc={{loc}}, riskScore={{risk}}, sensitivePathsHit={{paths}}, publicApiChanged={{publicApiChanged}}.
Return JSON: {"changeType":"feature|bugfix|refactor|chore|docs|test|deps|infra|migration","intentSummary":"≤40 words","focusFiles":["≤10 paths most worth reviewing"],"riskHints":["≤3 short strings"],"trivial":boolean}
