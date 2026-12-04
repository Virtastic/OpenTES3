# 083: "Follow me" or "wait here" said to a player's own copy of an NPC was dropped

- **Where:** `server/src/core/worldstate.ts` (the `ActorAI` follow branch, the old `TODO(P9)` at
  "follow claim on a variant"; new `variantFollowClaim`), `server/src/phase/escort.ts` (`start`,
  `orderOnEscorted`).
- **What vanilla assumes:** one player, one copy of every NPC. A dialogue result `AiFollow player`
  makes the NPC follow; `AiWander` ("wait here") stops it.
- **What happened with friends:** a quest NPC a player escorts is that player's private copy (a
  variant, OT3-271), and it stays a copy at rest where an escort ended in another cell (abandoned,
  ended by order, after a restart). A dialogue result runs on the talker's client; the only thing
  the server hears is the companion claim (`companion.lua` -> `ActorAI follow`). The server marks a
  claim on a copy the claimant sees with `vphase`, and then dropped every such follow claim. So:
  - talking an escort NPC left in another cell into following again: the journal advanced, the
    puppet stacked a Follow package, the copy on the peer never moved ("agreed but just stands");
  - a dialogue "wait here" to a running escort copy: the copy kept following.
  Script-ordered follows (`ScriptOrder`, client-class scripts) were not affected; dialogue results
  (`ordersPuppet` is false for them) were.
- **Who / severity:** medium. Any escort quest whose NPC is recruited or dismissed by dialogue after
  the copy exists; reachable alone and in a party (sharers see the same copy).
- **Fix (unbaked: peer only; OT3-1525):** a follow claim on a variant goes to `variantFollowClaim`: "follow
  me" (inside the conversation) goes to `escort.start` (a running escort answers `already`, a copy at
  rest in another cell walks on from there); a refusal sends `ScriptOrderRefused` so the talker's
  puppet drops its package; a dismissal ends the claimant's escort where the copy stands
  (`orderOnEscorted`). The shared original is never ordered. A claim without the conversation (the
  copy's own re-report) is ignored quietly, with no moderation note.
- **Proof:** `server/test/worldstate.test.ts` "a follow claim on a variant the player sees starts or
  ends their escort copy, never the original (finding 083)" (fails on the old code: no order); the
  escort, variant and worldstate suites and tsc pass.
- **Needs:** a peer (tier2) rebuild.
