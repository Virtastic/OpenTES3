# 1992: what you asked of an NPC moved for you alone was done to the one at home, beside a stranger

- **Where:** `server/src/core/scriptorders.ts` `handle`, `worldstate.ts` (a page's claims about an actor), `quests.ts` (the hold during a talk).
- **What:** a quest moves an NPC to another cell for player A only. The simulator runs a copy of them there for A. Until that copy runs, four things
  went to the simulator without saying whose NPC was meant: a script's change of their stats, a script's order to walk, the page's own claim that they
  walk, and the hold while A talks to them. The simulator finds a body by its number wherever it is loaded. So it was done to the
  one at home, who stands beside stranger B.
- **What B would see:** the NPC stops, walks off or loses health, for no reason. (Read from the simulator's scripts, not seen in a running game.)
- **How long:** normally some milliseconds after A's stage, which is just when such scripts speak; or as long as there is no room for another copy.
- **Not affected:** a script's StartCombat and SetFight were refused already when there was no room. Blows and spells: finding [1990](1990-moved-for-me-while-a-stranger-stands-beside-them.md).
- **Severity:** high: it is a leak from one character's story into another's.
- **Live:** the walk claim and the hold are in 8093645c (read, not run there). The two orders need `[sharing] scriptClasses`, which is off there and ships on at Christmas.
- **Fix:** the server names A's copy even before it runs. The simulator already keeps what is asked of a copy it does not know yet for up to
  ten seconds, in order (findings 630 and 1474), and never gives it to the shared one. If A has no world of their own there, nothing is sent.
  A talk with the copy also no longer counts as busy because the one at home is in a fight.
- **From the review:** where no copy comes at all (the cell is full, or this player's world has no place on the simulator), a walk was then lost
  for good, and a script that waits for "he is there" waited for ever. A walk now waits in the line of finding [1400](1400-the-ninth-watcher.md) and
  begins when the copy runs; after five minutes the script is told that he has arrived. "Come along" goes the way of every escort (finding 515):
  a copy that follows, or a refusal and the copy later. The one at home still gets nothing. Left as it is: an order to walk out into the next
  exterior cell is dropped while the player's world has no place.
- **Proof:** `server/test/movedorders1992.test.ts` on a real server: all four reached the shared NPC before; now none does, the name is the one the
  copy then has, and a stranger's own order still reaches the one at home. That the simulator keeps them is read in `scriptorders.lua`, not run here. Not played. Server rebuild only.
