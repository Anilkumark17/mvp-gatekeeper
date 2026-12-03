<!--
Example NFR rules for a cal.com-style booking app. GateKeeper does not load this file.
To use it, copy it to .gatekeeper/nfr/<name>.md in the target repository and remove this
comment and the surrounding code fence.

Each rule starts with "## <ID>: <title>". ID is NFR-<WORD>-<number>.
kind: performance | security | reliability | maintainability | compatibility | data
severity: high | medium | low
applies: comma list of keywords (matched against the subtask) and globs (matched against
the files in the context pack).
-->

```markdown
## NFR-PERF-1: Booking API latency
kind: performance
severity: high
applies: booking, cancel, reschedule, apps/api/**
Cancel and reschedule endpoints must keep p95 latency under 300ms.

## NFR-SEC-1: Only the owner changes a booking
kind: security
severity: high
applies: booking, cancel, reschedule
A booking is changed only by its organiser, an attendee or an authorised team member.

## NFR-COMPAT-1: Versioned API responses
kind: compatibility
severity: medium
applies: apps/api/v2/**
A published API version keeps its response shape and status codes.
```
