# Engineering decisions

D01 to D11 are referenced by the build steps but are not recorded in this file.

## Index

| ID | Decision | Status |
|---|---|---|
| D12 | Code assigns ids and verifies limit quotes | Accepted |
| D13 | Prompt version is part of the task name | Accepted |
| D14 | Server accepts plan content, not file paths | Accepted |
| D15 | vitest for unit tests of deterministic code | Accepted |
| D16 | Subtasks capped at 8 | Accepted |
| D17 | ChatGroq forwards seed as a call option | Accepted |
| D18 | LangGraph installed early | Accepted |
| D19 | Limit kind and deterministic constraint guard | Accepted |
| D20 | Injectable route dependencies | Accepted |
| D21 | Engine default port 4318 | Accepted |
| D22 | Known issues in plan-parser@v2 | Partially superseded by D107 |
| D23 | Retrieval matches names and synonyms, not behaviour | Accepted |
| D24 | Repository files are read in place from an absolute repoRoot | Accepted |
| D25 | Merkle leaves use git blob hashes | Accepted |
| D26 | Dirty files come from git status plus batched hashing | Accepted |
| D27 | Snapshot lives inside the target repository | Accepted |
| D28 | git runs through execFile with NUL-separated output | Accepted |
| D29 | Parse one file at a time with createSourceFile | Accepted |
| D30 | TypeScript 6 as a runtime dependency | Accepted |
| D31 | Symbol index stored in the target repository | Accepted |
| D32 | Express routes detected by call pattern | Accepted |
| D33 | Route handlers resolved by name | Accepted |
| D34 | Search scoring weights and confidence threshold | Accepted |
| D35 | Search terms are plain tokens for now | Accepted |
| D36 | Known ranking issues from Step 5 | Partially superseded by D44 |
| D37 | One expansion call per plan | Accepted |
| D38 | Variants weighted 0.7 and groups scored by maximum | Accepted |
| D39 | The developer's own tokens are always searched | Accepted |
| D40 | searchIndex accepts strings or term groups | Accepted |
| D41 | Lenient raw schema, caps applied in code | Accepted |
| D42 | Phrase variants and a minimum variant length of 4 | Accepted |
| D43 | query-expander@v2 asks for true synonyms only | Accepted |
| D44 | Test, kind and file-role adjustments | Accepted |
| D45 | No variant blocklist | Accepted |
| D46 | VARIANT_WEIGHT stays at 0.7 | Accepted |
| D47 | Retrieve then rerank | Accepted |
| D48 | Verbatim reranker prompt with leaf hashes | Accepted |
| D49 | The model returns indexes only | Accepted |
| D50 | MIN_CANDIDATE_SCORE = 3 | Accepted |
| D51 | Starting function fallback rules | Accepted |
| D52 | callModel owns the token budget and retries | Accepted |
| D53 | 429 backoff order | Accepted |
| D54 | tool_use_failed falls back to JSON mode once | Accepted |
| D55 | starting-function@v2 with compact blocks | Accepted |
| D56 | Degraded results are flagged | Accepted |
| D57 | Lazy LanguageService per tsconfig | Accepted |
| D58 | Three resolution levels | Accepted |
| D59 | Text matching when no typed caller is found | Superseded by D63 |
| D60 | One hop with caps | Accepted |
| D61 | Timeout and text fallback | Accepted |
| D62 | Known limit without installed packages | Accepted |
| D63 | An empty reference result is an answer | Accepted |
| D64 | Framework entry points are recorded | Accepted |
| D65 | Tests are not callers | Accepted |
| D66 | Unique-name resolution counts production symbols only | Accepted |
| D67 | Externals classified by import specifier and globals | Accepted |
| D68 | Workspace resolution for monorepos without node_modules | Accepted |
| D69 | Top-level constants resolve by type | Accepted |
| D70 | Module resolution is cached per language service | Accepted |
| D71 | GK_GRAPH_TIMEOUT_MS = 60000 | Accepted |
| D72 | GK_CONTEXT_TOKEN_LIMIT = 4000 | Accepted |
| D73 | Qwen3-family tokenizer through transformers.js | Accepted |
| D74 | Pack priority and form ladder | Accepted |
| D75 | Line-number rendering contract | Accepted |
| D76 | Omitted items are recorded | Accepted |
| D77 | Header says no typed callers found | Accepted |
| D78 | runContextAgent is the single entry point | Accepted |
| D79 | core.autocrlf false in fixture repos | Accepted |
| D80 | Known issues from the Step 7.1 live run | Accepted |
| D81 | Pack rules the specification left open | Accepted |
| D82 | Token estimate is chars/3.1 | Accepted |
| D83 | callModel counts with an already loaded Qwen tokenizer | Accepted |
| D84 | Pack blocks merge by line range | Accepted |
| D85 | Built-in eslint ruleset; the target repo's config is ignored | Accepted |
| D86 | Lint only pack files and keep only findings inside pack ranges | Accepted |
| D87 | File facts definitions | Partially superseded by D92 |
| D88 | dependency-cruiser and npm-audit are deferred | Accepted |
| D89 | STATIC_FACTS_TOKEN_CAP = 400 | Partially superseded by D90 |
| D90 | Facts text is findings-first and compact, capped at 500 tokens | Accepted |
| D91 | Finding sort order | Accepted |
| D92 | Test files are matched by name and location | Accepted |
| D93 | eslint-disable comments in target repos are ignored | Accepted |
| D94 | Five analyser lenses, one call per subtask | Accepted |
| D95 | analyser@v1 uses the specified prompt in plan-mode framing | Accepted |
| D96 | Evidence is verified against the rendered pack lines | Accepted |
| D97 | Severity rubric | Accepted |
| D98 | NFR file format and selection | Accepted |
| D99 | ANALYSER_INPUT_CAP = 5600 and trimming order | Accepted |
| D100 | The Analyser uses JSON mode first | Accepted |
| D101 | Degraded fallback built from static findings | Accepted |
| D102 | Static facts list each file once | Accepted |
| D103 | Output and daily token quotas are tracked in callModel | Accepted |
| D104 | Lens synonyms are mapped before validation | Accepted |
| D105 | analyser@v2: limit rules, 6 risks, maxTokens 1200 | Accepted |
| D106 | Code checks mitigations against scope limits | Accepted |
| D107 | plan-parser@v3 drops limit-only subtasks | Accepted |
| D108 | Max output tokens per task | Accepted |
| D109 | Usage seed, scope-guard negation and offline mode | Accepted |
| D110 | The Planner: two approaches from a digest | Accepted |
| D111 | Planner output is verified by code | Accepted |
| D112 | Code chooses the recommended approach | Accepted |
| D113 | Degraded Planner results | Accepted |
| D114 | POST /review runs the whole pipeline | Accepted |
| D115 | gk is a thin CLI client | Accepted |
| D116 | A second Groq key is a fallback on 429 | Superseded by D119 |
| D117 | Gemini is the model provider | Accepted |
| D118 | A review has a deadline with stage budgets | Accepted |
| D119 | Fail fast on rate limits; no fallback key | Accepted |
| D120 | Output reservation by typical size | Accepted |
| D121 | Prompt rewrite not applied | Accepted |
| D122 | Local stage caches | Accepted |
| D123 | Engine warm-up | Accepted |
| D124 | Speculative call graph | Accepted |
| D125 | Parallel subtasks stage by stage | Accepted |
| D126 | NDJSON progress | Accepted |
| D127 | Latency benchmark | Accepted |
| D128 | Latency targets | Accepted |
| D129 | Plan mode is a first-class command | Accepted |
| D130 | Separate deadlines for plan and review | Accepted |
| D131 | planner-doc@v1 | Accepted |
| D132 | Plan steps are verified by code | Accepted |
| D133 | Plan file location, front matter and links | Accepted |
| D134 | Plan to review loop | Accepted |

