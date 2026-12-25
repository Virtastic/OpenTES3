# 1060. Right after a quest stage, an NPC another player had killed could refuse to talk or be hit

- **Where:** `server/src/core/worldstate.ts` (`refPresentFor`), `server/src/phase/stream.ts`.
- **Who is affected:** two or more players. One has an NPC dead, hidden or turned on in their own world; the
  other has just taken a quest stage that changes something in the same place.
- **Severity:** low to medium. It lasts until the server has sent the place to the simulator again, which is
  milliseconds on a quiet server and longer on a busy one. Talk, activate and hits in that time are refused.
  The live log of nine days (to 2026-12-22) has no such refusal.
- **Ticket:** OT3-2349.

## How it was found

The quest matrix without an engine (`server/bots/questmodel.ts`) plays all plans side by side. In two of four
runs CO_9 stopped at stage 50: the server refused the talk with Carnius Magius with `absent_in_phase`, 16 ms
after the character's own stage 10 had turned a guard on in the same shrine. Alone, the plan always passed.
Other characters had killed Carnius in their own worlds by then.

## Cause

An NPC who is not the same in every world carries a tag: the list of worlds that have it. The server judged
"is this NPC in your world?" by the tags it had last sent to the simulator. A stage gives the character a new
world key at once, but the tags with that key are made only when the place is sent again. Until then the key was
in no list, and every tagged NPC read as absent.

## Fix

The server remembers which worlds the last tags were made of. For a world that was not among them it asks the
character's own facts about the NPC, and if they say nothing, the common world.

## Proof

`phasestream.test.ts`, "finding 1060": fails without the fix (the NPC reads as absent, the talk is refused), passes
with it; what another character turned on stays hidden, and the answers are the same once the simulator has the
new tags. Server only. Not seen with a real browser.
