# Risk engine

`packages/risk-engine` (`@orbit/risk-engine`) turns a project's tasks and dependencies into a
forecast and a list of risks. It is **pure**: plain data in, plain data out, no database, no
clock, no network, no AI. The same input always gives the same output (engine version `1.0.0`).

```
API: load tasks + links (2 queries) ──► analyzeProject(input) ──► { summary, findings, schedule }
                                          │
                                          ├─ topologicalSort   (Kahn, packages/shared/graph.ts)
                                          ├─ forwardPass       (schedule.ts)
                                          ├─ criticalPath      (schedule.ts)
                                          └─ buildFindings     (findings.ts)
```

## Scheduling model (ADR-0005)

- Calendar days; weekends and holidays are not skipped. Finish-to-start links, no lag.
  Unlimited people: tasks only wait for each other through links.
- **Duration:** a milestone is 0 days; else `estimatedDays`; else inferred from the task's own
  start and due dates (both days count); else **unknown**.
- **Forward pass**, in topological order. For each unfinished task:
  - `start = max(own floor, nextStart of every unfinished predecessor)`, where the own floor is
    today or the planned start date (whichever is later); for an in-progress task with a start
    date, the start date itself.
  - `finish = start + duration − 1` (a milestone: `start`), and never before today.
  - `nextStart = finish + 1` (a milestone: `finish`): when a waiting task may begin.
  - The predecessor that set `start` is the **driver**.
  - If any predecessor's forecast is unknown, this task's is too. If only its own duration is
    unknown, its start is known but its finish isn't. **No number is ever invented.**
- DONE tasks hold nothing up; their finish is their completion date.
- **Slack** = due date − projected finish. Negative means late.
- **Critical path**: from the milestone that finishes last (or, without milestones, the task
  that finishes last), follow drivers backwards. A day lost on any task in it is a day lost
  overall.

## Findings

Every finding has a type, severity, certainty, its task, a one-line title, a short detail,
evidence (task ids, the causing path, the dates used, slack) and the assumptions it relies on.

| Type                    | When                                                                                    | Certainty                                                                 | Severity                                                              |
| ----------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `OVERDUE`               | Due date has passed, not done                                                           | CONFIRMED                                                                 | HIGH; CRITICAL after 7 days or for a milestone                        |
| `BLOCKED`               | Marked blocked; or its planned start has arrived but it still waits on unfinished tasks | CONFIRMED                                                                 | Marked: HIGH. Waiting: MEDIUM. +1 on the critical path                |
| `PROJECTED_LATE`        | Forecast finish is after the due date (and it isn't overdue yet)                        | PROJECTED                                                                 | 1–2 days MEDIUM, 3–6 HIGH, 7+ CRITICAL; +1 if critical or a milestone |
| `DOWNSTREAM_IMPACT`     | A root-cause problem task (above) that has unfinished tasks after it                    | PROJECTED, or POSSIBLE if blocked or the tasks after it can't be forecast | HIGH if it reaches the critical path or a milestone, else MEDIUM      |
| `DUE_SOON`              | Due within 3 days, not late or overdue                                                  | CONFIRMED                                                                 | LOW; MEDIUM if critical or a milestone                                |
| `MISSING_SCHEDULE_DATA` | No estimate and no start/due dates                                                      | CONFIRMED                                                                 | LOW; MEDIUM if it hides a milestone                                   |

**Root causes only.** A chain of late tasks produces one `DOWNSTREAM_IMPACT`, on the task
whose own driver isn't a problem. Likewise only the first missing estimate on a path lists
what it hides. Evidence lists at most 50 task ids (with `affectedCount` for the total).
Without these rules, overlapping "everything after X" lists grew with the square of the
project size: 1.47 million ids for a 10,000-task benchmark, now 725.

Findings are sorted by severity, then certainty, then type and task title (plain code-point
comparison, so the order is the same on every machine).

## "Today"

The browser sends its local date (`GET …/risks?today=YYYY-MM-DD`), so "overdue" matches the
user's calendar. The API refuses a date more than one day from its own UTC date (time zones
span UTC−12 to UTC+14), so a client can't ask about an arbitrary day. Without the parameter the
server's UTC date is used.

## Performance

`npm run bench -w @orbit/risk-engine` (synthetic chain-plus-skip graphs, this machine):

| Tasks  | Mean    |
| ------ | ------- |
| 100    | 0.36 ms |
| 1,000  | 2.9 ms  |
| 10,000 | 47 ms   |

Unit tests also assert 10,000 tasks complete in under 500 ms. Risks are computed on every
read (ADR-0004); at these speeds caching isn't needed.

## Not yet

- Snapshots (`risk_analyses`, `risk_findings`) are stored from M7, when an AI explanation or
  a change proposal cites them.
- Working-day calendars, assignee capacity and partial progress on in-progress tasks are out
  of scope (see `docs/prd.md`).
