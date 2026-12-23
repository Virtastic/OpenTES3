# 271: a bought pet's follow claim was never filed, so finding 270's fix never fired

- **Where:** `server/src/core/worldstate.ts` followClaim; `openmw/files/data/scripts/mp/actors.lua` noteFollow (peer).
- **What:** Rerlas Mon's pets (`rat_pack_rerlas`, `rat_rerlas`, `scrib_rerlas`) carry a built-in `AI_F` of
  `player` (Tribunal.esm CREA records; MS_BadPets "selling off": `PlaceAtPC, rat_pack_rerlas, 1, 256, 0` ...
  `Goodbye`). The buyer's PlaceAtPC is forwarded to the peer, which places the pet as the buyer's private
  spawn and holds it. Nothing named the buyer as the pet's leader:
  - **On the peer** `player` resolves to the parked dummy player. `playerIdOf(dummy)` is nil, so the holder
    reported `ActorAI follow=nil` ("follows nobody"), which strips Follow off the buyer's puppet, and the pet
    on the peer trailed the dummy instead of the buyer.
  - **On the buyer's client** the puppet's record follow is reported as a claim (companion.lua ->
    noteFollow, non-holder path), but followClaim refused it: "follow claim without the conversation"
    (the conversation was with Rerlas Mon, not the new pet; it also ends in Goodbye) and a moderation note
    on an honest buyer.
  So `followedBy` never held the pet, and finding 270's exemption (`privateSpawnSweep` reads the claim)
  never fired: the pet was still swept after 15 minutes or at logout.
- **Who:** anyone who buys a pet. **Severity:** medium (completes 270; paid gold and stored items lost).
- **Fix (OT3-1729):** followClaim admits the owner's claim on its own private spawn with no conversation
  (`ownPrivateSpawnClaim`; nobody else can see it) and never forks it; the peer's noteFollow stays silent for
  a follow of a player that names nobody (its dummy), so the buyer's puppet keeps Follow until the claim
  reaches the peer and starts Follow on the buyer's avatar.
- **Proof:** `server/test/privatepet.test.ts` (2 new tests fail before: no export); Lua runner block
  "finding 271" (fails before: n=1); tsc clean; worldstate.test.ts 53/0. Scenario **s1684**
  (`OMW_PRIVATE_SPAWN_TTL_MS` seam in server.ts, 20 s) not run yet. Needs an **engine rebake** (actors.lua)
  and a **peer rebuild** (server). Not covered by s1684: storing an item in the pack rat (chest:adopt adopts
  Containers only).
- **Second half (OT3-2951), seen in s2033 on 60271e3a:** the claim was filed and gone again 1.2 s after the purchase.
  The simulator was silent about the pet following its dummy player, but not about the end of that: the claim starts Follow on
  the buyer's avatar, which is an NPC to the pet's own script (`companion.lua` counts players only), so the script reports
  "nobody". That was sent, the buyer's puppet lost its Follow, and the buyer's page ended its own claim. The rat stood where it
  was bought, "Stay" had nothing to end, and 270's sweep could take it with its load. `noteFollow` now keeps the end of a
  dummy's follow silent too, once, and only on the simulator. A real "stay" travels from the owner's page and is unchanged.
  Live (8093645c) has neither half: there the claim is refused outright.
  **Proof:** Lua runner, block "finding 271" (two checks fail before; one pins the page's "stay"). Not played yet: s2033
  now fails 746 when the rat follows nobody after the purchase or after the restart. Engine and peer rebuild.
