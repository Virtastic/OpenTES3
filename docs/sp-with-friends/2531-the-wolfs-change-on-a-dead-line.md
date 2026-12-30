# 2531: a change into or out of the wolf on a dead line cost half the health, or was seen

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`applyPhase2`; the mend is `keepLiveForm`).
- **Seen:** not in a run; found by reading what a character gains or loses in one moment (OT3-3537). The live build and the Christmas release have it.
- **What the player sees, night falling on a dead line:** the page reconnects by itself and they hunt as the wolf. In the morning their maximum health is half of what it was, for good.
- **What the player sees, day breaking on a dead line:** they are a man again, the page reconnects and makes them the wolf once more, and some seconds later they turn back. If anybody stands near, they are a
  known werewolf for good, with the bounty of 1,000.
- **Who:** werewolves, and whoever wears the Ring of Hircine; alone too. The change must fall into the seconds of a lost line or into a restart of the server (two minutes are one hour of the game).
  **Severity:** high for that character, rare.
- **Reproduce:** as a werewolf above level 1, cut the line shortly before nine in the evening, put it back shortly after; look at the health bar after six in the morning.

## Root cause

The restore after a reconnect took the form from the record alone. The record was from before the change. Its maximum, the man's, was written onto a body that was the wolf already, and the engine halves whatever it
finds at dawn. The server takes an exact halving as honest. The other way round the restore saw "wolf" in the record and changed the man's body again; to the game's script that is a new wolf in daylight, whom it turns
back before everybody's eyes.

## Fix

Before the restore, the record is brought to the form of the body, if that body is this character's already: the exact doubling or halving of the health maximum, and the body's own bars. Magicka and fatigue follow
the form's attributes, so the record's would leave a man at dawn without magicka. They are read once, before the first rebuild of the body, and kept for a restore that is cut off and begun again. The server hears the new
maximum at once, not when a bar next moves. The wolf keeps its hide on and does not get the man's armour back for the night. The new form goes to the server
with the first look after the reconnect, as before. A page that has just been loaded still takes the form from the record (OT3-899), also when its first login was cut off.

- **Level 1:** the login's own repair of the maximum finds nothing to do on a record the mend leaves behind.
- **Almalexia's blessing** (10 health) is inside the maximum in both forms, and stays so.
- **The Ring of Hircine** goes the same way; nothing here asks who made the wolf.

## Not covered

- **The server cannot tell this halving from an honest one:** nothing on the record says whether a wolf's maximum was ever doubled. It would need a mark of its own, and whoever is the wolf when the mark is brought
  in would have none. Not built.
- **Healing who is hurt already:** by hand only. The log has a line `state.werewolf_health` for each change, with the maximum before and after; a halving with no doubling before it names the character, and its
  "before" is what they should have. The record alone does not show it. At level 1 the next login repairs it.
- **What was learned as the wolf, or in the same dead line before the change,** is still the record's (556), and so are the night sight and the other gifts of the wolf for that one night.
- **The page closed within a second of a change:** the form goes out once a second and the maximum four times a second. If only one of them arrives, the next login has the same fault. That is finding 2532, mended.
- **A change between two restores** (the first cut off in its first seconds, the change, then the second) gave the body the other form's magicka and fatigue until the next change. Mended: they are left to
  the engine then, and so full; points spent before the drop are given back.

## Proof

Lua runner "finding 2531": both directions, magicka and fatigue, a restore that is cut off (night and day), a level gained in between, no change at all, a real login as the wolf, the blessing. `server/test/wolfform2531.test.ts`: level 1.
Not run, not played. Engine image (client Lua).
