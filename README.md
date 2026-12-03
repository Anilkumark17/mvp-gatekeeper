# GateKeeper

GateKeeper is a TypeScript engine that reviews a planned code change against an existing codebase **before** the change is written. The goal is one of three verdicts: **Approve**, **Modify** or **Block**.

The pipeline currently runs from the request to a list of evidence-checked risks. **No verdict is produced yet.**

## Status

| Step | What was built | State |
|---|---|---|
| 1-2 | Server, validated configuration, single model-call function with cache | Done |
| 3 | Plan parser and `POST /plan` (goal, limits, subtasks) | Done |
| 4 | Merkle tree change detection | Done |
| 5 | Symbol index and scored search | Done |
| 6, 6.1 | Query expansion and ranking fixes | Done |
| 7, 7.1 | Model reranker for the starting function, token budget and 429 handling | Done |
| 8, 8.1 | One-hop call graph with workspace resolution and framework entry points | Done |
| 9 | Context pack within a token budget | Done |
| 10, 10.1 | Static checks (built-in ESLint, file facts) | Done |
| 11 | Analyser (five lenses, verified evidence, NFR rules) | Built, with the open issues below |
| 12, 12.1 | Planner, `gk` CLI, 10 s review deadline, Gemini provider | Built; latency targets partly met |
| Next | Decision engine, validator, reports, LangGraph wiring | Not started |

## Pipeline

```mermaid
flowchart LR
    Q["Request"] --> PP["Plan parser"]
    PP --> QE["Query expansion"]
    QE --> S["Search over symbol index"]
    S --> R["Rerank: starting function"]
    R --> G["Call graph"]
    G --> P["Context pack"]
    P --> ST["Static checks"]
    ST --> A["Analyser"]
    N[(".gatekeeper/nfr")] --> A
    A -.-> PL["Planner (planned)"] -.-> D["Verdict (planned)"]
```

The model is used in four places: plan parsing, query expansion, reranking and analysis. Everything else is deterministic code. The rule throughout is "the model proposes, code verifies": line numbers, quotes, limit ids and rule ids are all checked by code.

Design decisions and their trade-offs are recorded in [decision.md](decision.md).

## Evaluation

### Setup

| | mvp-gatekeeper (this repository) | cal.com |
|---|---|---|
| Indexed files | 72 | 5,027 |
| Indexed symbols | 255 | 15,628 |
| Labelled queries | 5 | 5 |

Model `qwen/qwen3.8-27b` on Groq's on-demand tier, Windows 11. Measured on 3 December 2026 with the code of Step 10.1. The queries and accepted answers are in [bench/queries.json](bench/queries.json). Queries were spaced 61 seconds apart. "Cold" means live model calls and the first run of the query in that process; "warm" repeats it with cached model answers.

### Latency: indexing

| | mvp-gatekeeper | cal.com |
|---|---|---|
| Full index build | 0.7 s | 10.3 s |
| Re-index with no changes (3 runs) | 0.33-0.37 s | 0.28-0.45 s |

### Latency: one query, request to static facts

Median of 5 queries, with the range in brackets. Plan parsing and the Analyser are not included. Stage medians are taken separately, so they do not add up to the total.

| Stage | mvp cold | mvp warm | cal.com cold | cal.com warm |
|---|---|---|---|---|
| Model calls (expansion, rerank) | 7.3 s (3.2-21.4) | <0.01 s | 2.0 s (1.7-3.4) | <0.01 s |
| Index refresh and search | 0.22 s | 0.27 s | 0.76 s | 0.87 s |
| Call graph | 1.4 s (0.9-2.8) | 0.11 s | 3.7 s (2.3-7.6) | 0.65 s |
| Context pack | 0.10 s | 0.07 s | 0.12 s | 0.08 s |
| Static checks | 0.96 s | 1.18 s | 1.09 s | 0.97 s |
| **Total** | **9.5 s (5.3-25.9)** | **1.9 s (1.0-2.7)** | **7.7 s (6.4-12.1)** | **2.7 s (2.0-2.9)** |

Model time includes any rate-limit waiting and retries, which explains the 21 s case.

### Accuracy: finding the starting function

