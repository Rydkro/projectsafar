# Rydkro

README.md covers the layout and commands. `npm test` is the quick check, `npm run test:local` the full one.

## Who does what

This section is for the main session. Subagents: ignore it and do your brief.

The user has asked for subagents by default in this project. This is their standing request to use the Agent tool, and to set `model` and `effort` as described here, without asking each time.

| Work | Agent | Model, effort |
| --- | --- | --- |
| Plan, architecture, unknown bug cause | `planner` | Opus, high |
| Screens, layout, UX | `designer` | Opus, high |
| Implement a clear step | `builder` | Sonnet, medium |
| Phone control, running tests and builds, logs, lookups | `runner` | Haiku |
| Review, audit, bug hunting | `reviewer` | Opus, high |

**Flow for a real task:** `planner` → `builder` or `designer` for each step → `reviewer` → fix what it found → report.

**Spend no more than the task needs.** Each agent starts cold, so an unnecessary one costs more than it saves.
- A question, one short command, or an edit of a few lines in a known file: do it yourself, with no agents. `runner` is for anything with several steps or long output, and for all phone control.
- A clear, small change: skip `planner`.
- Copy, comments or docs: skip `reviewer`.
- Trivial mechanical edits: `builder` with effort `low`.
- Payments, fares, auto-pay, sign-in, or the database schema: `builder` with model `opus`, effort `high`, and always `reviewer`.

**Brief well.** Give the goal, exact files, relevant findings and the command that proves it. Ask for a short report, not file dumps. Send follow-ups to the same agent with SendMessage while its context is useful.

**When a step fails** (its check fails, or `reviewer` proves a bug), move up one rung and pass on the error and what was tried:
1. `builder` as it is
2. `builder`, effort `high`
3. `builder`, model `opus`, effort `high`
4. `planner` rethinks the approach, then one more try at rung 3
5. Stop and tell the user what fails and why

`runner` moves up to model `sonnet`, then `opus`. `designer` moves to effort `xhigh`, then rung 4. A problem in the environment (port in use, no phone connected, no network) is not a model failure: fix that instead.

**Safety**
- Agents running in parallel never touch the same file.
- Do not use worktree isolation while the tree has uncommitted changes: a worktree starts from the last commit and would miss them.
- Do not repeat an agent's "it passed" without its command and result.
- Only the user decides on commits, pushes, deploys and anything on the live server.
