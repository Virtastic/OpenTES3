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
- **Proof:** deferredorders.test.ts (host compiler and wiring). Not played: needs an engine rebake; s1885's verdict for the first visit on the final build.
