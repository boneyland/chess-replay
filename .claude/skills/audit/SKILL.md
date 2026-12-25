---
name: audit
description: How to audit the chess-replay repo one part at a time, the same thorough way every time - the part that changed most since its last audit, two subagents per area reading its files in full (one for bugs and security, one for tests, structure and debt), every finding checked against the code before it's reported, and a dated report with a fix plan that later sessions resume from. Also the cross-cutting audit (security, copied code, hand-kept lists, docs drift) that spans the parts. Use whenever the user asks to audit, review or sweep the codebase, a part of app/, or "everything" for bugs, security, tech debt, test gaps, structure (rules only a browser test reaches) or docs drift, even if they don't say "audit". Not for reviewing one diff or PR (that's /code-review).
argument-hint: "[rules|engines|replay|app|export|build|cross] [path...] [--max-agents N]"
---

# Auditing chess-replay

An audit is read-only. It finds and reports; it fixes nothing. Fixes come afterwards, chosen by the user, as ordinary
changes (app changes on a branch with a PR, per CLAUDE.md), following the report's Fix plan.

**One part per audit, every kind of finding.** The whole repo is never audited in one go (decided 2026-12-26: five full
reads in seven weeks, each for one or two kinds, gave lists too long to finish, and each missed bugs the next one found).
What spans the parts has an audit of its own, `cross` (step 6).

**Cost:** 200,000-300,000 subagent tokens and 2-4 minutes an agent (measured 2026-12-25). A part of two areas is 4
agents, about 1 million tokens; `app` is 6, `build` and `cross` 2. Say the number of agents before launching them.

## Arguments

Given: `$ARGUMENTS`

- A part's name, or `cross`: audit that.
- Nothing: the part that is due (step 1).
- Paths (e.g. `app/explorer.jsx`): those files only, as one area with its two agents. The report's header names no part
  (`Part: -`), so it doesn't count as the part's audit.
- Kinds (correctness, security, debt, tests, structure): only the agent that looks for them. The report then says
  `Part: -` too, as half an audit.
- `--max-agents N` caps the subagent count: fewer areas of the part, never one agent for both roles. Say which areas were
  left out, and put `Part: -`.
- "everything" or "the whole repo": say that audits go by part, name the order the script gives, and start with the first.
- Anything else: ask before starting.

## 1. Pick the part

`node .claude/skills/audit/parts.cjs` lists the parts by the source lines changed since each was last audited. The first
one is due. It is only a suggestion against what the user asks for. If nothing changed in a part since its last audit,
say so and don't audit it again unless the user insists.

The script fails when a tracked file is in no part: put it in the area it belongs to by what it does, in `parts.cjs`,
before going on.

Then read the part's last report (or, with none by part yet, the reports from 2026-11-27 on for the part's files) and
**check its Fix plan against `git log` before writing any brief**. An unticked item may be merged all the same (on
2026-12-25 four were, and seven agents had to be corrected midway). List the fix commits since that report with their
PRs, and what is really still open: both go in the briefs.

If the last report's Fix plan is mostly untouched, say so before starting: another list on top of it may not be what the
user wants.

## 2. Areas and agents

`node .claude/skills/audit/parts.cjs <part>` gives the part's areas, each file's lines and its commits since the last
audit. That list becomes the report's coverage table. `replay` is one file: its two areas are its halves, cut at a
function boundary near the middle. An area over about 3,000 lines of source is split by what its files do (change
`parts.cjs`): an agent reading more runs out of room and skims the end.

Each area gets **two agents with different roles**, both reading all its source in full:

- **Bugs**: correctness (wrong edge cases, races, unhandled failures, state that can go stale) and security (tokens and
  storage, `fetch` targets, untrusted files and text, what reaches HTML, workers, the CSP and headers in `build`)
