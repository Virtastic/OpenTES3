# Standing goal for OpenTES3 (v2) work loops

The `/goal` text is the block below. The rest of this file explains it.

```
Get OpenTES3 (v2, branch OpenTES3, Plane project OT3) to a proven, playable build on
play.opentes3.com, working through Plane in roadmap order:
(1) Playtest gate: every open ticket in the Plane module "Playtest 2026-11-16 readiness" is closed;
    the OT3-407 gate passes twice in a row on one RC head (HARNESS_RETRY=0, HARNESS_LANES=1, plus
    s170/s241); capacity soak OT3-308 and isolation soak OT3-306 pass; the migration dry run
    OT3-305 passes on a copy of the live data; deploy/build-prod.sh produces verified images.
(2) Then audit Phase 1: the main quest and the first contract of each faction are completable for
    two players (OT3-438 and the faction scenarios pass).
Each iteration: sync git and Plane, take the highest-priority open ticket on the current path,
fix its root cause with a test, run the cheap checks, commit one ticket per commit as
"CL (OT3-nnn): ..." on OpenTES3 only, and update Plane (state + comment with the hash). Bake and
sweep only when nothing known is open for the gate; every FAIL becomes a ticket. Follow AGENTS.md
and CLAUDE.md: one docker build at a time under /tmp/omw-build.lock with >=10 GB free, never touch
v1 branches. Stop and ask before any push, any deploy or restart on the VPS, any product decision
(OT3-313, OT3-405..409), or anything destructive. Done for (1) when the gate evidence is pasted
into Plane and docs/GATE-EVIDENCE-V2.md and the maintainer has the go/no-go for deploy.
```

## Why this shape

- **Plane is the queue.** The goal names the gate, not individual tickets, so the loop always
  re-reads the current state rather than following a stale list.
- **Proof, not code.** As of 2026-11-15, 314 tickets are "Awaiting Bake/Sweep": the code is
  written but unproven. The bottleneck is integration and evidence, not new features. That is why
  the exit conditions are gates passing, not tickets touched.
- **Expensive steps are batched.** A bake plus a full sweep takes hours (see CLAUDE.md), so the
  loop runs one only when nothing known is open.
- **The human holds the outward-facing switches:** push, deploy, product decisions. Without those
  limits a loop can do real damage on a shared production VPS.

## Snapshot when this goal was written (2026-11-15)

- Plane OT3 had 505 items:
  - 23 Backlog, 5 In Progress, 314 Awaiting Bake/Sweep, 137 Merged, 2 Shipped, 24 Cancelled.
  - Of the 314 awaiting, 27 are urgent and 101 high.
- `OpenTES3` was 597 commits ahead of `origin/OpenTES3` (not pushed). The last commit was on
  2026-11-13.
- Seven fix branches from the 2026-11-12 batch still had commits that were not on `OpenTES3`:
  `ot3-fix-containers`, `-outbox`, `-falsepos`, `-clientux`, `-wire`, `-tables` and `ot3-luafix2`.
  `git cherry` shows 1 to 15 unapplied patches each. Settle these first; they may hold the
  inventory-freeze (OT3-453) and journal-rollback (OT3-454) fixes.
- play.opentes3.com was serving a build deployed on 2026-11-09 (engine `4a90254509bc`), older
  than every fix since.
- No full sweep had passed on the current head, and no module gate was signed off.
