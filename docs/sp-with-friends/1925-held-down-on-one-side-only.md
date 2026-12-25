# 1925: Held down on the simulator and free on the screen, and the other way round

- **Where:** `openmw/files/data/scripts/mp/avatars.lua` (`avatarStatsTick`), `player.lua` (`MP_SelfStats`).
- **What:** while the simulator says that your body is paralysed or on the floor, your page holds your feet, for half a second after each report that says so. Two faults. A report with nothing new in it goes out only every 3 s, so with bars
  that do not move (full fatigue) you could walk after half a second while your body still lay there. And the report that says you are up again did not let you go: you were held for the rest of the half second.
- **Who:** the first is rare, because fatigue nearly always moves. The second is everybody, at the end of every knockdown and paralysis. **Severity:** low.
- **Fix:** a held body is reported every quarter of a second, and a report that no longer says it lets go at once.
- **How long the two still disagree (read, not measured):**
  - knockdown and paralysis: up to a quarter of a second and the way of the message, at either end. In a silence of the line of more than half a second you can walk; your body on the simulator is set where you go.
  - silence, burden and other effects: up to a second and the way. Your page judges your own cast, so a spell begun in that second still goes off.
  - a block: the simulator makes it, the sound and the raised shield follow one way later. Nothing is lost by that.
- **Proof:** Lua runner, the checks "finding 1925" (two of the three fail with the old code; the third is a control). Not seen in a running game.
- **Needs:** engine (client Lua) and peer image (its Lua). **Ticket:** OT3-3108.