## D12: Code assigns ids and verifies limit quotes

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 3
- **Context:** Model output can invent constraints or ids.
- **Decision:** The model proposes, code verifies. Code assigns L and S ids and drops any limit whose quote is not in its stated source (whitespace collapsed).
- **Alternatives rejected:** Trusting model-assigned ids and quotes.
- **Consequences:** A real limit with a paraphrased quote is dropped and counted in droppedLimits. The check proves the quote exists, not that the text describes it.

## D13: Prompt version is part of the task name

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 3
- **Context:** Cached answers must not survive a deliberate prompt change.
- **Decision:** The task name carries a version, such as plan-parser@v1. It is part of the cache key.
- **Alternatives rejected:** Clearing the cache manually.
- **Consequences:** The version is bumped by hand.

## D14: Server accepts plan content, not file paths

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 3
- **Context:** Reading client-supplied paths would expose server files.
- **Decision:** POST /plan takes markdown content. The CLI will read plan.md.
- **Alternatives rejected:** A planPath field.
- **Consequences:** Larger request bodies, capped at 20000 characters.

## D15: vitest for unit tests of deterministic code

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 3
- **Context:** Deterministic code needs tests that never call the model.
- **Decision:** Use vitest.
- **Alternatives rejected:** Jest (extra ESM and TypeScript setup), node:test.
- **Consequences:** One more dev dependency.

## D16: Subtasks capped at 8

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 3
- **Context:** Analyser cost scales per subtask.
- **Decision:** Keep the first 8 unique subtasks and report truncatedSubtasks. The model schema allows 12.
- **Alternatives rejected:** No cap.
- **Consequences:** Work beyond the eighth subtask is not reviewed.

## D17: ChatGroq forwards seed as a call option

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 2
- **Context:** It was unknown whether ChatGroq sends seed to Groq.
- **Decision:** The installed @langchain/groq sets seed from options.seed in invocationParams. callModel passes config.GK_SEED at invoke time. Outgoing requests were observed with seed 42.
- **Alternatives rejected:** Relying only on the D06 cache.
- **Consequences:** A seed reduces variation but does not guarantee identical output. The D06 cache still gives repeatability.

## D18: LangGraph installed early

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 3
- **Context:** @langchain/langgraph was installed before the pipeline-wiring step.
- **Decision:** Record it as installed early and unused until D09 is implemented.
- **Alternatives rejected:** Uninstalling and reinstalling later.
- **Consequences:** An unused dependency until then.

## D19: Limit kind and deterministic constraint guard

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 3
- **Context:** Plan steps were returned as limits. Quote checking cannot catch this.
- **Decision:** Each limit has a kind. Code rejects a limit whose quote has no constraint marker, or is contained in a subtask title or intent, and counts it in rejectedLimits. Supersedes nothing; tightens D12.
- **Alternatives rejected:** A prompt-only fix.
- **Consequences:** A real limit worded without a marker, or repeated inside a subtask intent, is rejected.

## D20: Injectable route dependencies

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 3
- **Context:** The 502 path could not be tested without calling the model.
- **Decision:** createPlanRouter(deps = { parsePlan }), added for testability.
- **Alternatives rejected:** Testing only through module mocks.
- **Consequences:** Routers are built by a factory.
## D21: Engine default port 4318
- Date: 2026-12-03
- Status: Accepted
- Step: 3.1
- Context: Port 4317 is held by the earlier GateKeeper v0.4.0 build, which restarts automatically.
- Decision: Run the engine on 4318 through PORT in .env.
- Alternatives rejected: Killing the old process each session (it respawns).
- Consequences: The gk CLI must read the engine URL from config, not hard-code 4317.

## D22: Known issues in plan-parser@v2
- Date: 2026-12-03
- Status: Accepted
- Step: 3.1
- Context: Live run on "Add rate limiting to /login..." produced a subtask that only restates limits ("Verify scope and performance constraints") and returned no openQuestions despite unspecified rate-limit key and threshold.
- Decision: Defer the fix to the prompt-tuning step (build step 18). Do not block the Context agent.
- Alternatives rejected: Tuning now, before the Context agent and Analyser exist to show which subtask granularity works best.
- Consequences: Track as open. Planned fix: plan-parser@v3 prompt plus a code guard that drops subtasks matching /^(verify|ensure|check)\b/ whose content only restates limits.

## D23: Retrieval matches names and synonyms, not behaviour
- Date: 2026-12-03
- Status: Accepted
- Step: 5 (Index search)
- Context: Code with meaningless names (x.js, const x) cannot be found by name search. Behaviour fingerprints (calls, reads, literals) would handle it but add significant indexing work.
- Decision: v1 searches symbol names, file paths and route strings, with Qwen query expansion for name synonyms only. When the top candidate score is below threshold, add an openQuestion asking the developer for the file.
- Alternatives rejected:
  - Behaviour fingerprints: handles a rare case at high build cost.
  - Local embeddings: extra model and setup, deferred.
- Consequences: Meaningless names require one clarification round. Fingerprints can be added later behind the same candidate-scoring interface without changing later stages.

## D24: Repository files are read in place from an absolute repoRoot

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 4
- **Context:** The engine runs locally (D01). D14 sends plan content, but a repository is too large to send.
- **Decision:** The engine reads the target repository from an absolute repoRoot on the local machine. It must be the repository top level.
- **Alternatives rejected:** Uploading file contents; accepting a subfolder (git status and ls-files use different path bases there).
- **Consequences:** Works only when engine and repository share a machine. A route that accepts repoRoot must restrict who can call it.

## D25: Merkle leaves use git blob hashes

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 4
- **Context:** Change detection must skip unchanged folders.
- **Decision:** Leaves use git blob hashes. Directories use sha256 over their sorted "name:hash" children.
- **Alternatives rejected:** Hashing every file ourselves; comparing modification times.
- **Consequences:** Unchanged tracked files need no read. Mode-only changes are not detected.

## D26: Dirty files come from git status plus batched hashing

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 4
- **Context:** The tree must match the working tree, not only the index.
- **Decision:** Use git status --porcelain=v1 -z with a single git hash-object --stdin-paths.
- **Alternatives rejected:** git diff alone (misses untracked files); one process per file.
- **Consequences:** Ignored files are invisible. Submodules keep their index commit. A path containing a newline is not supported.

## D27: Snapshot lives inside the target repository

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 4
- **Context:** Each run needs the previous tree.
- **Decision:** Store <repo>/.gatekeeper/index/merkle.json, written atomically, with GateKeeper's own .gitignore. Paths under .gatekeeper/ are excluded from the tree.
- **Alternatives rejected:** A central store outside the repository; editing the user's root .gitignore.
- **Consequences:** Running the engine writes into the target repository.

## D28: git runs through execFile with NUL-separated output

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 4
- **Context:** Paths contain spaces and the engine runs on Windows.
- **Decision:** Use execFile, never a shell, and -z output.
- **Alternatives rejected:** exec with a quoted command string.
- **Consequences:** hash-object input is still newline separated.

## D29: Parse one file at a time with createSourceFile

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 5
- **Context:** The index must stay incremental.
- **Decision:** Use ts.createSourceFile per file, not a ts.Program. The cross-file call graph is left to the call-graph step.
- **Alternatives rejected:** ts.Program with a type checker.
- **Consequences:** No type or import resolution.

## D30: TypeScript 6 as a runtime dependency

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 5
- **Context:** typescript 7.0.2 does not export createSourceFile; its JavaScript API is under unstable paths.
- **Decision:** Depend on typescript ^6 in dependencies. tsc for typecheck and build is therefore version 6 too.
- **Alternatives rejected:** The TypeScript 7 unstable API; installing 6 under an alias beside 7.
- **Consequences:** Typecheck runs on 6, not 7. Revisit when 7 has a stable API.

## D31: Symbol index stored in the target repository

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 5
- **Context:** Search needs the index across runs.
- **Decision:** Store .gatekeeper/index/symbols.json, written atomically. Rebuild in full when its rootHash does not match the previous Merkle snapshot.
- **Alternatives rejected:** Rebuilding on every run; trusting a stored index without a check.
- **Consequences:** Any other Merkle run between index updates forces a full build. A change to the extractor does not invalidate a stored index.

