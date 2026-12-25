# 2102: whoever has gear out of a random list held another weapon on every screen

- **Where:** `actors.lua` (`MP_ActorEquip`, new `giveWorn`), `objects.lua` (`packWatched`).
- **What:** many guards, bandits, skeletons and dremora get their weapon or armour from a random list. Every engine rolls it for itself. The simulator names what its body wears, but the copy does not own that piece. It waited 30 s with its whole outfit, then
  put on what it could and kept its own weapon. So a guard held an axe on your screen, a mace on your friend's, and a sword where the fight is decided. The swing, its pace (finding 1973) and the armour's sound followed the wrong piece, and a change from
  bow to sword in the fight did not show.
- **Who:** everybody. **Severity:** high.
- **Counted on the retail files** (a model of the lists in Python): placed bodies with worn gear out of a list, and how many wear something else than the simulator's:

  | level of the list | people | creatures |
  |---|---|---|
  | 1 | 371 of 649 (57 %) | 124 of 135 (92 %) |
  | 5 | 596 of 669 (89 %) | 137 of 169 (81 %) |
  | 10 | 625 of 675 (93 %) | 148 of 169 (88 %) |
  | 20 | 631 of 675 (93 %) | 150 of 169 (89 %) |

  Creatures out of levelled lists are not in these numbers: they come on top.
- **Fix:** the copy is given the piece it lacks. At its first outfit it gives up its own piece of that slot for it. Nothing is changed in the pack of a dead body, in one that somebody is reading (a theft, a trade), for a conjured piece, or for a werewolf. A private copy on the simulator needs nothing: `copyInventory` brings its pack to its original's, less what a quest took from that person. (The first version, `a9a70cde4`, gave it the original's worn pieces again when it was dressed, and so gave back a worn piece that a quest had taken: found in the review, taken out before any build.)
- **Looks and loot:** what lies on the body is the simulator's pack, as before; the page's pack is brought to the server's list when the body is opened. That list counts what is there, so a given piece lies there once. Nothing rolls again for the
  picture: a relog or a friend who arrives late hears the same outfit again and ends with the same weapon, and the simulator's body keeps its pack when it comes back to life. After a restart of the simulator its bodies may roll anew, as before, and every page follows.
- **Traffic:** none. The outfit was sent before, and a page says nothing about what it is given. The work on the page, counted at level 10: on average 27 pieces in the fullest tomb and 17 in the fullest nine outdoor cells; the middle outdoor cell with any has 1.6.
- **Risk to look at:** the first page that opens the pack of a living person tells the server what is in it. That list was the page's own roll before, and is nearer to the simulator's now. Two cases are not exact. If the piece given up was a fixed one, a thief on
  that page no longer finds it. If a second weapon comes later in the fight, the page's own roll of it stays in the pack beside it, as before.
- **Live (8093645c):** the same code, so the same fault.
- **Proof:** Lua runner, checks "finding 2102" with a stand-in for the engine's pack. Not seen in a running game: whether the engine puts the new piece on in the next picture is only read.
- **Needs:** engine (client Lua) only. **Ticket:** OT3-3203.
