---
gatekeeper: plan
status: draft
created: 2026-12-03T18:47:23+05:30
repo: mvp-gatekeeper
prompt: "add retry with backoff to the plan parser model call"
model: gemini/gemini-3.5-flash-lite
degraded: []
---

# Add retry logic with backoff to the plan parser model call.

## Overview
Add a robust retry mechanism with backoff to handle transient model call failures during plan parsing, preventing server crashes and ensuring reliable output validation.

**Limits:** none
**NFRs applied:** NFR-REL-1 A model failure never crashes the server · NFR-PERF-1 POST /plan latency · NFR-MAINT-1 Model output is validated

## Where this change lives
- **S1 Implement retry wrapper**: starts at [`createModelCaller`](../../src/llm/groq.ts#L189) · entry: none · callers: [`createModelCaller`](../../src/llm/groq.ts#L343), [`createModelCaller`](../../src/scripts/bench-latency.ts#L28), [`createModelCaller`](../../src/scripts/bench.ts#L26)
- callees: [`createTokenBudget`](../../src/llm/budget.ts#L22), [`memoryUsage`](../../src/llm/usage.ts#L48), [`estimateTokens`](../../src/llm/tokens.ts#L2), [`abortable`](../../src/llm/groq.ts#L76), [`answer`](../../src/llm/groq.ts#L301)
- **S2 Integrate retry into plan parser model call**: starts at [`parsePlan`](../../src/plan-parser/index.ts#L6) · entry: none · callers: [`parsePlan`](../../src/scripts/analyse.ts#L25)
- callees: [`buildPlanParserPrompt`](../../src/plan-parser/prompt.ts#L21), [`normalizePlan`](../../src/plan-parser/normalize.ts#L21)

## Steps
- [ ] **1. Implement retry wrapper** ([S1](#)) · [`src/llm/groq.ts`](../../src/llm/groq.ts#L189) · `createModelCaller`
  Extract a helper function for retry with backoff and use it inside createModelCaller to handle transient failures securely without exceeding file line limits.
  ```ts
  function retryWithBackoff(fn) { return async (...args) => { ... }; }
  ```
  Test: Add unit test verifying retry behavior on transient model call failures.
  Handles: S1-R1 (medium) Function createModelCaller exceeds maximum allowed lines
- [ ] **2. Integrate retry into plan parser** ([S2](#)) · [`src/plan-parser/index.ts`](../../src/plan-parser/index.ts#L6) · `parsePlan`
  Apply the retry-enabled model caller from src/llm/groq.ts to the model invocation inside parsePlan to ensure robust execution.
  ```ts
  const result = await retryCaller(prompt);
  ```
  Test: Add integration test asserting successful plan parsing after initial transient model failures.
  Handles: none

## Risks
| Risk | Severity | Where | Handled by |
|---|---|---|---|
| S1-R1 Function createModelCaller exceeds maximum allowed lines | medium | [src/llm/groq.ts:189](../../src/llm/groq.ts#L189) | step 1 |

## Out of scope
- Changing the underlying token budgeting mechanism
- Modifying benchmarking scripts for latency measurements
- Upgrading the groq client library version

## Verify
- [ ] npm test
- [ ] npm run build

## Alternative: Alternative Direct Approach
Implement retry logic directly inline within parsePlan without extracting a helper function in groq.ts. Trade-off: Increases code duplication and fails to address the function length risk S1-R1.

---
Static facts: 4 findings (complexity src/llm/groq.ts:243) · Pack: 5005 tokens, 2 omitted
Review this plan before building: `gk review --plan "C:\Users\anilk\Desktop\final year project\mvp-gatekeeper\.gatekeeper\plans\20261203-1847-add-retry-logic-with-backoff-to.md" "add retry with backoff to the plan parser model call"`