## D32: Express routes detected by call pattern

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 5
- **Context:** No type information is available to identify routers.
- **Decision:** Treat <identifier>.<get|post|put|patch|delete|all|use>(<string>, ...) as a route.
- **Alternatives rejected:** Tracking where each router object is created.
- **Consequences:** False positives on other objects, such as a map's get, are accepted in v1. Chained router.route() calls are missed.

## D33: Route handlers resolved by name

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 5
- **Context:** Handlers are often imported from another file.
- **Decision:** Match a handler to a symbol in the route file first; otherwise to any exported symbol with that name. A property access matches methods named by its last segment.
- **Alternatives rejected:** Same-file matching only (misses imported handlers); import resolution.
- **Consequences:** Equal names in different files all receive the route score.

## D34: Search scoring weights and confidence threshold

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 5
- **Context:** Ranking must be deterministic and explainable.
- **Decision:** Per term, the best of route 6, name 5, path 3, name substring 2, params or doc 1. Bonuses: exported 1, handles a route 2, changed file 2. Only symbols with a term match are candidates. LOW_CONFIDENCE_SCORE = 6.
- **Alternatives rejected:** Embeddings; model-based ranking.
- **Consequences:** Route and name matches beat path matches, and changed files are boosted. Weights are untuned. On a first run every file counts as changed, which can lift a weak match over the threshold.

## D35: Search terms are plain tokens for now

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 5
- **Context:** D23 plans query expansion.
- **Decision:** Terms are tokens of the subtask text minus stopwords. Expansion will add synonyms next without changing searchIndex.
- **Alternatives rejected:** Model calls inside searchIndex.
- **Consequences:** Synonyms are not matched yet.

## D36: Known ranking issues from Step 5

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 5
- **Context:** Observed on this repository and cal.com. On cal.com all of the top 10 tie at score 11; their order is alphabetical by file and carries no meaning. Modules, outputs, DTOs and UI components rank the same as services. Symbols from test files are ranked as candidates. NestJS decorator routes (@Controller, @Get, @Post) are not detected, so the route bonus never applies on cal.com. The cold full-build time on cal.com has not been measured (a full index build with an existing Merkle snapshot took 38749 ms).
- **Decision:** Defer the fixes to the tuning step. Planned: kind adjustments, a test-file penalty, optional NestJS route detection, and measuring the cold build.
- **Alternatives rejected:** Tuning now, before later stages show what ranking they need.
- **Consequences:** Candidate order is weak on large repositories until tuned.

## D37: One expansion call per plan

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 6
- **Context:** Every subtask needs synonyms (D23: names only, no behaviour fingerprints).
- **Decision:** Make one model call covering all subtasks, cached on the full plan text.
- **Alternatives rejected:** A call per subtask.
- **Consequences:** Cheaper, but any change to one subtask invalidates the whole answer, and one bad response affects all subtasks.

## D38: Variants weighted 0.7 and groups scored by maximum

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 6
- **Context:** Synonyms must not outrank the developer's own words.
- **Decision:** A variant match scores 0.7 of its weight. A group scores the maximum over its members.
- **Alternatives rejected:** Summing members; equal weights.
- **Consequences:** No synonym inflation. A variant route match (4.2) is below LOW_CONFIDENCE_SCORE without bonuses.

## D39: The developer's own tokens are always searched

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 6
- **Context:** The model can skip words or fail.
- **Decision:** Every token of a subtask's title and intent has a group. The 6-group cap limits model groups only. If the call fails, search uses base terms and reports failed: true.
- **Alternatives rejected:** Applying the cap to all groups; failing the request.
- **Consequences:** A subtask can have more than 6 groups, and generic words from the intent add score.

## D40: searchIndex accepts strings or term groups

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 6
- **Context:** Existing callers pass plain strings.
- **Decision:** searchIndex takes string[] or TermGroup[]; a string is a group without variants.
- **Alternatives rejected:** A second search function.
- **Consequences:** Backward compatible.

## D41: Lenient raw schema, caps applied in code

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 6.1
- **Context:** A strict schema made a generous model answer fail the whole expansion.
- **Decision:** The raw schema allows 20 variants and 12 groups. normalizeExpansion keeps 5 variants and 6 model groups; the developer's own groups are never capped (D39). Supersedes the strict-cap behaviour noted in the Step 6 report.
- **Alternatives rejected:** Keeping validation caps equal to output caps.
- **Consequences:** Answers beyond the raw limits still fail.

## D42: Phrase variants and a minimum variant length of 4

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 6.1
- **Context:** Splitting sign-in left the broad token sign. Short variants such as res added noise.
- **Decision:** A multi-token variant is kept as a phrase and matches a field only if all its tokens are there. Single-token variants under 4 characters are dropped.
- **Alternatives rejected:** Splitting phrases into tokens; keeping short variants.
- **Consequences:** Phrases do not match by substring. Real short names such as pk are dropped.

## D43: query-expander@v2 asks for true synonyms only

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 6.1
- **Context:** v1 returned related concepts such as slot and hold for reservation.
- **Decision:** The prompt asks for interchangeable names only, at most 5, with the slot counter-example.
- **Alternatives rejected:** A code blocklist.
- **Consequences:** Prompt guidance only: the model can still return related words.

## D44: Test, kind and file-role adjustments

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 6.1
- **Context:** Tests, fixtures and declarations ranked level with services. Partially supersedes D36.
- **Decision:** TEST_PENALTY -6, KIND_ADJUST (class -1, others +1), FILE_ROLE_PENALTY -2. Applied only to matched symbols, floor 0, shown in reasons.
- **Alternatives rejected:** Waiting for the tuning step; excluding tests from the index.
- **Consequences:** Weights are untuned. A search for test code is penalised too.

## D45: No variant blocklist

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 6.1
- **Context:** The model returned the variant hold despite the prompt.
- **Decision:** Add no blocklist. Such variants only add recall noise, and the reranker removes it.
- **Alternatives rejected:** A code blocklist.
- **Consequences:** Candidate lists can contain unrelated matches.

## D46: VARIANT_WEIGHT stays at 0.7

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 6.1
- **Context:** A synonym match ranks below a literal match in code order.
- **Decision:** Keep 0.7. Keyword search optimises recall, and the reranker optimises order.
- **Alternatives rejected:** Raising the weight.
- **Consequences:** A target found only by synonym relies on the reranker to move up.

## D47: Retrieve then rerank

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 7
- **Context:** Keyword scores tie and cannot judge intent.
- **Decision:** Code recalls the top 40, and the model orders them and picks the start. The Starting function box is the reranker.
- **Alternatives rejected:** More scoring heuristics; sending the whole repository to the model.
- **Consequences:** A target outside the top 40 cannot be recovered. One model call per subtask.

## D48: Verbatim reranker prompt with leaf hashes

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 7
- **Context:** Cached rankings must not outlive the code they describe.
- **Decision:** The prompt is versioned as starting-function@v1 and each block carries the file's leaf hash, so the cache is valid only while those files are unchanged.
- **Alternatives rejected:** Caching on names alone.
- **Consequences:** Any change to a candidate file or its code score causes a new call.

## D49: The model returns indexes only

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 7
- **Context:** The model could invent files or symbols (D07 pattern).
- **Decision:** The model returns indexes, never paths. Code maps and checks them. normalizeRerank also takes the subtask title and lowConfidence for its default question and fallback.
- **Alternatives rejected:** Returning ids.
- **Consequences:** The model cannot propose code that search missed.

## D50: MIN_CANDIDATE_SCORE = 3

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 7
- **Context:** Penalised candidates with scores near 0 filled the top 10.
- **Decision:** Drop candidates below 3 after all adjustments, and compute topScore and lowConfidence from the rest.
- **Alternatives rejected:** Keeping every match.
- **Consequences:** A lone weak match (score 1 or 2) is no longer shown.

