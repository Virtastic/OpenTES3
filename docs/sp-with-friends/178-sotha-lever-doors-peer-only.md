# 178: the Sotha Sil lever-doors opened only on the sim peer (every door stayed shut on every screen)

- **Where:** `server/tools/script-class-overrides.json`; Tribunal.esm scripts `SothaLever1`-`6`, `8`-`11` (the
  lever-doors of Sotha Sil's Clockwork City), `sothalightScript`, `sothasteam1Script`, `sothasteam2Script` (Dome of
  Serlyn). Engine: `mwscript/animationextensions.cpp` OpPlayAnim / OpLoopAnim have no MWMP hook.
- **What:** each lever is world class (scanner: world-only, on-activate), so its OnActivate runs on the sim peer
  (ScriptActivate). The script opens its door with `"act_sotha_pre_door1"->PlayGroup "idle2"` and records
  `set "act_sotha_pre_door1".state to 1`. A PlayGroup on the peer is never relayed (there is no animation note) and a
  peer member write never reaches a client's engine, so the door stayed shut on every client: the lever did nothing
  for anybody. `sothalightScript` and `sothasteam1/2Script` (world class) read `act_sotha_mach_door1/2.state`, which
  only the client-class `sotha_machine1/2` write since finding 119: on the peer the red light and the steam never
  changed with the doors.
- **Reproduce:** Tribunal main quest (TR_SothaSil), Sotha Sil, any lever beside a pre-door: pull it; the lever and the
  door do not move (single player: both animate and the door opens).
- **Who:** every player in Sotha Sil (main quest). **Severity:** high (the lever-doors are on the path).
- **Root cause:** a world-class script whose only effects are an animation and member locals has no channel to the
  clients. The precedents (OT3-943 water levers, finding 119's machine) make such a lever the puller's own: the
  character's client runs lever, door and interlock against its own copy.
- **Fix (OT3-1660):** client-class overrides (each with its retail textHash) for the ten levers (`sothalever1` reads
  `act_sotha_pre_door6.state`, so all move together) and the three Dome readers. No other script reads these door
  states (scan of every Tribunal/Bloodmoon SCPT for `act_sotha_*.state`).
- **Proof:** `server/test/sothalevers.test.ts` fails before (2/2), passes after; on retail it pins each text hash, that
  no lever is missed (there is no SothaLever7), that each lever animates and writes its door, and that the readers
  read the machine doors. tsc 0. Needs a peer rebuild (tables). No scenario.

## Audit: what a WORLD-class (peer) script changes that never reaches a client (pass 122)

| op on the peer | status |
|---|---|
| PlaySound / PlaySound3D / PlayLoopSound3D / StopSound | relayed (script notes, soundextensions.cpp) |
| Say / SayDone | relayed (`say` note with the text) |
| MessageBox / Choice | relayed (`messagebox` note to the causer, interpretercontext.cpp) |
| Enable / Disable / SetDelete / Lock / Unlock / PlaceItem / Position / SetPos / SetAngle | relayed |
| AddItem / RemoveItem / Drop on actors, stats, spells, AI, combat, resurrect, werewolf | the peer's actor state streams to clients |
| member writes (`"ref".var`) | never relayed: client readers of a world writer are the 119/178 class (audited in 117 for every member read) |
| PlayGroup / LoopGroup on an activator | **never relayed: the SothaLever doors (fixed here, 178)**. Other world-class users: `sothasteam1/2Script` (fixed here), `drowned` (Black Dart corpses' Death1, corpses already dead on clients; cosmetic), `sotha_machine2` (client since 119). Every other retail PlayGroup/LoopGroup is client or both class (AzuraEnd, EndGame, LorkhanHeart, cavein, rockslide, dulni, Sotha oil lever, ice wall, force field, OutsideBanner ambient) |
| PlayGroup on an NPC from a world script | none in retail (only `drowned`'s corpses) |
| SetScale / ModScale | retail users are client class (spriggans); none on the peer |
| sprigganeffect / stalsteamScript (Disable on a timer) | Disable is relayed; fine |
