# Eval results, first run

Run on 2026-12-22 15:55 UTC against a local server, commit 83cf9df.

| Measure | Result |
| --- | --- |
| Task success, sample intents | 40 of 40 |
| Task success, own harder cases | 9 of 10 |
| Constraint violations | 0 |
| Tool calls per conversation | 3.3 |
| Time per model reply, median | 19.1 s |
| Time per model reply, 95th percentile | 45.5 s |
| Of that, on average: model / tools / rest | 12.4 s / 4.9 s / 3.9 s |
| Tokens per conversation, in / out | 12491 / 373 |
| Cost per conversation at paid prices | $0.0045 |
| Replies by model | gemini-3.1-flash-lite: 8, gemini-3.5-flash-lite: 51 |
| Not scored, because the model was unavailable | 0 |

## Failures

- **less spicy swap** “one chicken biryani, very spicy”: no order, although the dataset has a match
