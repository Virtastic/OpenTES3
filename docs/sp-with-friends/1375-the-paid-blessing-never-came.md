# 1375: a blessing paid for in talk never came

- **Where:** `openmw/apps/openmw/mwscript/miscextensions.cpp` (`noteCastOrder`), `openmw/apps/openmw/mwmp/puppets.cpp`
  (`dialogueOrdersCast`), `server/src/core/worldstate.ts` (`dialogueCastOf`), `server/src/core/content-table.ts`,
  `server/tools/dialogue-fights.mjs`, `server/tools/gen-content-table.mjs`.
- **Who:** everybody online, also a player alone. **Severity:** medium (gold gone for nothing). **Ticket:** OT3-2530.

## What the player saw

Mehra Helas in Mournhold takes five gold for Almalexia's Blessing (Fortify Luck 5 for four minutes) and nothing
happens. The same for the other three people in the three games who cast at you from a line of talk: Tralas Rendas's
blessing in Maar Gan, Lustidrike's sujamma cocktail and the two cures Divayth Fyr casts after his potion (Corprus
itself is taken away by another line of that result and was not touched by this).

## How to reproduce

Talk to Mehra Helas, topic "blessings of Almalexia", pay. Close the window and look at the active effects.

## Cause

`Cast "Almalexia's Blessing" Player` runs on the talker's own engine and gives the speaker a cast to do. There the
speaker is a copy whose AI is off (the sim peer moves the real one), so the cast stayed on its list for ever. Only casts
of client-class scripts went to the sim peer as orders (OT3-291); a dialogue result was left out.

## Fix

The cast is an order to the sim peer: the real speaker casts it, everybody near sees it, and the effect comes to the
player by the way of any other spell cast at them. The server lets only the lines of the game data through
(`dialogueCasts` in `content-table.json`: five lines in retail), from a player in a conversation, and the sim peer checks
that the actor is the one the line names. It does not depend on `[sharing] scriptClasses`.

**Kept:** the same blessing bought twice within ten seconds is cast once (the orders' own rule for repeats). A table made
before this change has no `dialogueCasts`, and the order is then refused as before.

## Proof

- `server/test/dialoguefights.test.ts` "finding 1375": the order test and the scan test failed before, pass after; the
  refusals (no conversation, another speaker's spell, another target) passed on both sides.
- Lua runner "finding 1375": the sim peer casts it at the talker's body, and refuses another actor.
- The table made from the three retail files holds exactly the five lines above.
- Not played in a game (`s2157` is written and unrun). Needs an engine rebake, and a server and tables rebuild (peer image).