## D51: Starting function fallback rules

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 7
- **Context:** The model can fail, and search can find nothing.
- **Decision:** No candidates: no model call, source no-candidates, confidence low with a question. Model failure or no valid index: top 10 in code order, confidence low if search was low, else medium.
- **Alternatives rejected:** Failing the request.
- **Consequences:** A fallback ranking has no model reasons.

## D52: callModel owns the token budget and retries

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 7.1
- **Context:** A single rerank used most of the 7000 input tokens per minute, and nothing waited.
- **Decision:** callModel keeps an in-memory rolling 60-second budget at 90% of GROQ_ITPM_LIMIT, estimating chars/3.5 until the tokenizer step and recording actual usage when available. An oversized call throws. LangChain retries are off.
- **Alternatives rejected:** LangChain withRetry and AsyncCaller retries; a persistent budget.
- **Consequences:** The estimate is rough. The budget is per process, so separate processes rely on 429 handling.

## D53: 429 backoff order

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 7.1
- **Context:** The provider states how long to wait.
- **Decision:** Use the retry-after header, then the message, then 20s, plus 1s, up to GK_MAX_RETRIES.
- **Alternatives rejected:** Fixed or exponential backoff.
- **Consequences:** A very long stated wait, such as a daily limit, blocks for that long.

## D54: tool_use_failed falls back to JSON mode once

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 7.1
- **Context:** The model sometimes produces an invalid tool call.
- **Decision:** On that 400, retry once with jsonMode and the schema in the system prompt. Validate with the same schema and cache under the same key.
- **Alternatives rejected:** Repeating the same tool call; using JSON mode always.
- **Consequences:** A second request is spent on those failures.

## D55: starting-function@v2 with compact blocks

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 7.1
- **Context:** The rerank prompt was too large.
- **Decision:** Send RERANK_LIMIT = 25 candidates with a shared root prefix, signatures cut at 120 and no empty routes field. Supersedes D47's top-40 figure for the rerank input only; search still recalls 40.
- **Alternatives rejected:** Keeping 40 candidates.
- **Consequences:** A target ranked 26 to 40 by code can no longer be picked.

## D56: Degraded results are flagged

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 7.1
- **Context:** A fallback looked like a normal result.
- **Decision:** StartResult and Expansion carry degraded and degradedReason, and reports must show them. The verdict policy for degraded runs is decided in the decision-engine step.
- **Alternatives rejected:** Logging only.
- **Consequences:** Every consumer must handle the flag.

## D57: Lazy LanguageService per tsconfig

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8
- **Context:** A monorepo is too large to load whole.
- **Decision:** One LanguageService per tsconfig, using only its compilerOptions and starting from the start file. Callers are found by adding git grep candidate files.
- **Alternatives rejected:** A ts.Program over the tsconfig file list.
- **Consequences:** A caller whose package uses other path aliases may not resolve. The service stays in memory for the life of the process.

## D58: Three resolution levels

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8
- **Context:** Consumers must know how sure an edge is.
- **Decision:** type, name and unresolved. Name resolution needs a unique name in the index. Externals are kept separate. A definition that is not an indexed symbol is unresolved; an import alias is treated as no definition. Callees come from the body only, not decorators.
- **Alternatives rejected:** Reporting only typed edges.
- **Consequences:** Some real callees are listed without a symbol.

## D59: Text matching when no typed caller is found

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8
- **Context:** Calls through injected objects such as deps.parsePlan are not linked by findReferences.
- **Decision:** If findReferences yields no call site, scan the candidate files by name and mark the edges name. Declarations are skipped.
- **Alternatives rejected:** Returning no callers.
- **Consequences:** Name edges can be false, especially for common method names and framework entry points that have no caller in the code.

## D60: One hop with caps

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8
- **Context:** The context budget is limited.
- **Decision:** One hop each way: 15 callers, 20 callees, 20 externals, 60 candidate files.
- **Alternatives rejected:** Deeper or unlimited traversal.
- **Consequences:** Candidate files are capped in path order, so a real caller can be cut.

## D61: Timeout and text fallback

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8
- **Context:** The graph must always return.
- **Decision:** Run under one time limit; on timeout or error use a text scan and set degraded and degradedReason (same pattern as D56).
- **Alternatives rejected:** Failing the request.
- **Consequences:** The language service is synchronous, so the limit is best effort and can be exceeded.

## D62: Known limit without installed packages

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8
- **Context:** The cal.com clone has no node_modules.
- **Decision:** Accept that cross-package @scope imports may resolve only by name, or not at all.
- **Alternatives rejected:** Installing packages in the target repository.
- **Consequences:** Fewer type edges in such repositories, and externals are not recognised.

## D63: An empty reference result is an answer

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8.1
- **Context:** A framework entry point has no caller in code, and the fallback invented 15.
- **Decision:** Use the text fallback only when the LanguageService throws, times out or finds no symbol at the name. Supersedes D59.
- **Alternatives rejected:** Falling back on any empty result.
- **Consequences:** Calls that types do not link, such as deps.parsePlan, now show no caller.

