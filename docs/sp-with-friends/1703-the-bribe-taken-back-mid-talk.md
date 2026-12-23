# 1703: a bribe or a taunt was taken back by a word that came in the middle of the talk

- **Where:** `openmw/files/data/scripts/mp/actors.lua` `MP_ActorDisposition`, `quests.lua` `releaseLock` (what a talk changed is told
  at its end, by comparing).
- **What:** admiring, a bribe, a threat and a taunt change the NPC on the player's own page first. The server hears of it when the talk
  ends. Two older words could arrive before that and were written over it:
  1. the character's own standing with the NPC, which the server tells again when the simulator names the NPC in another cell than at
     the last talk (they walked over a cell line; `quests.ts` `tellHolderOfNpc`);
  2. the simulator's Fight, Flee and Alarm, which ride on every word about the NPC's mind, also when only something else in it changed.
- **Result:** the gold of the bribe was gone and the standing was the old one; a taunted NPC was as calm as before. At the end of the
  talk nothing had changed, so nothing was sent either: lost for good, not for a moment.
- **Reproduce:** talk to an NPC who has walked into another cell since the last talk, bribe them while another player comes near.
- **Who:** anyone talking to an NPC that walks about. Rare: the word has to fall into the open talk. **Severity:** low. Live build:
  has both.
- **Fix (OT3-2916):** what the open talk has changed so far goes on top of the standing told, once, however often it is told. A
  standing that arrives within three seconds after the talk's end is from before the server heard of it and is left out. Fight, Flee
  and Alarm are not written over a change of the talk's; a change of the holder's own is taken, and is not told back as the player's.
- **Proof:** Lua runner, the two "finding 1703" blocks (five checks fail before). Not played.
- **Needs:** engine rebake (client Lua). Related: 883 (the shared base in a talk), 1700.
