# 175: a local the script re-arms on every cell entry was replayed after the entry frame (OT3-1650)

- **Where:** `server/tools/scan-quests.mjs` `menuLocals` (menu-locals.json), the filter of finding 171
  (`ContentTable.isMenuWait`: never filed, never replayed). Client side: `quests.lua`
  `MP_MemberVarUpdate`, the first replay of a session restores a client-class script's locals.
- **What:** some object scripts re-arm a local in their own `if ( CellChanged == 1 )` block, so the
  object works once per visit. `shrineGnisisSecret` (Gnisis temple, the Mask of Vivec shrine) sets
  `doOnce` to 0 and puts the shrine back up (`SetPos Z 337`); after the blessing (TT_MaskVivec 100),
  an activation sets `doOnce` 1, sinks the shrine 40 units, then `doOnce` 2. The member watch (an
  activation watch, or the own-cell watch with scriptClasses on) files 1 and 2. After a relog the
  replay arrives after the entry frame: the shrine is back up, `doOnce` is 2, and no activation
  sinks it again. Same class: `DaedraAzura` (`talk` 1 replayed: Azura's speech resumes without an
  activation) and `lugrubScript` (`doOnce` -1/1: the free StopCombat or the ForceGreeting skipped).
- **Reproduce (before):** with TT_MaskVivec at 100, activate the Gnisis secret shrine (it sinks),
  relog in the temple, activate: it does not move.
- **Who:** any character who relogs (or whose cell is replayed) after using such an object.
- **Severity:** medium (a quest object stuck for that character; the rest cosmetic).
- **Root cause:** a per-visit value is not character state: vanilla throws it away at every cell
  change, so storing it can only ever be wrong on the next visit.
- **Fix:** `menuLocals` also lists every non-zero literal value of a local that the script's own
  CellChanged block sets to 0. The finding-171 path then never files them, and drops rows filed
  before (no DB edit). Retail scan: 3 scripts with such resets (shrinegnisissecret, daedraazura,
  lugrubscript); `galbedirScript`, `lorkhanHeart`, `dilbornScript`, `spymasterScript`, `thrudScript`
  set non-zero values on CellChanged (a state, not a re-arm) and are left alone.
- **Proof:** `server/test/menuwaits.test.ts`: synthetic case plus the retail check (gnisis doonce
  [1, 2], azura talk [1], lugrub doonce [-1, 1]); 2 fail before. menuwaits + quests + questscan 83/83,
  tsc clean. Needs a peer rebuild (phase tables). Not proven in the harness.
- **Activator/menu sweep (pass 113), what else outlives one interaction:** retail activators that
  read OnActivate and GetSecondsPassed: the Dwemer crank doors (akula/arkn/dagoth, world class, run
  on the peer), Ghostgate switches (gg_opengate1/2: the state is a story global, filed per
  character), nchuleft cranks, changewater, sotha_machine1, torch_lever, the spriggans: all finish
  within about 25 s, inside 174's 60 s cap. The only longer ones are chargen NPCs (180-500, NPC
  scripts in a dialogue window) and the bill_fg rings (distance numbers, not timers).
