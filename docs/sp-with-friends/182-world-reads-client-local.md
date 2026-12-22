# 182: a world-class script read a client-class power box's local (the placed coherer stayed hidden)

- **Where:** `server/tools/script-class-overrides.json`; retail scripts `weatherpowerscript` (on
  `misc_dwrv_weather2`) and `powerboxscript` (on `act_dwe_powerbox00`), Tribunal, TR_ShowPower 90.
- **What:** finding 181's audit lead, the inverse of 179: every world-class script that reads a local of an
  object carrying a client-class script. Retail has four: the fab_cent trio (`fab_cent_attack`,
  `cent_fab_attack`, `fab_cent_fight_die`; verdict 181, leave) and `weatherpowerscript`. It disables the
  coherer until `act_dwe_powerbox00.PowerOn` is 1; `powerboxScript` (client class: reads the player) sets
  PowerOn and Enables the coherer on the character's client. On the peer PowerOn stays 0, so the peer kept
  the coherer disabled: the coherer the player places never shows in the box.
- **Reproduce:** TR_ShowPower: put the Dwemer Coherer in the power box and say Yes; the box stays empty.
  Single player: the coherer appears in the box.
- **Who:** anyone on TR_ShowPower. **Severity:** low (visual; the journal and the quest advance).
- **Root cause:** a world reader of a client-written local sees only the peer's copy (179's inverse).
- **Fix (OT3-1664):** `weatherpowerscript` is client class (override, retail text hash): each character's
  client runs it against its own box, per character like the journal.
- **Proof:** `server/test/peermemberwrites.test.ts` (finding 182 case) scans retail for world scripts
  reading client-class objects' locals (fab_cent trio allowed). Fails before (weatherpowerscript listed),
  passes after (17/0 with scriptclasses/scriptclasstable); tsc 0. Needs a peer rebuild (tables). No scenario.
