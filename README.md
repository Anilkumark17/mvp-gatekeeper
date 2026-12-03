# GateKeeper

GateKeeper is a TypeScript engine that reviews a planned code change against an existing codebase **before** the change is written. The goal is one of three verdicts: **Approve**, **Modify** or **Block**.

Today GateKeeper researches a request, lists evidence-checked risks and writes a draft or editable plan. **No verdict is produced yet.**

## Status at a glance (3 December 2026)

Type check is clean, 196 of 196 tests pass and the build succeeds.

**Complete** (built and covered by tests):

- Plan parser, change detection, symbol index and search, starting-function selection
- Call graph, context pack, static checks
- Planner with code verification, `gk review`, `gk plan`, the plan-to-review loop
- Review deadline with code fallbacks, fail-fast rate limiting, local stage caches, warm-up, progress streaming
- Gemini as model provider (Groq remains selectable)

**Partly achieved:**

- Analyser: works, but the accuracy of its risks has not been measured.
- 10-second review: reviews usually finish in time, but only because model stages fall back to code. Full model quality within 10 s is not reached, and cal.com misses the latency targets.
- Parallel subtasks: parallel stage by stage, not one pipeline per subtask.
- Shorter prompts (Step 12.1, item 4): not applied, because the prompts were not supplied.

**Not started:** Decision engine and verdict (Step 14), validator, reports, LangGraph wiring.

## What was built, step by step

| Step | What was built | Decisions | State |
|---|---|---|---|
| 1-2 | Server, validated configuration, one model-call function with an answer cache | D17-D18 (D01-D11 are not recorded) | Done |
| 3 | Plan parser and `POST /plan` | D12-D16, D19-D22 | Done |
| 4 | Merkle tree change detection | D23-D28 | Done |
| 5 | Symbol index, Express routes, scored search | D29-D36 | Done |
| 6, 6.1 | Query expansion and ranking fixes | D37-D46 | Done |
| 7, 7.1 | Model reranker, token budget, 429 handling | D47-D56 | Done |
| 8, 8.1 | One-hop call graph, workspace resolution, framework entry points | D57-D71 | Done |
| 9 | Context pack within a token budget | D72-D84 | Done |
| 10, 10.1 | Built-in ESLint checks and file facts | D85-D93 | Done; dependency-cruiser and npm audit deferred |
| 11, 11.1 | Analyser: five lenses, verified evidence, NFR rules, quotas | D94-D109 | Built; accuracy not measured |
| 12 | Planner, `POST /review`, `gk review` | D110-D116 | Done |
| 12.1 | Gemini, 10 s deadline, caches, warm-up, streaming, latency benchmark | D117-D128 | Partly achieved |
| 13 | `gk plan`: questions, research, Markdown plan, review of that plan | D129-D134 | Done; link opening in the editor not confirmed |
| 14 | Decision engine | | Not started |

## Main decisions

[decision.md](decision.md) records each decision with its context, the rejected alternatives and the consequences.

| Area | Decision |
|---|---|
| Trust | The model proposes and code verifies: quotes, line numbers, files, symbols, risk ids and rule ids are checked (D12, D96, D111, D132). |
| Recommendation | Code, not the model, chooses the recommended review approach (D112). |
| Change detection | A Merkle tree over git blob hashes; indexes live inside the reviewed repository (D25-D27, D31). |
| Retrieval | Search the symbol index first, then let the model rerank and return indexes only (D47, D49). |
| Call graph | TypeScript LanguageService, one hop, with a text fallback on timeout (D57, D60, D61). |
| Context | A 4000-token pack; omitted items are recorded (D72, D76). |
| Static checks | A built-in ruleset; the target repository's lint config is ignored (D85, D93). |
| Failure | A stage that cannot finish falls back to code and is marked degraded (D56, D101, D113). |
| Provider | Gemini by default in this setup; no fallback API key (D117, D119). |
| Time | Review has a 10 s deadline (speed first), plan mode 60 s (quality first) (D118, D130). |
| Planning | Plan mode asks questions before research and writes an editable plan (D129, D133). |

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
    A --> PL["Planner"]
    PL --> OUT["gk review / gk plan"]
    OUT -.-> D["Verdict (not built)"]
```

The model is used for plan parsing, query expansion, reranking, analysis and planning. Everything else is deterministic code.

## Evaluation

The measurements in this section were taken on Groq at Step 10.1. For current review latency, see [Review latency](#review-latency).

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
| `npm run dev` | Engine: `GET /health`, `POST /plan`, `POST /review`, `POST /plan-doc` |
| `npm run gk -- review "<prompt>"` | Review a planned change (engine must be running) |
| `npm run gk -- plan "<prompt>"` | Write an editable plan (engine must be running) |
| `npm run typecheck` / `npm test` / `npm run build` | Type check, 196 tests, compile to `dist/` |
| `npm run merkle` / `search` / `locate` / `graph` | Change detection, symbol search, starting function, call graph |
| `npm run pack -- <repo> "<query>"` | Context pack |
| `npm run facts -- <repo> "<query>"` | Static facts |
| `npm run analyse -- <repo> "<query>" [--parse]` | Risks |
| `npm run usage` | Model tokens used today |
| `npm run bench -- <repo> <key> <out.json>` | Latency and accuracy |
| `npm run bench:latency -- <repo> [--offline]` | Whole-review latency |

Useful settings: `GK_REVIEW_DEADLINE_S` (10), `GK_PLAN_DEADLINE_S` (60), `GK_WARM_REPOS`, `GK_PARALLEL_SUBTASKS` (1), `GK_DEBUG`.

Team rules go in the reviewed repository under `.gatekeeper/nfr/*.md`. See [docs/nfr-example.md](docs/nfr-example.md).

## Known issues

- No verdict is produced yet.
- Most live model stages miss their 10 s review shares on Gemini and fall back to code.
- Accuracy has not been re-measured on Gemini.
- The engine listens on all network interfaces without authentication. Run it only on a trusted network.
- Plan verification does not check the code in a step's sketch.
- Injected and dynamic calls are not detected by the call graph.
- Decisions D01 to D11 are missing from `decision.md`.
