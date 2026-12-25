# 2261: whoever died of Keening or Sunder got up with it in the hand, and died again

- **Where:** `openmw/files/data/scripts/mp/player.lua` (`MP_DoResurrect`), rule in `deathwait.lua` (`deadlyInHand`). Page Lua: engine bake. **Ticket:** OT3-3315.
- **Original:** `ouch_keening` and `ouch_sunder` take 50 to 125 health a second from the player who holds the weapon without Wraithguard. The game ends there; the save before it has the weapon in the pack.
- **What the player saw:** the wait of 60 s, up again with everything worn as before, the weapon in the hand too: dead a second or two later, the next minute's wait, up with half the bars (the weakened return), dead again.
  Only opening the inventory at once and putting it away ended it.
- **Who:** anybody who takes Keening or Sunder in hand before Wraithguard, or takes the gauntlet off (Vemyn, Odrosal, a trade with a friend). Nothing is lost for good. **Severity:** medium.
- **Fix:** at the respawn, with one of the two in the right hand and neither Wraithguard nor Yagrum's on, the weapon goes back into the pack. Both hands are asked: Wraithguard is a right gauntlet (ARMO type 7), Yagrum's a left one (type 6). Nothing else that is worn is touched, and it can be taken in hand again.
- **Proof:** Lua runner, six lines under "finding 2261" (they run the function out of `player.lua`; the old file has none). Not run in a browser. That the player died again is by reading: the script, and that the respawn takes nothing off.
- **Live build 8093645c:** has the fault.
