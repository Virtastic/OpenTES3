# 2293: somebody you had given clothes stood in the old ones when you came back

- **By reading only.** No run shows it yet.
- **Where:** `MP_ActorEquip` and `catchUpCell` in `openmw/files/data/scripts/mp/actors.lua`, `invDelta` in `server/src/phase/layers.ts`.
- **What:** some quests give a person something to wear, and the engine puts it on them when it is better than what they have: Han-Ammu's robe, Hentus's pants, Goval Ralen's suit, Severia Gratius's fur
  helm, the arms of the three warlords for their heirs, the bear armour of the five men of Raven Rock.
- **What happens:** on the giver's page they are dressed at once. The gift is the giver's own (every character has their own story), so the body on the simulator, which everybody shares, never gets it. The simulator
  names the outfit of everybody in a room again whenever a player comes in, and the giver's page follows it: the old clothes are back. A friend credited with the stage never sees the new ones.
- **Not affected:** somebody who walks or fights as the player's own copy (Falura Llervu on her way to the Zainab): the copy carries its own pack and is dressed from it (740, 905).
- **Who:** whoever does one of these quests. **Severity:** low (a look; nothing is lost, the thing is in their pack).
- **Open, for January (OT3-3398):** first a run in a browser. Then the server could name a character's own gifts together with the outfit, and the page would keep them on.
