# 2293: somebody you had given clothes stood in the old ones when you came back

- **By reading only.** No run shows it yet.
- **Where:** `MP_ActorEquip` and `catchUpCell` in `openmw/files/data/scripts/mp/actors.lua`, `invDelta` in `server/src/phase/layers.ts`.
- **What:** some quests give a person something to wear, and the engine puts it on them when it is better than what they have: Han-Ammu's robe, Hentus's pants, Goval Ralen's suit, Severia Gratius's fur
  helm, the arms of the three warlords for their heirs, the bear armour of the five men of Raven Rock.
- **What happens:** on the giver's page they are dressed at once. The gift is the giver's own (every character has their own story), so the body on the simulator, which everybody shares, never gets it. The simulator
  names the outfit of everybody in a room again whenever a player comes in, and the giver's page follows it: the old clothes are back. A friend credited with the stage never sees the new ones.
- **Not affected:** somebody who walks or fights as the player's own copy (Falura Llervu on her way to the Zainab): the copy carries its own pack and is dressed from it (740, 905).
- **Who:** whoever does one of these quests. **Severity:** low (a look; nothing is lost, the thing is in their pack).
- **Why it was put aside, and why that no longer holds:** open was whether the engine puts a gift on by itself after a login, when the page lays it into the pack. The code says so without a game: `moveInto`
  (`mwlua/objectbindings.cpp`) adds with `allowAutoEquip = false`, so never. And no rule of our own is needed to choose: `mp.dressActor` (finding 905) asks the engine for its own choice, the one a script's `AddItem` makes.
- **Mended in January (OT3-3398), client Lua only:**
  - The page remembers what armour or clothes quests of this character gave somebody (`objects.gifts`: from the script's own `AddItem` here, and from the server's word after a login).
  - When the simulator names an outfit, a gift that the engine here has put on keeps its place; everything else follows the simulator (`actors.keepGifts`). Not in the left hand (torch, shield), and not for a werewolf.
  - When the page lays a gift into the pack itself, it asks the engine to dress them, and a few frames later gives everything but the gifts back to the simulator's outfit (`actors.dressInGifts`, `actors.giftsTick`).
  - A gift that is worse than what they wear stays in the pack, as in the original. What the quest takes back is no gift any more.
- **The second half (OT3-3398, server and client):** somebody whose pack the server keeps as a list, because somebody opened it once (a theft, a trade; Bivale Teneran
  trades, so she nearly always has one). After a login, or for a friend, the list has the gift in it but did not say so, and they stood in the old clothes.
  - The cell state names what of a list a quest gave (`gifts`, `layDelta` in `server/src/phase/facts.ts`). The page notes it and asks the engine to dress them once the list lies in their pack (`objects.giftsInList`).
  - **Nothing but the look was wrong, by reading:** the gift is in the list and in their pack, and is counted. In the three game files nothing asks what an NPC wears, only what the player wears.
    What is counted on others (slave bracers, Fargoth's ring) is counted in the pack. A restart of the simulator changes nothing on a page that stays open.
  - An old page ignores the word, and a new page with an old server does what it did.
  - **Left:** a friend who is credited while standing in the room is told nothing at that moment; they see the new clothes when the room is next sent to them (they come in again, or log in).
- **Test:** Lua runner, checks "finding 2293": green on 27 December.
- **What a game would show** (not needed to go on, a look only): finish Han-Ammu's quest, a second player walks in, then log out and in. Expected: the robe all three times.
- **Test of the second half:** `questinventory.test.ts` and the Lua runner, "finding 2293: with a list on the server too". Green on 27 December, red on the code before.
- **Needs:** engine image (client Lua); the second half also the server image.