## D64: Framework entry points are recorded

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8.1
- **Context:** Decorated methods and route handlers are called by the framework.
- **Decision:** CallGraph.entry holds the decorator text (with the class's @Controller) or the Express route.
- **Alternatives rejected:** Treating the framework as an unknown caller.
- **Consequences:** Only the listed decorator names are recognised.

## D65: Tests are not callers

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8.1
- **Context:** Test calls crowded out production callers.
- **Decision:** Exclude test-file callers and count them in testCallers, using isTestPath.
- **Alternatives rejected:** Listing tests last.
- **Consequences:** A change that only tests call shows no callers.

## D66: Unique-name resolution counts production symbols only

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8.1
- **Context:** Duplicates in tests blocked resolution.
- **Decision:** Only non-test symbols count.
- **Alternatives rejected:** Counting all symbols.
- **Consequences:** A callee that exists only in tests is not resolved by name.

## D67: Externals classified by import specifier and globals

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8.1
- **Context:** Library calls were listed as unresolved callees.
- **Decision:** An unresolved or outside-repository callee imported from a non-relative, non-workspace, non-alias specifier is external with that package name. Listed globals have module global.
- **Alternatives rejected:** Leaving them unresolved.
- **Consequences:** A broken internal alias outside tsconfig paths would be called external.

## D68: Workspace resolution for monorepos without node_modules

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8.1
- **Context:** Cross-package imports did not resolve.
- **Decision:** Map tracked package.json names to directories (shortest path wins). After ts.resolveModuleName fails, try <path> with .ts .tsx .js .jsx .mts .cts .d.ts, then <path>/index with the same; with no subpath <dir>/src/index then <dir>/index. These edges are type.
- **Alternatives rejected:** Installing dependencies in the target repository.
- **Consequences:** package.json exports maps are ignored. The map is not refreshed during a process.

## D69: Top-level constants resolve by type

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8.1
- **Context:** callModel is a constant built by a factory, so the index has no symbol for it.
- **Decision:** A callee whose definition is a top-level variable is resolution type with symbol null.
- **Alternatives rejected:** Name matching (there is no symbol with that name); indexing every constant.
- **Consequences:** Such an edge has no symbol to read.

## D70: Module resolution is cached per language service

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 8.1
- **Context:** With workspace resolution, a cold cal.com graph loaded 2083 files and took 25323 ms, over the 20000 ms limit.
- **Decision:** Use ts.createModuleResolutionCache and memoize workspace lookups, both cleared on each call. The time limit is unchanged.
- **Alternatives rejected:** Raising the time limit; resolving only the start file's imports.
- **Consequences:** Cold time measured at about 11000 ms, and 14449 to 16606 ms through the script. The margin is small, and a first run with cold disk caches can still time out.

## D71: GK_GRAPH_TIMEOUT_MS = 60000

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** Before the resolution cache (D70), cold cal.com runs took 33-41s and timed out at 20s. After D70, cold runs measure 11-17s.
- **Decision:** runContextAgent passes GK_GRAPH_TIMEOUT_MS, default 60000, as the safety margin. The long-running Express engine (D01) keeps LanguageServices warm across requests, so only the first request of a session pays the cold cost.
- **Alternatives rejected:** Keeping 20000.
- **Consequences:** A hung graph can take a minute to fall back.

## D72: GK_CONTEXT_TOKEN_LIMIT = 4000

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** A Groq on-demand call must stay under 90% of 7000 input tokens per minute (D52), including the Analyser's system prompt.
- **Decision:** Set 4000 in .env, which leaves room for that prompt. Groq's Dev tier would allow 6000.
- **Alternatives rejected:** 6000 on the on-demand tier.
- **Consequences:** Less code per pack. The default in config.ts is still 6000, so .env must set the value.

## D73: Qwen3-family tokenizer through transformers.js

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** The estimate is rough and packs must respect a token budget.
- **Decision:** Load GK_TOKENIZER (default Qwen/Qwen3-8B) with AutoTokenizer: tokenizer files only, cached under .gatekeeper/models, once per process. Fall back to the estimate.
- **Alternatives rejected:** chars/3.5 only; a JavaScript tokenizer for another model.
- **Consequences:** It approximates the tokenizer of the Groq-served model. The first run needs network access, and the library adds a large dependency.

## D74: Pack priority and form ladder

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** The budget cannot hold everything.
- **Decision:** Fill in order: start, callees (type before name), callers, related, externals. Each tries full, then trimmed, then signature, then is omitted.
- **Alternatives rejected:** Splitting the budget evenly.
- **Consequences:** Later roles are dropped first.

## D75: Line-number rendering contract

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** The Analyser cites lines and the Validator checks them.
- **Decision:** Every code line is rendered as NNNNN| code with its real 1-based number.
- **Alternatives rejected:** Unnumbered snippets.
- **Consequences:** The numbers cost tokens, and the format cannot change without changing both consumers.

## D76: Omitted items are recorded

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** Reports must show what GateKeeper did not see.
- **Decision:** Each pack lists omitted items with a reason, including unresolved callees.
- **Alternatives rejected:** Dropping them silently.
- **Consequences:** Reports must surface the list.

## D77: Header says no typed callers found

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** Injected and dynamic calls are invisible to the type search (seen on parsePlan).
- **Decision:** The header says no typed callers found, never unused or no callers.
- **Alternatives rejected:** Saying the symbol has no callers.
- **Consequences:** The Analyser is told the limit of the search.

## D78: runContextAgent is the single entry point

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** Later stages need one call for the Context agent.
- **Decision:** runContextAgent runs locate once, then a graph and a pack per subtask. LocateResult also returns the index and the change report.
- **Alternatives rejected:** Callers wiring the parts themselves.
- **Consequences:** Subtasks are processed one after another.

## D79: core.autocrlf false in fixture repos

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** Git printed CRLF warnings on Windows.
- **Decision:** Set it right after git init in every fixture.
- **Alternatives rejected:** Changing the global git config.
- **Consequences:** Fixtures do not exercise CRLF conversion.

## D80: Known issues from the Step 7.1 live run

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** Fresh runs can change the expansion and the start for ambiguous queries, and tool_use_failed is frequent.
- **Decision:** Record both. Stability relies on the cache (D06). Consider jsonMode first in tuning.
- **Alternatives rejected:** Fixing before the pipeline exists.
- **Consequences:** Results can differ after the cache is cleared.

## D81: Pack rules the specification left open

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 9
- **Context:** Decorators contain braces, and the pack input had no expansion state.
- **Decision:** A signature is up to 6 lines ending at the body's opening line. buildContextPack takes an optional expansion state. A caller outside any symbol gets the lines around the call.
- **Alternatives rejected:** Cutting the signature at the first brace.
- **Consequences:** A signature may leave out decorators.

## D82: Token estimate is chars/3.1

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10
- **Context:** The Step 9 calibration measured qwen/estimate ratios of 1.09-1.13 at chars/3.5.
- **Decision:** estimateTokens is Math.ceil(text.length / 3.1), which matches the upper end of that range.
- **Alternatives rejected:** Keeping 3.5, which under-counted every pack.
- **Consequences:** Estimates are about 13% higher, so the budget can wait slightly more often.

## D83: callModel counts with an already loaded Qwen tokenizer

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10
- **Context:** The context pack loads the exact tokenizer, so a later request in the same process can be counted exactly.
- **Decision:** callModel uses the loaded counter when its kind is qwen, and estimateTokens otherwise. It never starts a load or a download.
- **Alternatives rejected:** Loading the tokenizer inside callModel.
- **Consequences:** Requests made before the first pack are still estimated.

## D84: Pack blocks merge by line range

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10
- **Context:** The class block 539-550 and the method block 542-549 stayed separate because only displayed lines were compared.
- **Decision:** An item whose line range overlaps or touches a block of the same file is merged into it. The range widens, the earlier role and symbolId stay, other ids go to merged, and the block is rendered and counted again. This replaces the displayed-lines test described under D74.
- **Alternatives rejected:** Comparing displayed lines only.
- **Consequences:** A merged range can include lines that are not displayed, and static findings on them are kept.

## D85: Built-in eslint ruleset; the target repo's config is ignored

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10
- **Context:** Findings must be deterministic and work without node_modules.
- **Decision:** The same flat config on every repo, exported as BUILTIN_RULES, with typescript-eslint's parser and no type information. Thresholds: complexity 15, max-depth 4, max-lines-per-function 80 (blank lines and comments skipped), max-params 5, no-empty, eqeqeq smart, @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any, no-throw-literal. Inline eslint directives are ignored too, because they can name plugins that are not loaded.
- **Alternatives rejected:** Running the target repo's eslint config.
- **Consequences:** Project-specific rules and suppressions are not respected.

## D86: Lint only pack files and keep only findings inside pack ranges

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10
- **Context:** The Analyser sees only the pack.
- **Decision:** Each distinct pack file is linted once with lintText from its content on disk; the repo is never globbed. A message is kept only if its line is inside a pack item's range, including parse errors.
- **Alternatives rejected:** Linting the whole repo.
- **Consequences:** A parse error outside every pack range is not reported.

## D87: File facts definitions

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10
- **Context:** The Analyser needs test, history and working-tree facts per file.
- **Decision:** A test file is an indexed test path (isTestPath) whose basename, without test or spec suffix and extension, equals the file's; any folder counts, including __tests__; at most 3, sorted. churn90d is the commit count from git log --since=90.days, and null for a shallow clone (git-history skipped, 'shallow clone') or a repo without commits (git-history failed). uncommitted comes from git diff --numstat HEAD; untracked files count all lines as added; clean files are null.
- **Alternatives rejected:** Matching tests by import graph.
- **Consequences:** Common basenames such as index or normalize match unrelated tests.

## D88: dependency-cruiser and npm-audit are deferred

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10
- **Context:** Neither can run on a bare checkout.
- **Decision:** Both are reported as skipped. dependency-cruiser needs installed dependencies; cycle detection is planned on the GateKeeper import graph. npm-audit needs a lockfile and network access.
- **Alternatives rejected:** Installing the target repo's dependencies.
- **Consequences:** No cycle or vulnerability facts in v1.

## D89: STATIC_FACTS_TOKEN_CAP = 400

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10
- **Context:** The Analyser's input is the pack (4000 at most), the facts (400 at most) and the system prompt, and must fit the Groq budget.
- **Decision:** The facts text is capped at 400 tokens. Findings are dropped from the end first, then file lines.
- **Alternatives rejected:** No cap.
- **Consequences:** With long paths the file lines and tool line can use most of the cap: the cal.com cancel-booking run shows 0 of 4 findings.

## D90: Facts text is findings-first and compact, capped at 500 tokens

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10.1
- **Context:** On the cal.com cancel-booking run, file lines and the tool line used 334 of 400 tokens, so the text showed 0 of 4 findings. All 4 findings in that format needed about 630 tokens.
- **Decision:** Findings come first and take the budget first, then file lines while they fit, then a Notes line. Paths lose their common directory prefix, which is printed once. Tests are a count, with the path only when there is exactly one. Clean state and unknown churn are not printed. Truncation drops file lines, then Notes, then findings from the end (info, warning, error). STATIC_FACTS_TOKEN_CAP is 500, which supersedes the 400 in D89. Analyser input is pack (4000 at most) + facts (500 at most) + system prompt.
- **Alternatives rejected:** Raising the cap with the old format.
- **Consequences:** Dropped file lines leave no marker. A pack spanning apps/ and packages/ has no common prefix, so paths stay full.

## D91: Finding sort order

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10.1
- **Context:** The first findings must be the most important ones, because truncation drops from the end.
- **Decision:** Severity (error, warning, info), then rule (complexity, max-lines-per-function, max-depth, max-params, unused vars, rest), then the measured value in the message, largest first, then file and line. complexity and max-lines-per-function have separate weights, so line counts are never compared with complexity scores.
- **Alternatives rejected:** One shared weight for both rules, which would put 383 lines above complexity 128.
- **Consequences:** The order is fixed and does not know the subtask.

## D92: Test files are matched by name and location

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10.1
- **Context:** Basename-only matching linked src/plan-parser/index.ts to src/context/expand/index.test.ts and src/context/start/index.test.ts.
- **Decision:** The basename rule of D87 holds only if the test file is in the source directory, its parent, at most 2 levels below the source directory, or in a __tests__ folder of the source or parent directory. index, main and mod need the source directory or its __tests__ folder. This supersedes the basename-only part of D87. The text counts at most 3 test files.
- **Alternatives rejected:** Matching tests by import graph.
- **Consequences:** Tests kept in a distant test tree are not found.

## D93: eslint-disable comments in target repos are ignored

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 10.1
- **Context:** allowInlineConfig is false (D85), and this is deliberate.
- **Decision:** Suppressions in the reviewed code do not hide findings, and directives that name unloaded plugins do not cause errors.
- **Alternatives rejected:** Honouring inline directives.
- **Consequences:** Findings that the repository's authors chose to suppress are reported.

## D94: Five analyser lenses, one call per subtask

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11
- **Context:** A change can fail in different ways, and the Groq budget limits the number of calls.
- **Decision:** Lenses: behaviour (logic, edge cases, error paths), contracts (what callers and API consumers rely on), data (writes, transactions, concurrency, idempotency), security (authentication, authorisation, validation, limits and NFRs), maintainability (complexity, duplication, performance). One call per subtask covers all five.
- **Alternatives rejected:** One call per lens.
- **Consequences:** A weak lens cannot be tuned or retried alone.

## D95: analyser@v1 uses the specified prompt in plan-mode framing

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11
- **Context:** The change is not written yet.
- **Decision:** The system prompt is used verbatim and tells the model to report risks that implementing the subtask would create or must handle. The task name carries the version. The raw schema is lenient and code applies caps and enum checks.
- **Alternatives rejected:** Reviewing a diff.
- **Consequences:** Enum values outside the prompt's list are dropped. A live run produced the lenses 'performance' and 'behavior', which were dropped.

## D96: Evidence is verified against the rendered pack lines

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11
- **Context:** Model citations cannot be trusted.
- **Decision:** The file must be a pack item's file, the line must be rendered (trimmed gaps do not count), and the quote, whitespace collapsed, must be in that line and at least 8 characters. Invalid evidence is removed; a risk with none is dropped and counted as ungrounded. A later Validator re-checks against disk. Risks with a bad lens or severity are counted in dropped.invalidRisks, a field added to the specified type.
- **Alternatives rejected:** Trusting the model's line numbers.
- **Consequences:** A correct risk with a slightly wrong quote is lost.

## D97: Severity rubric

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11
- **Context:** Severity must mean the same thing on every run.
- **Decision:** high: violates a limit or NFR, loses or corrupts data, opens a security hole, or breaks a caller's contract. medium: a likely bug or regression in a realistic case. low: maintainability or minor performance cost. The model assigns it; code does not re-grade.
- **Alternatives rejected:** Grading in code.
- **Consequences:** A risk that lists a broken limit or NFR can still be graded below high.

## D98: NFR file format and selection

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11
- **Context:** Teams need their rules in the repository being changed.
- **Decision:** Rules live in .gatekeeper/nfr/*.md with kind, severity and applies (keywords and globs, matched with picomatch). A rule applies if all tokens of a keyword are in the subtask or a glob matches a pack file. Order: severity then id, kept while the block fits NFR_TOKEN_CAP = 600. Invalid and duplicate rules are skipped with a warning.
- **Alternatives rejected:** A config file in GateKeeper.
- **Consequences:** Keyword matching misses synonyms.

## D99: ANALYSER_INPUT_CAP = 5600 and trimming order

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11
- **Context:** A call must stay under 90% of 7000 input tokens per minute.
- **Decision:** The counted prompt includes system text, JSON schema instruction and user text. Over the cap: drop NFR rules from the end, then facts file lines; never cut the pack. Drops are recorded in budgetDrops, a field added to the specified type.
- **Alternatives rejected:** Cutting the pack.
- **Consequences:** Output-token limits are separate and are not handled: Groq rejected calls over 1000 output tokens per minute.

## D100: The Analyser uses JSON mode first

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11
- **Context:** tool_use_failed is frequent with large schemas (D80).
- **Decision:** callModel takes a per-call method, default functionCalling. jsonMode appends the schema instruction and has no fallback. The cache key does not include the method.
- **Alternatives rejected:** Relying on the fallback.
- **Consequences:** An invalid JSON answer fails the call.

## D101: Degraded fallback built from static findings

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11
- **Context:** A model failure must not lose what is already known.
- **Decision:** Findings on rendered lines become risks: complexity and max-lines-per-function on a pack symbol are maintainability medium, unused vars behaviour low, the rest maintainability low. The result is marked degraded with the error.
- **Alternatives rejected:** Returning nothing.
- **Consequences:** A subtask without findings gives no risks.

## D102: Static facts list each file once

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11
- **Context:** A Step 10.1 report showed one file twice. The tool output listed it once; the duplicate was a copy error in the report.
- **Decision:** The code already deduplicates pack files in pack order. A test now covers it.
- **Alternatives rejected:** Changing the code.
- **Consequences:** None.

## D103: Output and daily token quotas are tracked in callModel

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11.1
- **Context:** Live runs hit Groq's 1000 output tokens per minute and 200000 tokens per day. Only input was budgeted.
- **Decision:** GROQ_OTPM_LIMIT (1000) and GROQ_TPD_LIMIT (200000). Each real call reserves maxTokens, or 1024, in a rolling 60-second output window capped at 90% of the limit, then records actual output. A reservation above the cap takes the whole window, because it could never be granted. The max output sent to Groq is min(maxTokens, GROQ_OTPM_LIMIT). Daily usage is stored in .gatekeeper/usage.json, reset on a local date change; cache hits and rejected requests are not counted. Before a call, today's total plus the input estimate and output reservation must not exceed the daily limit (QuotaExhaustedError). A warning is printed once at 80%. Callers with an injected chain use in-memory usage.
- **Alternatives rejected:** Reserving above the cap, which would wait forever with the default limits.
- **Consequences:** Calls without maxTokens reserve the whole window, so they run about one per minute. Groq's daily window is a rolling 24 hours, so a local-date reset is approximate, and usage before tracking or from other clients is unknown.

## D104: Lens synonyms are mapped before validation

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11.1
- **Context:** A live run lost two risks, one citing a limit, to the lens names performance and behavior.
- **Decision:** Lens names are lowercased and mapped: behavior, logic, correctness, error-handling to behaviour; contract, api, compatibility to contracts; database, state, concurrency, consistency to data; auth, authorization, authentication, validation, compliance to security; performance, latency, complexity, maintenance, readability to maintainability. Only unknown names drop the risk.
- **Alternatives rejected:** Dropping every other spelling.
- **Consequences:** A mapped lens may not be the one the model meant.

## D105: analyser@v2: limit rules, 6 risks, maxTokens 1200

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11.1
- **Context:** No risk referenced a limit, one mitigation suggested editing a forbidden file, and Groq limits output to 1000 tokens per minute.
- **Decision:** Rules 9 to 11 are added to the system prompt: check every limit, never suggest changing forbidden code, and use only the five lens names. The risk cap is 6, in code and in rule 8, to shorten answers. Analyser calls set maxTokens 1200; with the default output limit 1000 is sent (D103).
- **Alternatives rejected:** Keeping 10 risks.
- **Consequences:** A long answer can be cut off at the limit, which fails the JSON and degrades the subtask. The cap supersedes the 10 in the Step 11 types.

## D106: Code checks mitigations against scope limits

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11.1
- **Context:** The model proposes and code verifies.
- **Decision:** For each scope limit, the quote gives file names with a code extension and path-like tokens, otherwise the words of the noun phrase after touch, modify, change or edit. A mitigation containing a name, or all the words, gets the limit added to breaks and the prefix [conflicts with <id>], counted as limitConflictsAdded.
- **Alternatives rejected:** Trusting rule 10.
- **Consequences:** A mitigation that says not to edit a forbidden file is also flagged.

## D107: plan-parser@v3 drops limit-only subtasks

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 11.1
- **Context:** D22: the parser produced a subtask that only restated limits.
- **Decision:** The prompt forbids such subtasks. When there are limits and more than one subtask, code drops a subtask whose title starts with verify, ensure, confirm, check, validate or make sure and whose title and intent share at least 2 non-stopword tokens with a limit's text. The last subtask is never dropped; ids are renumbered and droppedSubtasks counts them. Check-only subtasks are also ignored when deciding whether a limit is really a work step. Resolves the subtask part of D22; the openQuestions part stays open.
- **Alternatives rejected:** Prompt change alone.
- **Consequences:** A real task whose title starts with one of these words and shares two words with a limit is dropped.

## D108: Max output tokens per task

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12
- **Context:** Calls without maxTokens reserved the whole output window (D103).
- **Decision:** plan-parser 700, query-expander 350, starting-function 600, analyser min(1200, GROQ_OTPM_LIMIT), planner 900. Each constant sits next to its task id.
- **Alternatives rejected:** One shared value.
- **Consequences:** A long answer can be cut off and fail the call.

## D109: Usage seed, scope-guard negation and offline mode

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12
- **Context:** Usage before tracking is unknown, mitigations that ruled a file out were flagged, and runs need to work without quota.
- **Decision:** npm run usage -- --set-used <n> sets today's input tokens. A forbidden mention preceded within 6 words by not, never, avoid, without, instead of, rather than or n't is not a conflict; this refines D106. GK_OFFLINE, or offline on one call, serves cache hits and throws OfflineCacheMissError on a miss without touching Groq or any budget.
- **Alternatives rejected:** Changing global config per request.
- **Consequences:** A negation about something else within 6 words hides a real conflict.

## D110: The Planner: two approaches from a digest

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12
- **Context:** Full packs for all subtasks do not fit one call.
- **Decision:** planner@v1 uses the specified prompt verbatim, JSON mode and maxTokens 900. Its input is a digest capped at PLANNER_INPUT_CAP = 3500: goal, limits, NFRs and per subtask the start, entry, callers, callees, files and risks. Over the cap: drop low risks, then shorten mitigations to 80 characters, then keep 4 callees. High and medium risks stay.
- **Alternatives rejected:** Sending the packs.
- **Consequences:** The Planner never sees code. 900 output tokens may be too few for two approaches.

## D111: Planner output is verified by code

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12
- **Context:** The model proposes, code verifies.
- **Decision:** An existing file must be a pack file of some subtask; a new file must be in a pack file's directory and not exist. Unknown risk ids are removed. The scope guard marks conflicts on each step's action and files. Code computes unaddressed high and medium risks and missing tests. buildDigest and runPlanner also take counter and repoRoot.
- **Alternatives rejected:** Trusting the model's references.
- **Consequences:** A correct file outside the packs is removed.

## D112: Code chooses the recommended approach

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12
- **Context:** The recommendation must follow the verified facts.
- **Decision:** Fewer conflicts, then fewer unaddressed risks, then fewer missing tests, then the model's pick, then index 0. modelRecommended is kept, and the reason names why the model's pick lost.
- **Alternatives rejected:** Taking the model's pick.
- **Consequences:** Approaches are not judged on design quality.

## D113: Degraded Planner results

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12
- **Context:** A run must end with something usable.
- **Decision:** With no start in any subtask there is no model call and one approach, Needs clarification. On a model failure one approach, Mitigation-first, has one step per high or medium risk. With no such risk it has no steps.
- **Alternatives rejected:** Failing the run.
- **Consequences:** The fallback does not design the change.

## D114: POST /review runs the whole pipeline

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12
- **Context:** The CLI and later clients need one route.
- **Decision:** plan, context, static, nfr, analyse, planner, with a time per stage. 400 invalid body, 422 not a git top level, 502 naming the failed stage. offline is passed down as a per-call override. Each run writes .gatekeeper/runs/<YYYYMMDD-HHmmss>/ with review.json, packs/S<n>.md and PLAN-DRAFT.md, and a .gitignore in runs/. Pack texts are not in the HTTP response. An offline run with no cached parse uses the request as one subtask with no limits and marks the plan stage degraded.
- **Alternatives rejected:** Failing offline runs at the plan stage.
- **Consequences:** An offline run without a cached parse checks no limits.

## D115: gk is a thin CLI client

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12
- **Context:** The engine does the work (D01).
- **Decision:** gk review parses argv by hand, finds repoRoot with git rev-parse, posts to GK_ENGINE_URL over node:http (no 5 minute response limit), and asks open questions for at most 2 rounds, sending answers as Clarifications. Exit codes are 0 and 3 until the Decision engine. The build excludes test files. The Decision engine prompt becomes Step 13; its item 0 was done in this step.
- **Alternatives rejected:** A CLI framework; running the pipeline inside the CLI.
- **Consequences:** The engine must be started separately.

## D116: A second Groq key is a fallback on 429

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12 (user request)
- **Context:** The daily and per-minute limits of one key stop live runs.
- **Decision:** GROQ_API_KEY_FALLBACK is optional. On a 429 the same request is sent at once with the fallback key, without using a retry; if that is also limited, the normal waiting and retries apply. Each call starts with the main key. Local token budgets and usage.json are not split by key.
- **Alternatives rejected:** Rotating keys on every call.
- **Consequences:** Groq limits apply per organisation, so a key from the same organisation gives no extra quota. The local daily check can still stop calls the fallback could serve.

## D117: Gemini is the model provider

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1 (items 1 and 2)
- **Context:** The user asked to replace Groq. Groq's 1000 output tokens per minute and daily quota made live reviews take minutes.
- **Decision:** LLM_PROVIDER=gemini selects GEMINI_MODEL, default gemini-3.5-flash-lite (a one-prompt probe answered in 1.3 s). Gemini always uses function calling with array and number bounds removed from the schema, because it rejected the analyser schema with 400 "too many states"; the full schema still validates the answer. Gemini calls are not paced locally. The cache key uses the active model. Groq stays selectable.
- **Alternatives rejected:** Removing Groq; gemini-2.5-flash-lite, which is closed to new users.
- **Consequences:** Prompts and repository code are sent to Google. Starting-function accuracy and analyser quality have not been measured on this model.

## D118: A review has a deadline with stage budgets

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1 (items 1 and 2)
- **Context:** Live reviews ran for minutes (Step 12.1).
- **Decision:** GK_REVIEW_DEADLINE_S, default 10. Model stages get min(share, remaining minus reserve): parser 2000, expander and rerank 1500, analyser 3500, planner 2500; the planner needs its full share. Each call gets an AbortSignal. With no time left only cached answers are served. Stages fall back to code and are marked degraded. Reserves are fixed per stage, not per subtask. Local stages are not bounded.
- **Alternatives rejected:** No limit.
- **Consequences:** Slow local work, such as a cold cal.com call graph, can still pass the deadline.

## D119: Fail fast on rate limits; no fallback key

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1 (items 1 and 2)
- **Context:** Long 429 waits were silent.
- **Decision:** A 429 asking for more than GK_MAX_RETRY_WAIT_S (2) raises RateLimitedError with the limit type; shorter ones retry once. A daily limit blocks later calls for the process. With a deadline, the local budget does not wait more than 2 s. The fallback key is removed because limits are per organisation. Supersedes D116.
- **Alternatives rejected:** Waiting as asked.
- **Consequences:** More degraded results when limited.

## D120: Output reservation by typical size

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1
- **Context:** Reserving maxTokens against a 1000 per minute output limit made calls wait.
- **Decision:** Reserve the p90 of the task's last 20 output sizes (usage.json); half of maxTokens until 5 samples. Actual usage is settled after the call. The daily check uses the same reservation.
- **Alternatives rejected:** Reserving the cap.
- **Consequences:** An unusually long answer can exceed its reservation.

## D121: Prompt rewrite not applied

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1
- **Context:** Step 12.1 item 4 contained a placeholder instead of the four prompts.
- **Decision:** Prompts, task versions, terms from the plan parser, field mappings, new caps and new maxTokens are all left unchanged.
- **Alternatives rejected:** Writing substitute prompts; lowering maxTokens under the old prompts, which truncates answers.
- **Consequences:** The query expander is still a separate call.

## D122: Local stage caches

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1
- **Context:** Call graphs were rebuilt on every run (cal.com 10-17 s).
- **Decision:** Under <repo>/.gatekeeper/cache. Graph: file named by start id and timeout, holding leaf hashes of start, caller, callee and candidate files, verified on load; degraded graphs are not stored. Pack: keyed also on the start result, changed files and expansion state, which the spec key omitted although the pack shows them. Lint: per file hash and ruleset version. One ESLint instance per repository, because its working directory is fixed.
- **Alternatives rejected:** One filename hash over all file hashes, which cannot be computed before the graph exists.
- **Consequences:** Changes outside the involved files, such as tsconfig, do not invalidate a graph.

## D123: Engine warm-up

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1
- **Context:** The first request paid for tokenizer, index, LanguageService and ESLint.
- **Decision:** GK_WARM_REPOS is warmed in the background, including one lint; /health reports each repository. Warm-up of this repository and cal.com together took 7.5 s before the lint was added.
- **Alternatives rejected:** Warming on first request.
- **Consequences:** Requests during warm-up still pay.

## D124: Speculative call graph

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1
- **Context:** Graph building waited for the reranker.
- **Decision:** The code-ranked first candidate's graph is started while the reranker answers and reused on a match.
- **Alternatives rejected:** Building several candidates.
- **Consequences:** The language service is synchronous, so a speculative build can delay timers, including the abort.

## D125: Parallel subtasks stage by stage

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1
- **Context:** Subtasks ran one after another.
- **Decision:** GK_PARALLEL_SUBTASKS (default 1) bounds concurrency inside rerank, graph and pack, and analyser; results keep subtask order. This is not the per-subtask pipeline the spec describes: static facts still run once for all packs.
- **Alternatives rejected:** A per-subtask pipeline.
- **Consequences:** Less overlap than a full pipeline. Not covered by an end-to-end equivalence test.

## D126: NDJSON progress

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1
- **Context:** A long review showed only elapsed seconds.
- **Decision:** With Accept: application/x-ndjson, stage start and end lines then {result}; a failure is the last line. The CLI shows a live line and a timing table, and takes --deadline.
- **Alternatives rejected:** Server-sent events.
- **Consequences:** --deadline changes the total only; stage shares still cap each model call.

## D127: Latency benchmark

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1
- **Context:** No repeatable latency measurement existed for whole reviews.
- **Decision:** npm run bench:latency runs 5 queries cold and warm. Live runs keep model answers in memory; offline runs clear only local caches.
- **Alternatives rejected:** Clearing the answer cache.
- **Consequences:** Offline totals exclude model time.

## D128: Latency targets

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 12.1
- **Context:** Live reviews took 363-610 s.
- **Decision:** Targets: warm and cached 3 s or less; warm, uncached, provider not limiting 10 s or less on a small repository; provider limiting 10 s or less with degraded stages; a cold cal.com start pays warm-up. Measured 2026-12-03, p50/p90: offline this repository cold 3.6/5.7 s, warm 1.9/2.4 s; offline cal.com cold 7.7/15.3 s, warm 3.5/4.2 s; live this repository cold 7.5/9.5 s, warm 6.2/8.0 s. One live gk review took 14.7 s before warm-up included a lint. Most live model stages missed their share on Gemini. Start accuracy has not been re-measured on Gemini.
- **Alternatives rejected:** None.
- **Consequences:** cal.com targets are not met. Full model quality within 10 s is not met.

## D129: Plan mode is a first-class command

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 13
- **Context:** Developers want a plan to edit before building, as in Cursor plan mode.
- **Decision:** gk plan: questions first (right after the plan parser), then research, then an editable Markdown plan. Sending answers, even an empty list, skips the stop; --no-ask does that and lists the questions in the plan. Up to 4 subtasks. There was no single-subtask merge to switch off. The Decision engine moves to Step 14.
- **Alternatives rejected:** Printing the plan only.
- **Consequences:** A second pipeline mode to maintain.

## D130: Separate deadlines for plan and review

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 13
- **Context:** Plan favours quality, review favours speed.
- **Decision:** GK_PLAN_DEADLINE_S 60, review stays 10. Plan shares: parser 4s, rerank 4s, analyser 10s, planner 20s, scaled with the deadline; the expander also gets 4s. In plan mode the planner takes whatever time is left rather than being skipped.
- **Alternatives rejected:** One deadline.
- **Consequences:** Reserves are fixed per stage, not per subtask.

## D131: planner-doc@v1

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 13
- **Context:** The plan reads like a design note.
- **Decision:** The system prompt is used verbatim, with maxTokens 1400. One call exceeds the free-tier output rate of Groq, so it is slow or rate limited there. The output shape is not in the spec, so the schema is overview, steps, outOfScope, verify and alternative.
- **Alternatives rejected:** Reusing planner@v1.
- **Consequences:** Not measured against other prompts.

## D132: Plan steps are verified by code

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 13
- **Context:** A model can invent files and symbols.
- **Decision:** A file must be in a pack, or new inside a pack directory; a symbol must be in the index for that file unless the step is new; risk ids must exist. Invalid parts are removed and counted in the plan; the step stays. Without a model answer the plan is Mitigation-first and says so at the top.
- **Alternatives rejected:** Dropping whole steps.
- **Consequences:** A step can remain without a verified file.

## D133: Plan file location, front matter and links

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 13
- **Context:** The plan must open and navigate in VS Code and Cursor.
- **Decision:** <repo>/.gatekeeper/plans/<YYYYMMDD-HHmm>-<slug>.md, or --out (sent to the engine as out, so links are relative to it). Links are relative with #L anchors. The engine overwrites only GateKeeper plans. --open uses explorer.exe on Windows, not start, to avoid cmd interpreting the path.
- **Alternatives rejected:** Absolute links.
- **Consequences:** A plan made twice in one minute with the same goal overwrites the first.

## D134: Plan to review loop

- **Date:** 2026-12-03
- **Status:** Accepted
- **Step:** 13
- **Context:** A plan should be reviewable.
- **Decision:** gk review --plan strips the front matter. If the plan parser cannot answer, the step titles of the plan become the subtasks (up to 8).
- **Alternatives rejected:** Sending the whole file.
- **Consequences:** In the fallback, limits are not extracted.
