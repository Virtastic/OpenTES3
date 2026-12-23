# What differs from the original by mistake: pass 336

OT3-1065, notes only, 2026-12-23. Continues [`differs-from-the-original.md`](differs-from-the-original.md); a page of its own because pass 335's changes to that page were not merged when this was written.
All *read* in the code, *counted* where it says so. **Nothing here has been seen in the game.**

## Two more drafts

| what a player sees | who, where | mend | how to see it |
|---|---|---|---|
| **A friend who already lies dead falls and cries once more** before whoever arrives; so does the body from a friend's private fight. A friend below 35 health who comes into view flinches with a thud | everybody online | OT3-2718, `ot3-2718-friends-lie-there.diff` (client Lua). Getting up again is safe: the engine goes through the same steps as after a fall | a friend dies, you reload the page beside them |
| **Who throws a star or a knife still holds it while it flies.** In the original the hand is empty for about 0.4 s | everybody who watches a friend or an enemy throw | OT3-2733, `ot3-thrown-weapon-leaves-the-hand.diff` (engine C++). Together with OT3-2705, which fetches the next one; alone, the hand is empty for only a frame | a friend throws stars |

**Left over.** An NPC wounded before you came can still flinch once: its first report cannot be told from a real first blow.

## The memories of scripts, sent on arrival

**They start nothing again.** Scripts of the world run on the server's side, and values that belong to a character come back as values.

But a page runs a cell's scripts for about one round trip before the values are there, with everything at zero. *Counted:* 118 placed scripts can show, say or ask something from zero; nearly all of them also need the player close by, a companion or a quest stage.
The one without such a condition: Solstheim's six standing stones ring again, once in a session, after their ritual is done. OT3-2726, low, after the release: hold a cell's scripts until its record has come, for a second at most. The server's side does that already (`awaitedrecord.hpp`).

## In order

- **Banners:** `outsidebanner` (134 placed, *counted*) throws its dice anew every frame on each page. Nothing has to be sent.
- **Banners and fires at a cell border:** they stand still or are missing beyond the loaded cells and start when the cell comes in. Known: [`paging-lamps-banners-beyond-active-grid.md`](paging-lamps-banners-beyond-active-grid.md).
- **A container a friend is emptying:** every take is sent and applied to the open one (`MP_ContainerUpdate`). No retail archive has an opening movement for containers (*counted*: the name `containeropen` is in none), so there is no picture to miss.
- **Animals and people that flee:** the server's side decides and moves them; their cry is sent like every other line (`ActorSay`).
