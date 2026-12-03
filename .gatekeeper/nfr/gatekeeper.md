# GateKeeper non-functional requirements

## NFR-REL-1: A model failure never crashes the server
kind: reliability
severity: high
applies: model, callModel, plan, parser, src/llm/**
A model call failure must never crash the HTTP server; routes return 502 with a message.

## NFR-PERF-1: POST /plan latency
kind: performance
severity: medium
applies: plan, parser, route
POST /plan p95 must stay under 5 seconds when answers are cached.

## NFR-MAINT-1: Model output is validated
kind: maintainability
severity: medium
applies: src/**
Every model output must be validated by a zod schema before use.
