# Decision note: turning `[sharing] scriptClasses` on for live (pass 114, for the maintainer)

## Go/no-go checklist (pass 140, 2026-12-04): the switch after hotfix 13

The hotfix 13 bake started at `8093645c3`. Ancestry checked with `git merge-base --is-ancestor <fix> 8093645c3`.

**Must be in the shipped images** (all server/peer side unless noted):

| finding | fix | commit | in hotfix 13 bake? |
|---|---|---|---|
| 171 shrine/altar menu state | OT3-1645 (peer) | `3e19b52a7` | yes |
| 172 mid-messagebox local | OT3-1646 (client Lua, engine) | `a3d78643c` | yes |
| 173 menu locals set before box | OT3-1647 (peer) | `359b330b4` | yes |
| 174 activation watch mid-countdown | OT3-1648 (engine) | `9f5156979` | yes |
| 175 CellChanged re-arm | OT3-1650 (peer) | `2222b84c8` | yes |
| 185 stale shared client locals | OT3-1668 (peer) | `cec962ea0` | yes |
| 188 duel calms palace guards | OT3-1673 (server) | `4f56d9a9a` | **no** |
| 189 story Fight raise on shared actor | OT3-1675 (server) | `07d7e0229` | **no** |
| 184 orders dropped with the switch off | the switch itself | - | (cleared by the switch) |

**So: no-go on the hotfix 13 images.** 188 and 189 only bite with the switch on, so hotfix 13 ships fine with it
off; the switch waits for the next peer image (server only, no engine rebake) built from `07d7e0229` or later.

**Proof before the switch** (on that image, `HARNESS_SCRIPT_CLASSES=1`): every id in
`~/opentes3-work/scriptclasses-proof.txt` (061's 40 gate scenarios plus finding cases, the OT3-282/291 suite,
the 184 quest families, s1481-/s1581- ranges, **s1596** (188) and **s1597** (189)), plus s170/s241 through
`run-fresh-install.sh`. A FAIL that is new against the switch-off run is a no-go; a FLAKY pass is not evidence.

**The config line** (live `config.toml`, `[sharing]` table; both deploy templates already carry it):

```toml
[sharing]
scriptClasses = true
```

The deploy's config check then stops printing its `WARN [sharing] scriptClasses: off` line.

**Rollback:** set `scriptClasses = false` (or delete the line: the server default is off) in
`/opt/opentes3-mp/data/config.toml` (through `sudo -n`, owner uid 1001, keep the mode) and restart only the
`opentes3-mp` container. No image change. Locals filed while it was on stay per character and are valid with it off;
off-mode patches (`peerClientScripts`, `ownLocalScripts`, ...) take over again. Maintainer go-ahead needed for both
the switch and a rollback (VPS change).

**Status:** recommendation only. Live is not changed; the coordinator asks the maintainer.

## The facts

- **Live:** the live `config.toml` does not set `[sharing] scriptClasses`, so live runs the server default, **off**
  (`server/config.default.toml`). The deploy logs confirm it: every hotfix deploy printed the config check's
  `WARN [sharing] scriptClasses: off ... fix: scriptClasses = true once the proof run of docs/sp-with-friends/061
  passed on these images` (for example `~/opentes3-work/logs/deploy-hotfix9.out:113`).
- **Decided:** DECISIONS-V2 2026-12-01 (finding 061, delegated) turns it on in production **once the 061 proof run
  passes on the images being shipped**. Both deploy templates already set it on.
- **The proof run has never been run.** No log in `~/opentes3-work/logs` has a `HARNESS_SCRIPT_CLASSES=1` run of
  061's list (the 40 gate scenarios plus the finding cases), no s170/s241 pair with it on, and no quest matrix with it
  on (`quest-matrix/full-<head>-classes/`). The gate pairs (`1d7e11cf`, `88b3e8a1`) and every release ran with it off.

## What has run with it on

Only the scenarios that switch it on themselves (`SCRIPT_CLASSES_RULES`):

