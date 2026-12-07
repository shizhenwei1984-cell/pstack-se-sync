# super.engineering pstack model configuration
# defaults: 3
# budget: medium (high)
# Detect providers, model ids, reasoning efforts, and terminal chat support with:
#   se chat providers --output json
#   se layout capabilities --output json
delegate-external-docs: true
explore: cursor composer-2.5
generalPurpose: cursor composer-2.5
feature, refactoring: codex gpt-6.2-sol high
bug-fix: codex gpt-6.2-sol high
perf-issue: codex gpt-6.2-sol high
hillclimb: codex gpt-6.2-sol high
# judgment and prose split into judgment + prose
judgment: antigravity gemini-4-neon xhigh
prose: antigravity gemini-4-hydrogen high
swarm workers: codex gpt-6.2-sol high
verification: antigravity gemini-4-neon high
e2e: antigravity gemini-4-neon high
arena runners: codex gpt-6.2-astra high, antigravity gemini-4-neon xhigh
arena cross-judge pool: codex gpt-6.2-astra high, antigravity gemini-4-neon xhigh
interrogate reviewers: codex gpt-6.2-astra high, antigravity gemini-4-neon xhigh
comment-review: antigravity gemini-4-hydrogen medium
