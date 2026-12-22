# 1411: Uryn Maren's door in Raven Rock was locked again at every login

**Where:** Raven Rock, `ex_colony_door03_1_uryn` (`Colony_Door_Uryn`), from CO_6 10 on.

**What the player sees:** they have opened the door (lock 100). After the next login it is locked with 100 again.

**Root cause:** the script locks its door once and remembers that in `doonce`. With script classes off, as live, a page files only
the scripts the server names (finding 1391). That list had those that hide or hand out something for good, not those that lock.

**Who:** everybody in that quest line, script classes off. With them on, the memory is there (finding 1390).

**Severity:** low.

**Fix:** the scanner also says when what a script would repeat is a lock (`analysis.locksAgain`), and the server names it.

**Proof:** `server/test/fromzero1390.test.ts`: the rule, the list the page is sent, and the retail masters, where this is the only one.
`GavisScript` locks a door too, but only while MS_Summoner is at 20, during his fight, and his death opens it. The door
in the game was not seen.

**Needs:** server and phase tables. No engine rebake.

**Plane:** OT3-2644
