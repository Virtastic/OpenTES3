# 162: Baro Egnatius's ship at Raven Rock stood for everyone from day one

- **Where:** Bloodmoon, Raven Rock (cells -25,18 / -25,19 / -22,16). Script `ColonyBaroShip` on
  `ex_co_ship_baro`, `ex_co_ship_trapdoorb` (two placements) and `act_ex_de_ship_door_baro`.
- **What:** vanilla shows Baro's ship exactly while Baro Egnatius stands (he arrives at
  ColonyService 5 and leaves at CO_5 70). The script only mirrors `"Baro Egnatius"->GetDisabled`,
  so the scanner classed it `world` (no player read, no story global). Baro himself is a phase ref
  (ColonyBaro, client class), so the peer's Baro never moves from the content default (enabled):
  the peer kept the ship, its trapdoor and its door enabled for every character, from a new
  colony with no services to long after Baro had sailed off (or died, CO_5 200).
- **Reproduce:** a fresh Bloodmoon character at Raven Rock before ColonyService 5: the ship is
  moored at the pier. Two friends at different stages see the same ship.
- **Who:** every Bloodmoon player; cosmetic plus a door into Baro's ship before he exists.
- **Severity:** low.
- **Root cause:** a world-class self-toggle whose only input is another ref's enable state, where
  that ref is the character's (toggled by a client-class script). Retail search of every
  non-client script reading `X->GetDisabled` of a phase ref: ColonyBaroShip is the only one
  (BoethiaBuildScript is unreferenced).
- **Fix (OT3-1636):** `server/tools/scan-quests.mjs` `mirrorGatedSelfToggle` (narrow grammar:
  if/elseif on `[x->]GetDisabled == 0|1`, bare Enable/Disable) marks such a script `mirror-gate`
  when every mirrored ref is toggled by a client-class script: client class, and its objects
  become phase refs (the FACTION_READS reach). Retail table diff: only `colonybaroship`
  world -> client, and its 4 placed refs become phase refs (ops disable/enable). Peer image
  rebuild (tables).
- **Proof:** `server/test/questscan.test.ts` "finding 162" (fails on the old scanner; a twin
  mirroring a world-toggled ref stays world). questscan 42/0, tsc clean. Not played.
