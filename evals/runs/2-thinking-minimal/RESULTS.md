# Eval results, 10 conversations with thinking level minimal

Run on 2026-12-22 17:00 UTC against a local server, commit 011289d.

| Measure | Result |
| --- | --- |
| Task success, sample intents | 6 of 7 |
| Task success, own harder cases | 3 of 3 |
| Constraint violations | 0 |
| Tool calls per conversation | 3.1 |
| Time per model reply, median | 12.9 s |
| Time per model reply, 95th percentile | 32.0 s |
| Of that, on average: model / tools / rest | 6.7 s / 3.6 s / 3.3 s |
| Tokens per conversation, in / out | 8454 / 105 |
| Cost per conversation at paid prices | $0.0028 |
| Replies by model | gemini-3.5-flash-lite: 14, gemini-3.1-flash-lite: 1 |
| Not scored, because the model or network was down | 0 |

## Failures

- **27** “a dessert under 150”: no order, although the dataset has a match
