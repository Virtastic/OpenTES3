# 633: Ingmar's first blow on the draugr counted as yours, so his quest could not be won

- **Where:** `openmw/files/data/scripts/mp/` `companion.lua` (the blow, on the simulator), `actors.lua` `noteHitPos` / `takeHitPos`,
  `variants.lua` (a private copy's bars), `puppet.lua` `MP_Stats` (the watcher); `server/src/core/worldstate.ts` `boundHitPos`.
- **What:** in *Ingmar in a Bind* the player distracts the Valbrandr draugr while Ingmar kills it. Its script (`ValbrandrDraugr`)
  runs on the player's own engine, because it reads the journal. Each time the draugr loses health it asks
  `HitOnMe Solvistapp`, Ingmar's sword. If the answer is no, the player interfered: `Journal BM_Ingmar 40`, and the script stops.
  The fight itself runs on the simulator, and the watcher's draugr was only ever told of a player's own landed blows (OT3-1167).
  So the answer was always no: Ingmar's first hit wrote 40, his reply was the disappointed 45, and stages 50, 60 and 100
  (the belt) could not be reached.
- **Who:** everyone, alone too, while the script-class table is on (it is on live).
- **Severity:** high: the quest always ends the wrong way.
- **Fix (OT3-2025):** the simulator's hit handler names the object an NPC struck with (the arrow, else the weapon). It travels with the
  health report that shows the loss, next to the wound position that already did (OT3-1220), and the watcher's engine notes it
  as the last landed hit just before the health falls. A player's blow names nothing there; the one who swung is still told by
  the simulator's verdict. If a player and an NPC both struck within one report, no weapon is named, so interference still counts.
  A private copy's health report now carries the same note.
- **Who else asks:** only the Heart of Lorkhan uses `HitOnMe` besides this draugr, and only players strike it.
- **Proof:** Lua runner, "finding 633" (11 checks: the simulator's note, the report, a private copy, the order on the watcher);
  `server/test/actorhitpos.test.ts` (the name is bounded and relayed). They fail on the old code. Engine rebake and peer rebuild.
  Not played in a browser.
- **Left:** a player who reloads the page in the middle of that fight may still get 40. Their draugr loads at full health and then
  falls to the simulator's value with no blow named. Read, not reproduced.
