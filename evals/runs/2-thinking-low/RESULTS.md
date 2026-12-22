# Eval results, 10 conversations with thinking level low

Run on 2026-12-22 17:05 UTC against a local server, commit 011289d.

| Measure | Result |
| --- | --- |
| Task success, sample intents | 6 of 7 |
| Task success, own harder cases | 3 of 3 |
| Constraint violations | 0 |
| Tool calls per conversation | 3.0 |
| Time per model reply, median | 14.9 s |
| Time per model reply, 95th percentile | 20.4 s |
| Of that, on average: model / tools / rest | 7.3 s / 3.5 s / 3.5 s |
| Tokens per conversation, in / out | 9858 / 652 |
| Cost per conversation at paid prices | $0.0046 |
| Replies by model | gemini-3.5-flash-lite: 14, gemini-3.1-flash-lite: 1 |
| Not scored, because the model or network was down | 0 |

## Failures

- **35** “a vegetarian dinner without dairy under 350”: no order, although the dataset has a match