| Measure | mvp-gatekeeper | cal.com |
|---|---|---|
| Correct start after the model rerank | 5 of 5 | 5 of 5 |
| Correct first result from code search alone | 3 of 5 | 2 of 5 |
| Correct answer in the top 10 of code search | 5 of 5 | 5 of 5 |

The rerank is what moves the right function to first place.

Read these numbers with care:

- The sample is small (5 queries per repository) and the answers were labelled by hand for this project. Several queries accept more than one function.
- In the first cal.com run, the query "verify a user's password" hit the rate limit. The code fallback then chose a wrong function (4 of 5). The table uses a rerun of that query in which the model call succeeded.
- Accuracy of the call graph, the static checks and the Analyser's risks has **not** been measured.

### Reproducing

```bash
npm run bench -- . mvp-gatekeeper bench/mvp.json
npm run bench -- ../calcom calcom bench/calcom.json
```

A run makes live model calls and uses daily quota.

### Analyser: first observations

These are single live runs, not a benchmark. Analyser latency was not measured.

- "cancel booking" on cal.com gave 5 risks. All cited evidence passed verification.
- A request with two limits produced no accepted risk that referenced either limit. One risk that did was dropped because the model used a lens name outside the five allowed (`performance`).
- Groq's limits stop larger runs: 1,000 output tokens per minute and 200,000 tokens per day. Affected subtasks are marked degraded.

## Plan mode

Start the engine (`npm run dev`), then:

```bash
npm run gk -- plan "add retry with backoff to the plan parser model call"
```

GateKeeper asks its questions first, researches the code, and writes an editable plan to `.gatekeeper/plans/`. Options: `--plan <file>`, `--repo <path>`, `--out <file>`, `--deadline <s>` (default 60), `--offline`, `--no-ask`, `--open`. After editing, review it:

```bash
npm run gk -- review --plan "<plan path>" "<prompt>"
```

## Review latency

Measured 3 December 2026 with `npm run bench:latency`, 5 queries, p50 / p90.

| Run | cold | warm |
|---|---|---|
| This repository, offline | 3.6 / 5.7 s | 1.9 / 2.4 s |
| cal.com, offline | 7.7 / 15.3 s | 3.5 / 4.2 s |
| This repository, live (Gemini) | 7.5 / 9.5 s | 6.2 / 8.0 s |

Most live model stages missed their time share and fell back to code. The evaluation above was measured on Groq and has not been repeated on Gemini.

## Getting started

Requires Node.js (developed on v24), Git and a Gemini or Groq API key.

```bash
npm install
```

Create `.env`:

```
LLM_PROVIDER=gemini
GEMINI_API_KEY=your-key
GROQ_API_KEY=your-groq-key
GROQ_MODEL=qwen/qwen3.8-27b
GK_CONTEXT_TOKEN_LIMIT=4000
```

| Command | Purpose |
|---|---|
| `npm run dev` | Server with `GET /health` and `POST /plan` |
| `npm run typecheck` / `npm test` | Type check, 140 tests |
| `npm run merkle` | Change detection |
| `npm run search` | Symbol search |
| `npm run locate` | Starting function |
| `npm run graph` | Call graph |
| `npm run pack -- <repo> "<query>"` | Context pack |
| `npm run facts -- <repo> "<query>"` | Static facts |
| `npm run analyse -- <repo> "<query>" [--parse]` | Risks |
| `npm run bench -- <repo> <key> <out.json>` | Latency and accuracy |

Team rules go in the reviewed repository under `.gatekeeper/nfr/*.md`. See [docs/nfr-example.md](docs/nfr-example.md).

## Known issues

- The Analyser drops risks whose lens is spelled differently (`behavior`) or is outside the list (`performance`).
- Output-token and daily limits are not budgeted; only input tokens are.
- Model calls often fail with `tool_use_failed` and are retried in JSON mode.
- Fresh model runs can pick a different start for an ambiguous query. Cached answers are stable.
- Injected and dynamic calls are not detected by the call graph.
- The default model in `src/config.ts` is unavailable, so `GROQ_MODEL` must be set.
- Decisions D01 to D11 are missing from `decision.md`.
