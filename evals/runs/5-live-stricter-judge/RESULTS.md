# Eval results

Run on 2026-12-23 11:39 UTC against https://twiggy-genie-opal-mu.vercel.app, commit e058154.

| Measure | Result |
| --- | --- |
| Task success, sample intents | 40 of 40 |
| Task success, own harder cases | 9 of 10 |
| Constraint violations | 0 |
| Tool calls per conversation | 2.7 |
| Time per model reply, median | 1.5 s |
| Time per model reply, 95th percentile | 4.2 s |
| Of that, on average: model / tools / rest | 1.9 s / 0.1 s / 0.1 s |
| Tokens per conversation, in / out | 7485 / 80 |
| Cost per conversation at paid prices | $0.0024 |
| Replies by model | gemini-3.5-flash-lite: 58, gemini-3.1-flash-lite: 2 |
| Started over once, because the model or network was down | 0 |
| Not scored, because it was down twice | 0 |

## Failures

- **closed restaurant** “Order a biryani from Desi Darbar 65”: gave a wrong reason first
