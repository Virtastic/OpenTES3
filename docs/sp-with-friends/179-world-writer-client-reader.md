# 179: world-class scripts wrote locals that only client-class scripts read (the write stayed on the peer)

- **Where:** `server/tools/script-class-overrides.json`; retail scripts `frelenecelldoor` (Morrowind),
  `hircinechestscript` (Bloodmoon), `bill_gts_cursed_chest` (Morrowind), `bardoor1script` (Tribunal).
- **What:** generalising 178 with the scanner (every world-class script with PlayGroup/LoopGroup or a
  `set "ref".var` on another object). A member write on the sim peer never reaches a client's engine, and
  four of them feed a CLIENT-class reader, which therefore always saw the default:
  | writer (world) | writes | reader (client) | effect lost |
  |---|---|---|---|
  | frelenecelldoor (her cell door, GetLocked each frame) | "Frelene Acques".doorLocked | freleneAcquesScript + her dialogue | HR_Stronghold 141-144: she always speaks as if still locked in |
  | hircinechestscript (OnActivate) | "tharsten heart-fang2".fangtalk 1 | heartfanghuntScript + Heart-Fang's dialogue | BM_WildHunt: the chest's talk branch never opens |
  | bill_gts_cursed_chest (OnActivate) | skeleton champ_sandas00/10 getimBoy 1 | BILL_GTs_Skeletal_Guardians | the risen guardians never StartCombat |
  | bardoor1script (OnActivate) | active_assassin_unique.doorcheck | barAssScript | the Mournhold assassin's door trigger never fires (TR_Assassins) |
  PlayGroup/LoopGroup left on the peer: `drowned` (Black Dart corpses, cosmetic) and `sprigganeffect`
  (LoopGroup idle2, cosmetic). No other world-class script animates or writes a client reader's local.
- **Reproduce:** e.g. HR_Stronghold 141, pick Frelene's cell lock and talk to her: her dialogue reads
  doorLocked 0 (locked). Single player: she follows.
- **Who:** anyone on those quests. **Severity:** high (Frelene, Heart-Fang: quest path), medium (the others).
- **Root cause:** as 178: a world writer with a client reader has no channel.
- **Fix (OT3-1661):** the four writers are client class (overrides with retail text hashes): the opener's
  client runs them against its own copy.
- **Proof:** `server/test/peermemberwrites.test.ts` scans retail: no world-class script writes the local of
  an object that carries a client-class script, and no world script animates (bar the two cosmetic ones).
  Fails before (5 writes listed), passes after; tsc 0. Needs a peer rebuild (tables). No scenario.