| scenario(s) | last result |
|---|---|
| s210-s215, s225, s474, s475, s860-s863, s965 (the OT3-282/291 suite) | PASS in the full sweep of `0ed264dd` (14 of 14); 7 of them PASS again in `full-80f43aa0` |
| s1341 (finding 061, Raven Rock's attack on Falco) | PASS (`logs/redo4/s1341.out`, 184.8 s) |
| s1340, s1343, s1344, s1555-s1559, s1569, s241 | written with it on; no pass on record found in this pass |

That is the mechanism (table at join, world/client gating, orders, OnDeath grants, follower ownership), not the game:
none of the 40 journey scenarios has run with the table on.

## What changes for players when it goes on

Retail scan today (`scan-quests.mjs` on play/mwdata): **911 scripts client class, 150 both, 146 world** (the docs'
"~886 off the peer / ~199 off the clients" is an older count).

1. **Where scripts run.** A client-class script runs only on the player's own engine (quests, shrines, activators,
   cave-ins, publicans, ColonyAssassin); a world-class one only on the sim peer. Today every engine runs every script,
   and the off-mode patches (`peerClientScripts`, `ownLocalScripts`, `peerStoryIsolation`, `peerClientLocals`,
   `selfGates`) paper over the result.
2. **`peerClientScripts` goes quiet.** Its five entries (`strong*`, `dagothdoordetector`, `endgame`, `ashvampire`,
   `dreamerworkerscript`) are all client class in the table, so the table does the same job: nothing is lost.
   `ownLocalScripts` (`pub_*`) is replaced by the own-cell watch of every client-class script.
   `personalDayCounters` still moves the day counters (WaitOneDay ...) to client class.
