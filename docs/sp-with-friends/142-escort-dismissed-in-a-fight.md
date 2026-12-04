# 142: an escort attacked on the road was dismissed (the ACTIVE AI package was read)

- **Where:** `openmw/files/data/scripts/mp/companion.lua`, `followedPlayer` (OT3-1613); helper
  `shared.escortPackageFor`.
- **What:** an NPC escorting a player (AiEscort with a destination, recruited in dialogue) that got
  into a fight read as "follows nobody" for as long as the fight lasted.
- **How to reproduce:** recruit an escort on a shared claim, lead it past a hostile creature. On
  the holder the actor's report flips `escort:<id>` -> nil (`companionReport`), the viewers' puppets
  lose their Escort, and the escorting player's client sends a dismissal (`actor.follow_claim
  follow=null` in the server log); after the fight the escort stands still.
- **Who:** every player on a dialogue escort that meets anything hostile (most escort routes).
- **Severity:** high (the escort quest stalls; the NPC must be re-recruited, if the dialogue allows).
- **Root cause:** `AiSequence::stack` puts AiCombat on top and keeps the Escort under it (AiCombat
  does not cancel other packages). `followedPlayer` found the escorted player through
  `getTargets('Escort')` (the whole stack) but took the destination only from
  `getActivePackage()`, which was the Combat. The holder sent `follow = nil`; the server relays a
  holder's ActorAI verbatim; `MP_ActorAI` with no follow removes Follow and Escort on every
  puppet; the escorting player's own client (its `claimedFollow` set) then reported the dismissal,
  which the server accepts from the owner, stores, and relays to the holder, which drops the real
  package. The Follow branch already read the whole stack for exactly this reason (its comment);
  the Escort branch did not. The runner's AI mocks had no package stack, so nothing modelled it.
- **Fix:** the Escort package aimed at that player anywhere in the stack (`I.AI.forEachPackage`).
- **Not checked (closed by finding 143):** script-ordered escorts that fork a variant (escort.ts) take another server path;
  whether the holder's nil report reaches their copies was not traced.
- **Proof:** Lua runner "finding 142: ..." (4 checks): the old code fails (no helper; followedPlayer
  reads getActivePackage). Runner 4291/0. Harness: s1562 (an escort fights the shore mudcrab, two players watching; unrun) on the next
  bake (client + peer Lua: engine rebake and peer image).