- **Upkeep**: tests (behaviour no test exercises, tests that can't fail), structure (rules only a browser reaches) and
  debt (copies that drifted apart, dead code, overgrown functions, lists kept in step by hand)

The live suite, `tests/live/site.test.cjs` (~10,000 lines), belongs to no area: each Upkeep agent greps it for its area's
subtests and judges those as well (can they fail?). Its shared helpers go to `build`.

**Hot spots.** Findings in the files that change most go earlier in the Fix plan, and a structure candidate in a file
that hasn't changed in the last 300 commits is low at most:
`git log -300 --no-merges --name-only --pretty=format: | grep -v '^$' | sort | uniq -c | sort -rn | head -25`

## 3. Launch them together

Use `general-purpose` agents, not `Explore` (Explore reads excerpts, and bugs hide in the middle of long functions), in
the background. Write the shared part of [agent-brief.md](agent-brief.md) to a scratch file once, and give each agent its
path with its area, role, files, counts and key questions. The brief carries the read-only rule, the context to read
first, the finding format and the severities:

- **high**: a viewer loses data, sees a wrong result or is exposed **now**, or copies have **already** drifted, or a
  common change is error-prone today. Something that caused a bug in the past but shows no drift now is medium
- **medium**: a real bug with a narrow trigger, or debt that already costs
- **low**: everything else worth knowing

A **missing test** is medium only when the rule was broken on purpose and no test noticed (step 4), when a fix since the
last audit has no test that would catch it coming back, or when a slip would lose the viewer's data. Any other missing
test is low, however sure the gap is. High is for a test that passes while something viewers use all the time is broken.

## 4. Check and merge

As each agent reports, check its findings while the others run:

- **Check** every high and medium finding: open the cited lines (a `grep`/`sed` batch per agent is enough) and confirm
  the scenario happens: the guard isn't elsewhere, the caller can really pass that value. Drop what doesn't hold, move
  what's overstated to its proper severity, and count both. Low findings may go in unchecked, marked so. Keep a list of
  the highs and mediums taken on the agent's evidence alone: the report's Not checked section names them.
- **Reproduce** a bug in a plain module with a small `node` script, alone and bounded; never a browser.
- **Break rules on purpose**: for a rule in a plain module said to be untested, make the change the finding describes and
  see whether the node tests notice. It is the strongest evidence there is for a missing test.
  - Never in the checkout: copy `app/`, `src/`, `vendor/`, `openings/`, `tests/*.cjs`, `tests/fixtures/`, the root
    `*.cjs` files, `render.yaml` and `LAYOUT.md` to `$TMPDIR`, and delete the copy afterwards.
  - Run the unmodified tests there first; they must pass. With a file missing they fail anyway, and every broken rule
    then looks caught.
  - One rule at a time, restored before the next, with every test file that loads the module. Say when the edit matched
    nothing. Split the rules over a few copies run side by side (at most 3, for the laptop's memory).
  - Exit 0 means nothing noticed: mark the finding **Broken on purpose**. If a test caught it, drop the finding.
  - A rule said to be dead gets a sweep with and without it over its inputs instead.
- **Fixes without a test**: for each fix commit since the last audit (step 1), `git show --stat` and ask which test would
  fail if it were undone. None: a finding.
- **Merge** what both agents of an area, or several areas, reported: keep one, with all the locations, and note
  "reported by N agents". Those are usually the most important.
- **Outside the part**: a real bug found in another part's file is kept, labelled with that part. Anything else there is
  left for that part's own audit.
- **Structure candidates: at most two in a report**, chosen once every agent has reported (each Upkeep agent sends one at
  most): the ones whose rules change most and can lose data or spoil a game. The others get one line, with their count of
  rule changes. Check each before keeping it:
  - which rules, by name, and that no node test reaches them (grep `tests/*.test.cjs` for the hook or component; a hit
    only in `tests/live/` means browser-only);
  - what the code depends on (the engine, a Lichess client, `localStorage`, the clock, timers) and that each can be
    passed in. A dependency is worth passing in when it has two users, the real one and a test's stand-in; with only
    one it is just indirection;
  - that the docs don't record the current shape as a decision.
  High when the rules changed in several of the last 300 commits; medium when they exist but are settled; else low.
  The first one done was `useMoveEval` → `MoveEval` (`app/move-eval.js`, PR 220): its commits and tests are the pattern.

The report should be a list the user can finish: past about 15 lows, keep the ones that matter and say how many were left
out. Highs and mediums are never cut.

## 5. Write the report

Path: `docs/audits/YYYY-MM-DD-<part>.md` (e.g. `2026-12-28-export.md`). `parts.cjs` reads the second line to know when a
part was last audited, so keep its form exactly: `Commit: <sha> · Part: <part> · …`, with the commit the agents read.

```
# Audit YYYY-MM-DD: <part>
Commit: <short sha> · Part: <part> · Agents: <n> · Findings: <high>/<medium>/<low> · Dropped on checking: <n> (<n> moved; <n> duplicates merged)

## Summary
Three to five sentences: the state of this part, the few things that matter most, any bugs found.
Most changed files in it (last 300 commits): `<file>` <n>, …

## Fix plan
Not started (date). Each item is one PR on a branch (they change the page; see CLAUDE.md's Workflow),
in this order. Line numbers are at commit <sha>: find the code by the quoted evidence if they have moved. Tick an item, with its PR number, in a commit on that PR's own branch.

- [ ] 1. **<bugs first>**: …
- [ ] 2. …
(2-5 items, each naming the findings it covers; the largest refactors last. An item that changes only tests or docs goes
straight to `main`: say so in it, and it is ticked in the same commit)

The rest can ride along with the PR that touches the same file, or wait for this part's next audit.

(a structure item, if any: it moves rules without changing what the viewer sees. Before any code, its interface is
agreed with the user: what a caller passes, what it gets back, what is passed in. Its PR adds node tests at the new
module's interface and leaves the live tests unedited, as the proof; anything that looks wrong on the way is reported,
not fixed in the same PR.)

## Since the last audit
This part's last report (or the ones before audits went by part, for its files): each finding and Fix plan item fixed /
still open / no longer applies, and which fixes have no test.

## Findings
### High
### Medium
### Low
(each in the finding format, its `file:line` as a link relative to docs/audits/, e.g.
[app/x.js:12](../../app/x.js#L12); grouped under the area names)

## Coverage
| Area | Files | Bugs agent read in full | Upkeep agent read in full | Not covered |

## Not checked
What this audit couldn't see: runtime behaviour, other browsers, anything skipped and why; which findings are read from
the code and not reproduced; which highs and mediums rest on the agent's evidence alone.
```

Commit the report straight to `main` only when the user asks (it's docs). Then, in chat: the summary, the high findings,
the decisions the user has to make, and the Fix plan's first item as the question of what to fix first.

## 6. The cross-cutting audit (`cross`)

For what no single part shows. Run it when the user asks; suggest it once every part has been audited since the last one,
or after a change to sign-in, the CSP or the service worker. It works from searches and lists, not full reads: two agents.

- **Security and lists**: each token from sign-in to every request that carries it; every host fetched against the CSP
  and `KEEP_HOSTS`; storage keys, and what Clear saved data and the resets do with each; what untrusted text (PGN tags,
  file names, answers from Lichess and Queen) reaches; every list kept in step by hand, compared entry by entry (VENDOR,
  SW_LOCAL, cache names, LAYOUT.md's pins with sha256sum, `VisionCore.FILES`, `buildFilter`, the CI jobs and test
  patterns, the versions in CLAUDE.md and test.yml)
- **Copies and docs**: the same rule or helper written in two parts, above all copies that already differ; and CLAUDE.md,
  the spec (`docs/spec.md`, `docs/spec/`, `docs/roadmap.md`, `docs/known-gaps.md`, `docs/decisions.md`), LAYOUT.md and
  README saying something the code no longer does (the docs are read in full, the code looked up)

Steps 1 (its last report's Fix plan), 4 and 5 apply as they are, with `Part: cross`. Docs fixes go straight to `main`.
