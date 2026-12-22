# 174: a script's later progress after an activation was lost: the cave-in exploded again after a relog (OT3-1648)

- **Where:** `openmw/files/data/scripts/mp/quests.lua`, `onActivate` / `tickMemberVars`: the
  activation watch (`MEMBER_WATCH_SECONDS` = 6) is the only one for a client script's locals when
  `[sharing] scriptClasses` is off (the default; then only `ownLocalScripts`, `pub_*`, has own-cell
  watches). This was finding 171's open item.
- **What:** `cavein_script` (Bamz-Amschend) counts down 5 s after "Place satchel charge? Yes":
  state 2, a `timer` float, then 3, then the rest state 4. With 172's hold the watch ends about 0.5 s
  after the box closes, so state 2 and a partial timer were filed and 4 never was. Each cell entry
  replayed state 2: the countdown ran again, the "5..1" boxes came back, and the cave-in "exploded"
  a second time (`player->sethealth 0` within 300 units).
- **Reproduce (before):** place the charge, step back, wait for the collapse, relog: the countdown
  starts again.
- **Severity:** medium (a player killed for nothing on re-entry; the cave-in's state was never
  final).
- **Fix:** an activation watch whose script is still changing locals re-arms for 6 s on every
  change, up to `MEMBER_WATCH_MAX` = 60 s after the activation. While its box waits, the cap moves
  forward too. A script at rest still runs out after 6 s, so there is no unbounded traffic.
- **Proof:** Lua runner "finding 174" ("the rest state 4 is filed" fails before), RUNNER COMPLETE.
  Engine rebake (client Lua).
- **Which mode live runs (pass 113):** the server default is `scriptClasses = false`
  (`server/src/config.ts`, `optBool(..., 'scriptClasses', false)`), but the shipped template
  `deploy/config.playtest.example.toml` sets `scriptClasses = true`, and DECISIONS-V2 2026-12-01 makes
  ON the production setting (`configcheck` reports OFF as a WARN). The live value has to be read from
  the live `config.toml` (the coordinator confirms; not read here). The two modes:
  - **ON (the decided production mode):** `cavein_script` is client class (script-classes.json:
    `run: client`, reads-player), so `armOwnCellWatches` gives the cave-in a 1 s poll for as long as
    the player is in the cell. State 3/4 was filed there before this fix too; 174's re-arm only matters
    after the player leaves the cell mid-countdown (the script stops with the cell either way).
  - **OFF (server default):** the activation watch is the only one, and 174 is what files state 4.
- **Not covered:** a script that moves on after more than 60 s with nothing in between (no retail
  case found among the asking scripts).