3. **Script orders are admitted** (`acceptScriptOrders`): a client script's NPC lines (StartCombat, AiTravel,
   StopCombat ...) are sent to the peer as orders under `core/scriptorders.ts`'s rules. This is what fixes 053-056 and
   061 (Raven Rock's Falco attack, CO_12a stuck at 20). It is also new input the server accepts from clients.
4. **OnDeath grants are sent** to the credited characters only; the off-mode bystander check
   (`killEffectCheck`, OT3-292) matters less.
5. **Story globals stay per character**: the peer is seeded with world globals only.
6. **Many more locals are filed.** With it on, every client-class script's locals are filed whenever the player stands
   in the object's cell (the own-cell watch), not only around an activation. That is where findings 171-175 bite
   hardest: a mid-box value, a CellChanged re-arm or a countdown filed and replayed leaves a shrine, altar or cave-in
   dead for that character. The fixes (171/173/175 tables, peer rebuild; 172/174 client, engine rebake) are
   **unbaked**. Turning the switch on with the current live images would widen exactly those bugs.

## What could break

- The 40 journey scenarios are unproven with the table on (scripts that ran on the peer for everyone now run on one
  client; a quest NPC line that was a puppet's now becomes an order the server may refuse).
- Scripts the engine runs between loading and `SessionReady` (startup, the start cell's local scripts) run ungated
  (PROTOCOL.md `ScriptClasses`).
- s223, s430, s445, s490, s963, s964 pin it off (the off-mode OnDeath and Dagoth Ur rules): they keep passing, but
  the paths they prove stop being the live paths.
- Turning it off again is a config edit and a restart; the locals filed while on stay on the characters (harmless
  values of client-class scripts, read the same way off).

## Recommendation

**Do not flip it on the current live images.** Turn it on in the next deploy that carries findings 171-175 (engine
and peer from one head), after the 061 proof run on those images:

1. 061's run 1 (the 40 + finding list, `HARNESS_SCRIPT_CLASSES=1 HARNESS_LANES=1 HARNESS_RETRY=0`, idle machine);
   add s1572, s1573, s1574 (the shrine, altar and cave-in relogs; run them with the switch on too, since the own-cell
   watch is the case that files most);
2. s170 and s241 with it on;
3. the quest matrix with it on against the last off matrix: no `played` row lost.

If all pass, the deploy adds `scriptClasses = true` under `[sharing]` in the live config (with the maintainer's
go-ahead for that deploy). If the maintainer wants it sooner, the minimum is run 1 alone on the RC images, still
together with the 171-175 fixes, never as a config-only flip on today's images.

## Pass 115: the 150 'both' scripts, checked for double effects

With the table on a 'both' script runs on the peer and on every client, so a Journal, AddItem or ModPCFacRep in one
would land twice. Retail scan (Morrowind + Tribunal + Bloodmoon): the 150 are **122 `unreferenced` + 28 `ambient`**,
and neither group can double anything:

- **ambient (28):** `outsidebanner` and the `sound_*` loops: cosmetic ops on self only, no global, ref or player write,
  no StartScript (`isAmbient`). A sound played on two engines is heard only on the one that is a client.
- **unreferenced (122):** no record in the load order carries them (every SCRI of every version is counted, so the set
  is if anything too small), no SSCR start, no StartScript from a script or a dialogue result, and `bothReferenceSites`
  finds no name of them anywhere (`refSites` empty for every one with a quest effect). The quest-relevant sample read:
  `bill_shrinemaargan` (TT_MaarGan 60), `bill_shrinesanctus` (TT_SanctusShrine 50), `bill_tt_mountkand01..04`,
  `bill_tt_ministryheathen`, `bulfimscript` (TT_Compassion 50), `azurasstarscript` (AddItem Misc_soulgem_Azura),
  `ringdrarelsummoning` (PlaceAtPC + HH_GuardMerchant 50), `weredreamscript1..3`, `bearheartscript`,
  `witchnotescript`, `museum` (AddItem robe_lich_unique), `plaguenerile`, `test_addsanguine`. All are dead
  Bethesda leftovers: nothing in vanilla runs them, so nothing runs them twice. The live versions of those quests run
  from other, classed scripts (for example the shrine activators' own scripts and dialogue results).
- The run-time net is already there: the peer counts causer-less runs and the server files an unreferenced one under
  census `unreferenced_ran` (OT3-440), which is where a mod that starts one would show.

No finding: no server dedupe is needed for the retail 'both' set. Recheck if a load order adds content that attaches
or starts one of the 122 (it would leave 'both' at the next scan anyway, since `attachedTo`/`startedBy` would fill).

## Pass 130: what live loses today with the switch off (finding 184, hotfix 12 triage)

**New fact:** with the switch off, a client script's NPC line on a peer actor is never an order. Two gates close
it: the client gets no class table, so the engine never turns a puppet effect into an order
(`ordersPuppet`); and the server refuses orders (`acceptScriptOrders` = `scriptClasses`,
`worldstate.ts`), except a dialogue-result fight (055) and a content calm (056). The peer runs the same script,
but against its dummy (journal index 0), so a journal-gated line runs nowhere that matters. Proof `16cdd7c5`:
s1581's `matchmakefons` ExplodeSpell never cast (fixed in the scenario, b66130755); s1481 leg 7 is the same.

**Size (retail, static):** 212 of the 911 client-class scripts carry an order-kind line on an NPC or creature;
172 of them are journal-gated (combat 103, AI setting 99, AI package 84, stat 45, spell 16, werewolf 12,
resurrect 9, additem 5, cast 3, drop 3). Quest families hit: Raven Rock (`colonyassassin` = finding 061, the
colonists' fights, `colonytimer`), the Skaal werewolves and Hircine ritual (`skaalwere1..6`, `ritualtransform`,
`wereskaalscript`), Karrod's duel, Almalexia / Sotha Sil, the Hels assassins, the Morag Tong writs' targets, the
escorts' own follow lines, the vampire clans. List and script: finding 184,
`~/opentes3-work/scriptclasses/impact.tsv`. Findings 053-056, 061, 176, 177 and 183 are fixed **only with the
switch on**: on live they are still open.

**Sharpened recommendation:** the switch is now the single largest open gameplay gap on live, not a tidy-up.

1. Run the 061 proof (`~/opentes3-work/scriptclasses-proof.sh <sha>`) on the **next** baked head that carries
   171-175, 176/177 and 183 (they are all on `OpenTES3`). Add s1481 and s1581 to its list (both now switch it
   on themselves and pass the class-table wait).
2. If it passes, ship that head with `scriptClasses = true` in the live config in the same deploy. Do not wait
   for a bundle: by the "ship what is ready" rule the only reason to hold is a regression the proof run shows.
3. Still never a config-only flip on today's live images: 171-175 widen with the own-cell watch and are not on
   them.

## Pass 131: the proof list and the exact live config change (OT3-1667)

**Proof list.** `~/opentes3-work/scriptclasses-proof.txt` (read by `scriptclasses-proof.sh`, `bash -n` clean) had
the finding 061 set plus s1481/s1581. Finding 184's quest families were mostly not in it; added (each id matches a
scenario on `OpenTES3`; 108 ids in all, about 4 to 5 hours at 1 lane):

| family (184) | scenarios added |
|---|---|
| Raven Rock / East Empire (`colonyassassin`, `colonytimer`, colonists) | s1142 s1141 s1417 s1460 (s1341, s987, s462, s1220 were in) |
| Skaal werewolves, Hircine (`skaalwere*`, `ritualtransform`, `wereceremonyscript`) | s1575 s723 s1461 s1465 s725 s726 s459 s621 |
| Tribunal: Karrod, the Hels assassins / Helseth, Almalexia | s1343 s714 s760 s1450 s1451 s1452 s1453 s716 s717 s1552 |
| Morag Tong writ targets | s1162 s1163 s1421 s485 (s1340 was in) |
| escorts' follow / wait lines | s123 s900 s1101 s1411 s1430 s1562 s1563 s715 (s340, s407 were in) |
| vampire clans | s1557 s728 |

Left out on purpose: s223, s430, s445, s490, s963, s964 write `scriptClasses = false` themselves (they test the
off path), so the run-wide `HARNESS_SCRIPT_CLASSES=1` would not measure them. `vivecarenascript`, `gaenorscript`,
`barassscript`, `devalfollow` have no scenario of their own; a FAIL elsewhere in their family is the signal.

**What the switch needs on live (checked in code, nothing else):**

- `server/src/config.ts`: `scriptClasses` is a plain boolean, default false. Turning it on makes
  `peerClientScripts` and `ownLocalScripts` unused (`server.ts` `peerScriptClasses` / `ownLocalScripts` return
  undefined: every client-class script is then client-only and its locals are filed per character), turns on the
  peer's world-only seed (`storyGlobals`) and story-write isolation, and the order path (`acceptScriptOrders`).
  So the two lists may stay in the file; they are ignored, not wrong. Do **not** remove `peerClientScripts`: if the
  switch is ever turned back off, the shipped list (OT3-900/901) must still be there or the config check WARNs.
- The class table comes from the phase tables (`contentTable.scriptClasses`), which `deploy/build-prod.sh` already
  bakes and `deploy/lib/verify-images.sh` already requires (non-empty tables plus `tables-stamp.json`). Nothing to
  add there.
- `server/src/configcheck.ts` already reports the switch: off = WARN (`sharing.script_classes`), on = OK. The
  deploy's config check passes either way; nothing in deploy/lib needs a change.
- **No data migration.** No stored row is keyed by the switch. Per-character NPC locals the `pub_*` rule filed
  while off stay valid (with the switch on every client-class script is filed that way). Client-class locals the
  peer's dummy wrote into the shared cell snapshot while off are no longer refreshed by anyone; a character's own
  filed value wins over them, and a character who never set one reads the snapshot's, as the peer's run left it
  (the same value it reads today). Not a blocker; watch `peer_client_locals` counts after the deploy. Pass 132
  (finding 185, OT3-1668): those residue values are now left out of the snapshot for client-class refs
  (`client-local-refs.json`, a send-time filter, no migration), so a character with no own value starts from the default.
- The engine pin and the rest of the deploy are unchanged: the switch ships the class table at join, which every
  current engine reads (OT3-282).

**The exact diff for the live config** (`/opt/opentes3-mp/data/config.toml`, edited with sudo on the box only
after the proof run passed on the head being shipped, in the same deploy):

```diff
 [sharing]
+scriptClasses = true
```

(If the live file already has a `scriptClasses = false` line, change it to `true` instead of adding a second
key: a TOML duplicate key refuses to load.) Nothing else changes. After the deploy: the config check line
`sharing.script_classes` reads OK, and the server log at the first join shows the class table sent
(`content_table.peer_script_classes` no longer logs, since the peer-only list is unused).
