# Standing goal for OpenTES3 (v2) work loops

The `/goal` text is the block below. The rest of this file explains it.

```
Get OpenTES3 (v2, branch OpenTES3, Plane project OT3) to a proven, playable build on
play.opentes3.com, working through Plane in roadmap order:
(1) Playtest gate: every open ticket in the Plane module "Playtest 2026-11-16 readiness" is closed;
    the OT3-407 gate passes twice in a row on one RC head (HARNESS_RETRY=0, HARNESS_LANES=1, phase tables
    on, plus s170/s241); capacity soak OT3-308 and isolation soak OT3-306 pass; the migration dry run
    OT3-305 passes on a copy of the live data; deploy/build-prod.sh produces verified images.
(2) Then audit Phase 1: the main quest and the first contract of each faction are completable for
    two players (OT3-438 and the faction scenarios pass).
Go as fast as the 32-core / 60 GB laptop allows. Each iteration: sync git and Plane, cluster the
open tickets and sweep FAILs on the current path, and fan out one agent per cluster in its own
worktree. Each agent fixes the root cause, adds a test, runs single test files, and commits one
ticket per commit as "CL (OT3-nnn): ..." on its branch. Meanwhile keep the bake and triage-sweep
pipeline busy (engine and peer baked in parallel under /tmp/omw-build.lock, HARNESS_LANES 2).
Cherry-pick the results onto OpenTES3 only, and update Plane (state, plus a comment with the
hash). Every FAIL becomes a ticket. Follow AGENTS.md and CLAUDE.md (memory guard: keep 8 GB
free), and never touch v1 branches. Stop and ask before any push, any deploy or restart on the VPS, any product decision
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
- The fix and batch branches (`ot3-fix-*`, `ot3-luafix2`, `ot3-b9`..`b14`, `ot3-c1`..`c4`,
  `ot3-r1-crime`, `ot3-505`) are all integrated. They landed as rewritten `CL (OT3-278): …`
  commits, or through the `ot3-head2` integration branch, which `OpenTES3` was fast-forwarded to
  on 2026-11-15. The only work deliberately left out is `ot3-c2-cluster` (peer cluster Stage 3,
  off by default, Phase 3) and `ot3-webgpu-wave` (optional module 25).
  - `git cherry` reports false "+" entries for these branches, because conflict-resolved
    cherry-picks change patch-ids. Compare by subject or by content instead.
- The local Docker store was empty, so the first bake had to rebuild `openmw-builder64:1` too.
- With the restart and relog lane merged, the OT3-407 gate list is 40 suite scenarios (the 35 in
  GATE-EVIDENCE plus `s425 s426 s427 s428 s432`), plus `s170` and `s241` through
  `run-fresh-install.sh`.
- play.opentes3.com was serving a build deployed on 2026-11-09 (engine `4a90254509bc`), older
  than every fix since.
- No full sweep had passed on the current head, and no module gate was signed off.
