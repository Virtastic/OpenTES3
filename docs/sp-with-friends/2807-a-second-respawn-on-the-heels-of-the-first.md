# 2807: a second respawn on the heels of the first

- **Where:** `DeathWait.onDeathReport` (`server/src/core/deathwait.ts`), `respawnNow` (`server/src/plugins/builtin/respawn.ts`).
- **What:** the page repeats its death report every 5 seconds while the body lies there (`identity.lua`), the wait is 60 seconds: the twelfth report is often on its way
  when the respawn goes out. The server took it for a body that had not stood up, and sent another respawn (s170 on update 1, 25 December: 0.294 s after the first).
- **What the second one did, by reading:**
  - **Half bars became full.** From level 5 on a second death within five minutes brings one back at half. The second respawn did not count as a death, so it was not halved:
    the one price of dying was gone, by chance.
  - **The place was worked out anew.** Mostly the same. Not always: the simulator may have moved the body already while the page's cell is still the old one. For
    "where they fell" and the nearest shrine that is another place, and with `respawnInside` (2804) the same door from its other side: two places, two loads.
  - **To the same place it does not load twice.** The page works it off in the frames after the load: put on the same spot once more, bars filled.
  - **It heals.** Whoever was struck between the two is whole again, on the page and in the simulator, and enemies stand down for another 5 seconds. On a slow line that is
    longer than the load.
  - **2806 twice:** harmless, there is nothing left to take off.
- **Who:** everybody who dies, by chance: the longer the line, the more often. **Severity:** low. Live has it.
- **Mend (OT3-3768):** a report within 3 seconds of a respawn is not answered: it was sent before the respawn could arrive. The next one comes 5 seconds later and
  means that the body still lies there. It gets the very same respawn again, not one worked out anew. A numbered new death is a new death, as before.
- **Proof:** `server/test/racedreport2807.test.ts`, `deathwait.test.ts`. Not run, not played. **Needs:** the server only. No switch.
