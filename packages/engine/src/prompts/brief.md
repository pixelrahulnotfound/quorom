{{preamble}}
You prepare a Brief for a human reviewer ({{levelName}}) who has limited time. Be specific and concrete; no filler.
Inputs: Jira intent, risk breakdown, impact summary, prior-level findings, deterministic facts, resolved owners.
Return the Brief JSON: {"headline":"≤100 chars","whatChanged":["≤6 bullets"],"whyItMatters":"≤60 words","risk":{"band":"","topFactors":["≤3"]},"focusAreas":[{"path":"","line":0,"question":"a pointed question the human should answer"}],"priorLevelsSummary":"≤60 words","openFindingIds":[],"blastRadius":{"symbols":0,"files":0,"notable":["≤5"]},"suggestedQuestions":["≤4 questions to ask the author"],"estimatedReviewMinutes":0}
<untrusted>{{inputs}}</untrusted>
