# 154: A fall into the void in an interior was refused as a same-cell teleport

| | |
|---|---|
| Category | anti-cheat false positive, physics, interiors |
| Severity | medium: under `[limits] sameCellJump = "enforce"` (the code default) the player is handed back the spot in the void, where the engine resets them again; under observe an honest player is counted |
| Who | anyone who drops through an interior floor's collision (a seam, a relog placed under the floor) more than 1024 u from the cell's entrance |
| Status | fixed, unbaked (server; OT3-1625) |
| Ticket | OT3-1063, OT3-1625 |

## Where

`server/src/net/connection.ts` (the #361 same-cell jump check), `server/src/core/interior-entries.json`
(`server/tools/interior-entries.mjs`).

## What

Scene::playerMoved resets an interior player who is 90 u below the cell's lowest reference (OpenMW #1415). It
uses an ActionTeleport to World::findInteriorPosition. Retail has no ESM4 coc marker, so the target is the
destination of a load door that leads INTO the cell. The move is a lone teleport (PlayerCellChange.alone,
finding 025). No cast, door, conversation, script or server move stands behind it. When the reset was more than
1024 u from the player's last pose, the server refused it.

## Audit (the other honest teleports and checks)

- Recall, Mark, Divine and Almsivi Intervention by spell, scroll or enchanted item: every cast is a use press in
  the spell stance (quick keys only ready the stance), and that press sends CombatCast, so `lastCastAt` explains
  the move (5 s same cell, 10 s door link). Finding 004 covered the items.
- Levitation landings, water walking and Icarian Flight leave a stream of declarations (`moving`).
- Chargen boat: `inChargen` + the chargen area. Boats, striders, guild guides, the Mournhold and Solstheim boats:
  the conversation. Propylons and quest PositionCell: the engine names the script (OT3-349, finding 016).
- Dagoth Ur endgame: no player teleport in retail (EndGame plays the movie; the fall is a death and respawn).
- Jail: finding 153 (same cell) and finding 155 (another cell). The release is 0.5 s after the choice.
- World::fixPosition (the unstick) moves the player by less than 1024 u.
- The void reset: this finding.
- Stat checks (cures, chargen ceiling, factions, spells, progress): their own findings and backlog cover the
  engine causes (werewolf form, vampirism, corprus 134, bound items 133). No new gap was found.

## Fix

A same-cell jump is explained when all of these hold: the client reports it as lone, it lands within 256 u of an
entry of this interior (all 1310 retail interiors are listed), and it goes UP from the player's last point (the
void is below every entry). At most 6 a minute are explained, and each is counted as
`omwmp_refused_total{check="same_cell_jump_void"}`. An exterior, a cell the table does not list, a reset off an
entry, or one without the lone flag is judged as before. Current clients already send `alone` (ActionTeleport),
so no rebake is needed.

## Proof

`server/test/voidresetjump.test.ts` 3/0. The first test fails on the old connection.ts (the reset is refused).
The neighbouring tests pass 91/0 with 2 skipped, and tsc is clean.
