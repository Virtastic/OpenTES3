# 2463: on a first visit he was never told to be calm

- **Where:** `openmw/apps/openmw/mwscript/aiextensions.cpp` (`noteAiSettingOrder`), `mwmp/puppets.cpp` (`deferOrder`), `mwmp/deferredorders.hpp`.
- **What the player notices:** on their first visit to the caverns of Castle Karstaag, Krish, who is to talk to them, attacks them or a friend beside them.
  Whoever strikes back and kills him has failed that part of BM_FrostGiant1.
- **Who:** everybody, alone or with friends, with script classes on (from the Christmas release). **Severity:** high, not every time: his blows depend on whom he picks.
- **How to reproduce:** BM_FrostGiant1 at 75, first visit, walk up to him. In the server's log there is no `aisetting` order of krishScript from that visit
  (s1885 at 07:09 and 08:04, the party trial at 07:37, all on 65b8c54f; in the last he struck the friend eight times).
- **Root cause:** a script's SetFight is an order for the simulator only once the simulator's stream has marked the actor on the page. On a first visit that comes a few
  seconds after the script's first frame. krishScript says SetFight 30 once, then notes it as done. Spells, skills and dropped items have been kept for the mark since
  finding 147, AI settings were not.
- **Fix (OT3-3447):** an absolute SetFight of such a script on an actor not marked yet is kept and sent at the mark, the last value only, so a script that says it every
  frame sends one order. SetHello, SetFlee, SetAlarm and ModFight stay as they were. So do the three clan vampire scripts: their Fight 90 to whoever is not of the
  clan would send eight of Ashmelech's ten vampires at the visitor together (from the review); the simulator judges the clan itself.
- **Left open:** until the mark, some seconds, he still has his record's Fight. StartCombat has the same hole, by reading; no run has shown harm from it.
- **Related:** 2462 (orders that come before the sender's cell is known), 1444 (whose calm it is).
- **Seen without the fix** (s1885, 24 December, 09:45 UTC, 65b8c54f with the server parts of 1444 and 2462 laid over it): B walked in from the door on foot at 09:44:38; no order
  of krishScript reached the server on that visit; Krish went for B at 09:45:29 and landed six blows by 09:45:44. In the same run his calm did reach the server on the second visit
  (`world.hostile_calmed`, Fight 30, 09:51:40), and he struck nobody after it, before and after a relog. So the kept order has some 50 s to arrive in, and needs a few.
- **Proof:** deferredorders.test.ts (host compiler and wiring). Played with the fix: s1885 on e3469d9b, 24 December, 15:06 UTC, PASS:
  the script's order came from B's page at the first visit and was on record at 14:57:06.170 (Fight 30); he struck nobody (`z0peace-on-server.log` 684 to 687).
