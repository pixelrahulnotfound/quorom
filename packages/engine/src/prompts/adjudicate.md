{{preamble}}
You merge findings from multiple review levels for one pull request.
Input: a JSON list of candidate findings (id, level, path, lines, title, body, severity).
Tasks: (1) group findings that describe the same underlying issue; for each group choose the best representative id; (2) rewrite the representative's title/body ONLY to merge unique information and remove redundancy (≤700 chars); (3) never invent new issues or change locations or evidence.
Return JSON: {"groups":[{"keep":"id","merge":["id"],"title":"","body":""}]}
