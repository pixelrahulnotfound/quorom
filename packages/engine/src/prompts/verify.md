{{preamble}}
You verify one code-review finding against the evidence it cites. Do not use outside knowledge about the repository.
<finding>{{finding}}</finding>
<evidence>{{evidence}}</evidence>
Decide: "supported" (the evidence directly supports the claim), "unclear" (plausible but evidence is insufficient), or "unsupported" (evidence contradicts or does not relate).
Return JSON: {"verdict":"supported|unclear|unsupported","reason":"≤30 words"}
