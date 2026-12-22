# 460: "That summons was refused", said to a player who had summoned nothing

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`MP_ObjectSpawnRefused`), `server/src/l10n/en.json`.
- **What:** a script's PlaceAtPC (a sleep ambush, a dialogue result) is asked of the server with tempId 0, because
  this engine never made a body. When the server refused it (out of reach, too many, no sim peer), the refusal fell
  through to the notice for a refused *drop*. The player read "That summons was refused: too far away, or too many at
  once." or "That drop was refused." without having done either. The first text, and its "too many creatures" twin,
  were also what a real drop got when it was refused for reach or for the 120-a-minute cap.
- **Live:** one refused `db_assassin1b` in nine days. That the line was shown is read from the code; notices are not
  logged. Why that request came 13 minutes late is finding 435.
- **Reproduce:** have a script's actor spawn refused, for example by leaving the cell before the request goes out.
- **Who:** the player whose script asked. **Severity:** low.
- **Fix:** a refusal for tempId 0 goes to the log only. The two texts now speak of the drop they are about.
- **Not changed:** a script's spawn asked for while the sim peer is down is refused and not asked for again, although
  the code comment in `worldstate.ts` says the peer places it once it is back. Read only: there was no outage in the
  nine days of log.
- **Proof:** Lua runner, "finding 460": 5 checks failed before and pass after; l10n tests pass. Needs an engine rebake
  (client Lua and the page's text table). OT3-1888.
