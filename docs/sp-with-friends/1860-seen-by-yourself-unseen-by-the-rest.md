# 1860: Invisibility that a door or a taken cup had ended stayed on for everybody else

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`snapActive`), `global.lua` (`MP_AvatarActiveSpells`), `server/src/core/playerstate.ts` (`handleActiveSpells`).
- **Who:** anybody under a spell that hides them and does something else as well: the scrolls of Windform and Windwalker, Sanil's
  Murdrum, Aura of Khajiit, Dram's Will, the Shadow Shield, and every spell or potion of one's own making. Alone and with friends. **Severity:** medium.
- **Ticket:** OT3-3024.

## What the player sees

You drink or cast it, open a door, and your own screen shows you again. The people and monsters around you still do not see you, and to your friends
you stay a shadow, until the whole spell is over. In the original you are seen from the moment you touch the door.

## Cause

Opening, taking, talking, brewing and repairing end Invisibility and nothing else (`World::breakInvisibility` purges the effect). A spell with
only that effect is gone, and the page says so. One with a second effect runs on, and the page compared its running spells by their
number alone: same number, nothing to say. The body that the simulator fights with, and the copies on the friends' screens, kept both effects.

## Fix

The page remembers which running spells hide it. When one no longer does, and no other one does either, it says what is left of that spell (`shown`, in the
message that tells spells begun and ended). The server keeps only the rest on its record, so that somebody who comes later is told no more than that, and
passes it on. The simulator and the friends' pages take Invisibility off the body, as the engine does it, and let the rest run.

An effect that ran out by itself needs no word: every copy has its own clock. An older page beside a newer server, or the reverse, does as before.

## Proof

- **Lua runner:** eight checks "finding 1860", four of them failing before (the page tells it, once, and not while another spell still hides it; the body is seen
  again and its spell runs on, also after a door).
- **Server suite:** `avatarstats.test.ts`, "finding 1860" (a friend, the simulator and a late joiner), failing before.
- **By reading only:** that the engine's purge takes one effect off and leaves the others (`activespells.cpp`, `magicbindings.cpp`).
- Not played. It needs the engine built again (client Lua), the peer with it (the same Lua), and the server.
