# 522: creatures far from every player hopped in the air

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`Actors::update`), on the client.
- **What:** beyond the actors processing range (7,168 units) the engine hides an actor and does not move it. A friend's
  body is exempt, so that a friend stays on screen (backlog 348). The exemption asked for "a puppet with no content
  RefNum". On a client every creature of a levelled list is that too. So those were drawn out there and fell from their spawn
  marker to the ground, while the sim peer's copy, which nobody is near, slept at the marker's height. Every 2 s the far-gap
  rule snapped the client's copy up again.
- **Live:** 369 of 383 far-gap snaps in nine days: rats, scribs, nix-hounds, bears, kwama foragers; no distance on the
  ground, 129 to 252 units up.
- **Who:** anybody looking across open land with a long view distance; and the cost of animating and moving every such
  creature. **Severity:** medium.
- **Fix:** the exemption is for another player's body only (`isPlayerPuppet`). A far creature is hidden and still, as in
  the single-player game, and the first step inside the range sets it on the ground on both sides.
- **Changes for the player:** a levelled creature, a friend's summon or pet more than 7,168 units away is no longer drawn. Placed
  NPCs and creatures already were not.
- **Reproduce / proof:** `server/test/farcreatures.test.ts` (source rules; the loop is not host-compilable). Not run in a
  browser. After the release the live count of far-gap snaps should fall by about 96 %. Engine rebake. OT3-2237.
