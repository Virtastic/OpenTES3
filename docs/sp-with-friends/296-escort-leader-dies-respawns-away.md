# 296: A leader who died mid-escort and respawned far away stranded the friend beside the escort copy

- **Where:** `server/src/phase/escort.ts` rebindFollow / sweep.
- **What:** a partied escort (A leads, B shares the copy). A dies mid-escort. After the 60 s death wait the respawn puts A (same session) at the respawn point, far from the copy. The copy kept following A's session; B, beside it, held the escort open (a member near = never abandoned), so for B the NPC stood frozen (or set off after A) for as long as B stayed.
- **Reproduce:** party A+B, start an escort (an AiEscort/AiFollow quest on a phase-relevant NPC), A dies to a creature on the way and respawns; B stays with the NPC.
- **Who:** parties on escort quests. **Severity:** medium (quest stalls for the friend until they walk away for 2 min).
- **Root cause:** finding 210 rebinds only when the leader's session is gone; a live but distant leader was never re-bound.
- **Fix (OT3-1777):** when the followed leader is not in or beside the copy's cell for `LEAD_AWAY_MS` (15 s; a door crossing reports the copy's new cell within a sweep or two), a member beside the copy takes the escort on (vanilla's escort follows "the player" who is there). While A's body lies beside the copy, it is still A's.
- **Scenario:** s1682 (written, unrun): A dies, respawns, is moved to Ald-ruhn, Temple; the copy goes to B within 20 s and B leads it on.
- **Proof:** `server/test/escort.test.ts` "finding 296" (failed first: follow stayed 1, expected 2); all 30 escort-related test files pass (395 tests); tsc clean. Server only: ships with the peer (tier2) image; no engine rebake.
- **Death lead, the other scenes read (no defect found):**
  - *ForceGreeting sequence* (Bloodmoon `cariushuntScript`: distance 512 + 1.5 s timer -> ForceGreeting, `doOnce`): the script is client-class, its locals live in the dying player's engine and are not reset by the respawn (no reload). The greeting re-fires when the player comes back within 512 with `doOnce` still 0; once greeted, the journal stage was already written (an INFO result runs as the greeting opens). Not stuck; a friend's copy runs its own locals.
  - *Timed ambush / quest fight* (fork.ts): the player's death leaves the fight fork; once nobody of the fork's phase is in or beside the cell (after the respawn) the fork is dropped and the original stands at full health for them (the moral equivalent of vanilla's reload). Quest stage is per character; a friend's world is untouched.
