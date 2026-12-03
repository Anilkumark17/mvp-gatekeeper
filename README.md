# GateKeeper

GateKeeper is a TypeScript and Express engine that reviews a coding request against an existing codebase and returns one of three verdicts: **Approve**, **Modify** or **Block**.

This repository is at an early stage. The foundation and the first pipeline stage, the Plan parser, are in place. No verdicts are produced **yet**.

## Status

| Area | State |
|---|---|
| Project setup (TypeScript, ESM, folder layout) | Done |
| Validated configuration | Done |
| HTTP server with `GET /health` | Done |
| Model-call layer (structured output, retry, cache) | Done, with open reliability issues |
| Step 1: skeleton and server | Done |
| Step 2: model-call layer | Done |
| Step 3: Plan parser (`plan-parser@v2`) and `POST /plan` | Done |
| Next: Context agent, starting with the Merkle tree | Not started |
| Starting function, Analyser, Planner | Not started |
| Review routes, CLI, verdicts | Not started |

## Why the foundation comes first

Every later stage depends on two things: a process that starts in a known state, and a single, predictable way to ask a model a question.

- Configuration errors should surface at startup, not halfway through a review.
- Model output is free text by default. Pipeline stages need typed data.
- A review tool that answers differently on each run is hard to trust or debug.
- Repeated calls during development cost time and API quota.

Building these once keeps the later stages focused on review logic.

## What is implemented

### Server (`src/server.ts`)

An Express app that accepts JSON bodies up to 2 MB, which leaves room for plans and code context. `GET /health` reports that the engine is up and which model it is configured to use.

### Configuration (`src/config.ts`)

Environment variables are loaded with `dotenv` and parsed with a `zod` schema into one typed `config` object.

| Variable | Default | Purpose |
|---|---|---|
| `GROQ_API_KEY` | none (required) | Groq credential |
| `GROQ_MODEL` | `qwen/qwen3-32b` | Model ID |
| `PORT` | `4317` | Server port |
| `GK_SEED` | `42` | Sampling seed |
| `GK_CONTEXT_TOKEN_LIMIT` | `6000` | Context budget, reserved for later stages |

### Model layer (`src/llm/groq.ts`)

All model access goes through one function:

```ts
callModel({ task, system, user, schema })
```

It returns data validated against the `zod` schema, typed accordingly. Pipeline stages are expected to use it and never call Groq directly. This is a convention; nothing enforces it yet.

#### One interface for every stage

Solid lines exist today. Dashed lines are planned.

```mermaid
flowchart TD
    PP["Plan parser"]
    SF["Starting function (planned)"]
    AN["Analyser (planned)"]
    PL["Planner (planned)"]
    PING["ping-llm.ts"]

    CM{{"callModel(task, system, user, schema)"}}

    PP --> CM
    SF -.-> CM
    AN -.-> CM
    PL -.-> CM
    PING --> CM

    CM --> GROQ["ChatGroq"] --> API(["Groq API"])
    CM <--> CACHE[("Cache<br/>.gatekeeper/cache")]
```

#### Inside one call

```mermaid
sequenceDiagram
    participant S as Caller
    participant C as callModel
    participant D as Disk cache
    participant G as Groq

    S->>C: task, system, user, schema
    C->>C: SHA-256 cache key
    C->>D: look up key
    alt cache hit
        D-->>C: stored answer
    else cache miss
        C->>G: prompt, schema, seed (up to 2 attempts)
        G-->>C: structured output
        C->>C: validate with schema
        C->>D: store answer
    end
    C-->>S: typed result
```

A cached answer is validated against the schema too. If every attempt fails, `callModel` throws and nothing is cached.

## Engineering decisions

| Decision | Why | Trade-off |
|---|---|---|
| TypeScript in strict mode, ESM with `NodeNext` | Catches contract errors between stages at compile time | Relative imports need the `.js` extension |
| `zod` for configuration and model output | One schema gives both runtime validation and static types | Schemas must stay expressible as JSON Schema |
| Fail fast on invalid configuration | A bad setup stops immediately | The server cannot start in a partial state |
| Single `callModel` entry point | Retry, caching and logging live in one place; changing provider touches one file | Stage-specific model settings need an extension of this function |
| Structured output instead of parsing free text | Stages receive typed objects | Depends on the model's tool-calling reliability |
| `temperature: 0` and a fixed seed | Reduces variation between runs | Does not guarantee identical output |
| SHA-256 answer cache on disk | Same input returns the same stored answer, without an API call | No expiry; delete the cache to force a fresh answer |
| Up to 2 attempts per call | Absorbs some transient failures | Observed to be insufficient for tool-call errors |
| Folder per pipeline responsibility | Gives each future stage a clear home | Most folders are still empty |

The cache key covers model, seed, task name, system prompt, user prompt and output schema. Changing any of them produces a new entry.

## Getting started

Requires Node.js (developed on v24) and a Groq API key.

```bash
npm install
```

Create `.env` in the project root:

```
GROQ_API_KEY=your-key
GROQ_MODEL=qwen/qwen3.8-27b
```

Set `GROQ_MODEL` explicitly. The built-in default, `qwen/qwen3-32b`, returned `404 model_not_found` for the key used in development.

```bash
npm run dev
curl localhost:4317/health
# {"ok":true,"model":"qwen/qwen3.8-27b"}
```

Test the model layer:

```bash
GK_DEBUG=1 npm run ping
GK_DEBUG=1 npm run ping "Add pagination to GET /users"
```

In PowerShell, run `$env:GK_DEBUG=1; npm run ping`.

The first run of a prompt logs `cache miss`; repeating it logs `cache hit`. Cached answers are stored in `.gatekeeper/cache`.

| Script | Purpose |
|---|---|
| `npm run dev` | Server with reload |
| `npm run typecheck` | Type check only |
| `npm test` | Unit and route tests |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run the compiled server |
| `npm run ping` | Exercise the model layer |

## Layout

```
src/
  server.ts      HTTP entry point
  config.ts      Validated configuration
  llm/           Model layer
  scripts/       Developer scripts
  plan-parser/ context/ engineering/ decision/
  validator/ reports/ cli/ types/      Reserved, empty
```

## Known issues

- Some model calls fail with `400 tool_use_failed`: the model calls a tool name that was not offered. Retry does not always recover.
- The default model in `src/config.ts` is unavailable, as described above.
- If `GROQ_API_KEY` is absent (not just empty), the error reads `Invalid input: expected string, received undefined` instead of `GROQ_API_KEY missing`.
- Automated tests cover plan normalisation and `POST /plan` only.

## Next steps

1. Make structured output reliable. Candidate to evaluate: JSON Schema mode instead of tool calling.
2. Fix the default model and the missing-key message.
3. Restore decisions D01 to D11 in `decision.md`.
4. Build the Context agent, starting with the Merkle tree.
