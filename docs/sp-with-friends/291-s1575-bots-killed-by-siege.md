# 291: s1575's bots were killed by the Skaal siege wolves before the checks ran (scenario fault)

- **Where:** `wasm-build/mp-scenarios/s1575-skaal-werewolf-is-wolf-on-peer.mjs` (finding 176's proof).
- **What:** proof 13b (8093645c) failed s1575 both tries. Try 1: the claw check passed (A at 127 of a
  toughened 515), then A and B died (`player.death` 23:30:49 / 23:30:52, respawn at -2,-9) and the
  late joiner C never reached Joined (gateway 502 on the page, load). Try 2: A and B died at
  23:41:52 / 23:42:04 while A was still waiting to see the seven wolves, so "does not see
  bm_werewolf_skaal1a3" after the respawn in Seyda Neen.
- **Who is affected:** nobody in the game. A real player fights or flees; the bots stand still among
  seven werewolves. That the wolves took 515 health in about a minute is itself the evidence that
  finding 176's fix works (they fight as wolves on the peer).
- **Severity:** none for players; it hid the proof of 176 and its late-joiner follow-up.
- **Fix (scenario only):** `keepFull` (from `_bm2.mjs`, as s1221 and s1460-s1465 do) on A, B and C
  from before each steps out; A's top-up stops only for the claw window; `noDeath` before the claw
  verdict, after it, and for B before C joins; C is toughened too.
- **Proof:** `server/test/s1575plan.test.ts` (failed before the edit, passes after). The next harness
  run of s1575 is the real proof. No engine rebake, no peer rebuild. OT3-1739.
