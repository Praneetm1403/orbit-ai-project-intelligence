# Demo script

A 4–5 minute walkthrough of the live app, for interviews, a portfolio video or a screen share.
It shows the one idea that makes Orbit different: **a deterministic engine finds the risks, AI
explains them and proposes fixes, and a human approves every change.**

Live: **https://orbit-9bs1.onrender.com** · every step below works on the demo AI (no key).

## Before you start (5 minutes ahead)

1. **Wake the site.** Open https://orbit-9bs1.onrender.com/api/health/ready. The free instance
   sleeps after 15 quiet minutes and takes about a minute to wake. Wait for `"database":"ok"`.
2. **Fresh data?** If earlier visitors changed things (a proposal already approved, tasks
   moved), reset the demo data from your machine. Same command as the first seed in
   [`deployment.md`](deployment.md#first-time-setup), with `--reset` added after
   `--allow-production`. The dates are relative to the day you seed, so a reset also makes
   "today" line up.
3. Use a private window (no old session), zoom the browser to 110–125% for a screen share, and
   close notifications.
4. Have the backup video ready in case the network fails (see the end).

## The script

Times are cumulative. **Say** is a suggestion, not a script to read out.

### 1. The problem (0:00–0:30) — sign-in page

**Say:** "Project tools tell you what's late after it's late. Orbit models the work as a
dependency graph and forecasts what _will_ slip, then uses AI to explain it and suggest fixes,
but nothing changes without a human approving it."

**Do:** Click **Sign in as Olivia Owner** (one click: the demo accounts are listed for visitors).

### 2. The project (0:30–1:15) — Projects → "Subscription platform launch"

**Do:** Open **Subscription platform launch**. Show the **Board**, then the **Graph** tab.

**Say:** "Fifteen tasks, and arrows for what waits on what. The highlighted path is the
**critical path**: Payments integration, then Subscription billing rules, Release testing,
Production launch. Any delay on it delays the launch. If I try to link tasks in a loop, Orbit
refuses and names the loop." (Optional: drag a link backwards to show the refusal.)

### 3. The risks (1:15–2:00) — Risks tab

**Do:** Open **Risks**. Point at the summary (projected finish vs. target) and two findings:
the overdue or projected-late one, and **Email notifications** (blocked, with its reason).

**Say:** "This is a deterministic engine, no AI: topological sort, then a forward pass over
the graph with each task's estimate. It forecasts a finish two days after the target. Every
finding has its evidence and how certain it is. **Launch blog post** has no estimate, so it's
reported as uncertainty, never guessed."

### 4. AI explains (2:00–2:40) — "Explain these risks"

**Do:** Click **Explain these risks**.

**Say:** "Now AI writes a plain-English summary for a manager. It's only allowed to cite
findings the engine produced, and its output is validated twice, for shape and for meaning,
before you see it. On this demo it's the built-in demo AI; locally I run it on Gemini."

### 5. AI proposes, a human approves (2:40–3:40) — "Suggest a fix" → Proposals

**Do:** Click **Suggest a fix**. On the Proposals tab, show the change table (field, from, to).
Click **Approve and apply** and confirm. Then open **Activity**.

**Say:** "The proposal is exact field changes, not prose. Only an Owner can approve. Approval
re-checks everything and applies all changes in one database transaction, exactly once, even if
two owners click at the same time. If anyone edited one of these tasks after the proposal was
made, nothing is applied and it's marked out of date. The activity log records each change
and that it came from an approved proposal."

_Optional, if asked about the stale case:_ sign in as Max in a second private window, edit
**Payments integration**, then approve as Olivia: it's refused as **Out of date**.

### 6. AI planner (3:40–4:30) — Projects → "Plan with AI"

**Do:** Click **Plan with AI**, pick the **Mobile app launch** example, **Generate plan**. Show
the draft (tasks, estimates, dependencies, the live forecast), then **Discard draft** (or
**Accept and create project**).

**Say:** "Describe a project in a few sentences and get a draft plan. Nothing is saved until I
accept it, and the AI output is rejected if it has loops or refers to tasks that don't exist."

### 7. Close (4:30–5:00)

**Say:** "Under the hood: React, Express, PostgreSQL with Prisma, strict tenant isolation with
roles, over 300 automated tests including browser journeys and accessibility scans, CI on
every pull request, and it's deployed on free tiers. Happy to go deeper on any part."

## Roles in 30 seconds (if asked)

- **Vera (Viewer):** sign in as Vera; there are no edit or approve buttons, and the API refuses
  writes with `403` even if called directly.
- **Gus (another workspace):** opening `/w/acme-demo` shows **Workspace not found**: other
  workspaces' data doesn't exist as far as he's concerned (`404`, not `403`).

## If something goes wrong

| Problem                          | What to do                                                            |
| -------------------------------- | --------------------------------------------------------------------- |
| Site takes a minute to load      | It's waking up (free tier). Talk through step 1 meanwhile.            |
| "Suggest a fix" was already used | Approve the pending one, or reset the demo data before the next demo. |
| Proposal shows **Out of date**   | Someone edited a task; that _is_ the stale-proposal feature. Say so.  |
| Network down                     | Switch to the backup video.                                           |

## Backup video

Record the script once (OBS Studio or the Windows Snipping Tool's screen recording, 1080p,
browser at 110%). Keep it under 5 minutes, with no audio or with your voice-over. Store it
next to your resume files (not in this repository) and link it from your portfolio.
