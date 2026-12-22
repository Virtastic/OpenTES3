# Standing goal for OpenTES3 (v2) work loops

The `/goal` text is the block below. The rest of this file explains it.

```
Make OpenTES3 (v2, branch OpenTES3, Plane project OT3) a game friends can play from start to finish on play.opentes3.com: multiplayer gameplay first, WebGPU as the default renderer that never breaks, smooth on low-end machines.

DONE when A to E all hold on ONE release head, with the log lines, commit and engine hash shown here and in docs/GATE-EVIDENCE-V2.md:
A. Gameplay: the 40-scenario gate list plus s170 and s241 passes twice in a row (HARNESS_RETRY=0, HARNESS_LANES=1, phase tables on, idle machine). A full sweep of the same head has no FAIL left unexplained. No urgent or high gameplay defect is open under OT3-1063. Loading in is quiet: no yelling, attacks or combat noise.
B. Quests: docs/QUEST-COVERAGE.md shows the main quest and the first contract of every joinable faction passing for two players.
C. WebGPU: default in Chrome, Edge and Firefox. The WebGPU scenario set passes with zero wgsl misses, no missing meshes or textures, no black screen, and no freeze over 1 s after loading. WebGL2 is used only when the browser has no WebGPU or as the last step after a GPU failure.
D. Low-end: on the low tier at 1080p, Seyda Neen, Balmora, Vivec and one interior hold 30 fps (p50) with p95 frames under 50 ms, and a 60-minute session does not run out of memory. State which hardware each number came from; live telemetry from integrated GPUs counts, a fast desktop GPU alone does not.
E. Release: deploy/build-prod.sh images are verified, the deploy dry run is clean, and I have the go/no-go.

HOW, every iteration:
1. Sync git, Plane and the live logs (read-only). Work in this order: player reports, lost progress or data, crashes and freezes, multiplayer gameplay, quests, low-end speed, looks.
2. Keep exactly one agent on OT3-1063 and one on OT3-1065; respawn a finished one before anything else. Fan out one agent per subsystem, each in its own worktree from OpenTES3.
3. A defect counts only with a failing test, a scenario or a live log line. Fix the root cause, one ticket per commit, "CL (OT3-nnn): ...".
4. Cherry-pick onto OpenTES3, run the Lua runner and full suite on a snapshot, bake engine and peer, prove on the Arc GPU with one lane. Every FAIL becomes a ticket. Code without a passing run is "unproven", never "done".
5. Ship small: when a set is proven, build it and ask me to deploy it; do not hold it for the next bundle. After each deploy, read the next day's live logs and ticket every new error.
6. Keep making the graphics better (lighting, god rays, water, shadows, textures, distance), without costing the low tier its frame rate. The look stays Morrowind and the HUD stays vanilla.
7. Review new GitHub pull requests and issues; tell me which are worth taking and why.

LIMITS: follow CLAUDE.md and AGENTS.md (tests through ci/capped.sh, 8 GB RAM and 20 GB disk free). Fix WebGPU problems at the cause; do not roll it back to opt-in. Do not re-plan the closed OT3-308 soak. Never touch v1 or other services on the VPS. Stop and ask me before any push, any deploy or restart, any GitHub comment, merge or close, any product decision, and anything destructive.
```

## Why this shape

- **It names outcomes, not tickets.** Rewritten 2026-12-22 on the maintainer's order: gameplay with friends first,
  WebGPU as a default that works, and speed on low-end machines. The 2026-11-15 goal (gate plus audit Phase 1) is
  kept inside it as A and B.
- **Plane is the queue.** The loop re-reads the current state rather than following a stale list.
- **Proof, not code.** On 2026-12-22, 366 tickets are "Awaiting Bake/Sweep": written but unproven. So the exit
  conditions are runs that pass, not tickets touched.
- **The numbers in D are proposed by the coordinator,** not measured and not yet confirmed by the maintainer. The
  laptop's Arc A750 is a desktop card, so it cannot prove them alone.
- **Expensive steps are batched.** A bake plus a full sweep takes hours (see CLAUDE.md), so the
  loop runs one only when nothing known is open.
- **The human holds the outward-facing switches:** push, deploy, product decisions. Without those
  limits a loop can do real damage on a shared production VPS.

## Status 2026-11-27 (head `8fcd3763`, measured against the previous goal)

The evidence is in `docs/GATE-EVIDENCE-V2.md`; logs are in `~/opentes3-work/logs/`.

- **(1) Playtest gate.** Met once and live: the decided 40-list plus s170 and s241 passed twice on `780a3d98` and
  on `75690b46` (2026-11-19, one lane, no retry), the production images were verified, and `75690b46` was deployed
  on 2026-11-19. OT3-305 (migration on a copy of live data) and OT3-306 (isolation soak) passed; the maintainer
  closed OT3-308. In the Plane module "Playtest 2026-11-16 readiness", 6 items are open: OT3-158 (full sweep on the
  launch head) and OT3-159 (human playtest) in Backlog, OT3-326, OT3-909, OT3-910 and OT3-911 Awaiting Bake/Sweep.
- **On today's heads:** the 25 journey scenarios plus s170 and s241 passed twice on `38f6eae2` and twice on
  `8fcd3763` (no retry, one lane). The other 15 of the 40-list passed only in the 2-lane full sweep of `c2ab0bde`,
  so the formal 40-list gate has not run on a 2026-11-27 head, and no 2026-11-27 head is built for production or
  deployed.
- **Full sweep of `c2ab0bde`:** 336 PASS, 0 FLAKY, 4 FAIL, 7 SKIP of 347. The four FAILs were the first runs of new
  scenarios: one real bug (s463, OT3-952) and three scenario assumptions (s464, s912, s943). All four are fixed and
  passed alone since; s463 passed after OT3-953 and OT3-954 too.
- **(2) Audit Phase 1:** the main-quest kill gates (s445, s446, OT3-438) and the nine faction first contracts
  (s480-s488) passed in the full sweep of `c2ab0bde`.

## Snapshot when the first goal was written (2026-11-15)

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
