# 330: a drop left in a stronghold could be taken by anyone, and the litter caps deleted it

- **Ticket:** OT3-1755 (child of OT3-1063)
- **Where:** `server/src/core/worldstate.ts` (`take`, the human drop path and `expireLitter`), `server/src/server.ts` (`world.ownedHome`), `openmw/files/data/scripts/mp/objects.lua` (take refusal notice)
- **What:** A stronghold (Tel Uvirith, Indarys Manor, Rethan Manor) belongs to its builder: its stages, chests and closets are per character (OT3-422, OT3-198). A player's drop, though, is one shared placed object. Vanilla players decorate their stronghold by putting trophies and artifacts on shelves. Here, any passer-by who was not a party guest could pick those up, and so could another character who had built the same stronghold. The litter caps (OT3-167) also deleted the owner's oldest display for good. That happened past 100 of the owner's own drops in that cell, or past 500 drops by anyone, so a stranger dropping 500 bottles there wiped the owner's display.
- **Reproduce:** The owner drops `daedric_crescent` in `Tel Uvirith, Tower Upper`, and a stranger in the same cell sends ObjectTakeRequest: the stranger gets ok. Or the owner drops more than 100 items: the first one is deleted.
- **Who:** Anyone who keeps things on the floor or on the shelves of their stronghold.
- **Severity:** medium: items are lost for good.
- **Root cause:** Placed objects have no notion of a player home. Only the party-guest view (OT3-198) was read-only.
- **Fix:** In a stronghold interior (`strongholdAt`), a net drop goes back only to its dropper's account. Anyone else is refused with `not_yours`, and the client shows `cl.take.not_yours`. The litter expiry is skipped there. The 2000-object placed cap still bounds the cell, and it refuses a drop rather than deleting one. One limit remains: a guest cannot leave a gift on the floor for the owner (trade instead). Strangers still see the dropped items; they just cannot take them.
- **Proof:** `server/test/strongholddrops.test.ts`. Before the fix, 2 of its 3 tests failed: a stranger's take was ok, and the first trophy was deleted. Lua runner passes. Needs a server update and an engine rebake for the client notice string; no peer rebuild.
- **Status:** fixed, unbaked
