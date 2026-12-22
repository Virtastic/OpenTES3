# 061: Raven Rock's attack on Falco never happens with the class table off: CO_12's assassins stand idle, CO_12a stalls at 20

| | |
|---|---|
| Category | sim peer, quests (Bloodmoon: the East Empire Company at Raven Rock), dialogue-started scripts |
| Severity | medium: CO_12a ("The Assassin", Carnius's side) cannot reach 30 (no timer fallback); CO_12 ("Protect Falco", the Company's side) advances by its timer, but the attack it stages never runs, so the two assassins only die if the player attacks two NPCs who are standing still |
| Who | every player at the end of the Raven Rock line, alone or with friends; with `[sharing] scriptClasses` off (the live config) |
| Status | DECIDED (2026-12-01, delegated, the coordinator's option 1): the class table goes ON in production once the proof run below passes. Pass 26: the config check, templates and docs follow the decision; s1341 written (not run); the table-off fallback is not built |
| Ticket | OT3-1063 (pass 25, queue item 2: "ColonyAssassin's calm falls outside the conversation window", finding 056) |

## Where

- Bloodmoon.esm `ColonyAssassin`, a global script a CO_12 / CO_12a dialogue result starts (`StartScript ColonyAssassin`).
  It runs for minutes, not one frame: CO_12a 20 (the player draws Carnius's bow on the mining office rug) enables Baslod
  and `"Baslod"->StartCombat "Falco Galenus"`; journal 30 needs `"Falco Galenus"->GetTarget "Baslod"`. CO_12 10 (after
  10 s) enables Baslod with the same fight, then the guards `StartCombat "Baslod"`, then Capiton Popillius and Cimber
  Valerius `Enable` and `StartCombat "Falco Galenus"`; CO_12 100 needs both dead.
- `openmw/apps/openmw/mwscript/miscextensions.cpp` StartScript: with no class table `scriptClassOf` knows no class, so
  no `startscript` note goes to the peer (OT3-95 needs the table): the script runs on the talker's client only.
- `openmw/apps/openmw/mwscript/aiextensions.cpp` StartCombat: a fight between two puppets is ordered to the holder
  only from a client-class script (`ordersPuppet`, needs the table) or a dialogue result's own line (finding 055,
  `dialogueOrdersFight`). A running global script's fight lands on the AI-off puppet and nothing happens on the peer.
  The AI packages (`AiTravel`, `AiWander`, line 54) are the same. The calms (`StopCombat`, `SetFight 0`) are ordered
  since 056, but the server admits them only inside the conversation window (`dialogueCalmOf`), and these come minutes
  later.
- `GetTarget` on a puppet reads the holder's target (OT3-356), so the client script waits for a fight that the peer
  never had.

## How to reproduce (reasoned from the code and the data; not played)

1. With the class table off, take CO_12a from Carnius Magius, go to the mining office tower and draw
   `steel longbow_carnius` on the rug: journal 20.
2. Baslod appears (the enable is relayed) and stands. Falco is never attacked, `GetTarget` never matches, and the
   journal stays at 20; the guards stay by Falco.
3. CO_12 (from Falco): after 10 s the journal goes to 20 by the script's timer ("An assailant has attacked Falco"),
   but nobody attacked; Capiton and Cimber appear and stand still. CO_12 100 comes only once both are dead.

## Scope (retail scan, pass 25)

A scan of every global script a dialogue result starts, for NPC-on-NPC `StartCombat` lines, finds only
`ColonyAssassin`: 10 fight lines (Baslod, Capiton Popillius and Cimber Valerius on Falco; Afer Flaccus_guard,
Garnas Uvalen_guard and Gratian Caerellius_guar on Baslod) and 18 AI or position lines. The other scripts 055/056 read
stop on their first frame, inside the conversation.

## Root cause

The class table is off on live, so a world script started from dialogue runs where the NPCs are puppets. 055 and 056
ordered the dialogue-time cases; this script orders its NPCs long after the conversation.

## Decision (2026-12-01, delegated): option 1, the class table on

The coordinator chose option 1: `[sharing] scriptClasses` is turned on in production once a proof run with it on
passes on the images being shipped (DECISIONS-V2 "Finding 061"). Option 2 (ordering ColonyAssassin's lines with the
table off, as 055/056 do) is not built.

**A correction to pass 25.** ColonyAssassin is not world class: the scanner classes it `run: client` (why:
reads-player, story-global, dialogue-started; the table built from play/mwdata in pass 26). With the table on it runs
on the talker's client only, as before, but every NPC line of it is a client-class script's line, so the engine
withholds it from the puppet and sends it as an ORDER (`ordersPuppet`), the server admits it (`acceptScriptOrders` =
scriptClasses, `core/scriptorders.ts`) and the peer carries it out on the real actor (`scriptorders.lua`): Baslod's and
the Imperials' StartCombat on Falco, the guards' on Baslod, the AiTravel / AiWander lines. `GetTarget` on the puppet
reads the holder's target (OT3-356), so CO_12a 30 comes when the peer's Falco targets Baslod. Falco is not a protected
story actor (the default `storyActors` list), so `storyMayHurt` lets the order through. Two things only a run can
show, which s1341 logs: Baslod's Enable is the character's fact, so the order reaches the reporter's copy of Baslod
(OT3-271 `vphase`); and a StopCombat order ends only the fight with the reporter's avatar (`scriptorders.lua`), so
Falco may go on fighting Baslod after 30 (the script does not need him to stop: the guards kill Baslod). Pass 27: the second
is fixed (finding 064: an ordered StopCombat now ends the NPC fights too); the first read correct in the code
(the order reaches the one Baslod, tagged with the reporter's phase), s1341 still logs both.

## What changes on live when it is turned on

- **Scripts.** About 886 scripts stop running on the sim peer and about 199 stop running on the clients
  (server/docs/WORLD-MODEL.md); every engine gets the table at join (`ScriptClasses`).
- **Orders.** `world.acceptScriptOrders` turns on (server.ts): a client-class script's NPC lines are admitted as orders
  under core/scriptorders.ts's rules (reach, the reporter's phase, rate, follower claims, OT3-902 story agreement).
  With it off they are refused (OT3-561) except 055's dialogue fights and 056's calms.
- **Off-mode knobs go quiet.** With it on these are not used: `peerClientScripts` (OT3-942's list),
  `ownLocalScripts`, `peerStoryIsolation`/`peerWorldSeedOnly` (the table already keeps story globals), the OT3-340 peer
  local filing; OnDeath grants are sent (WORLD-MODEL.md). The config check stops judging `peerClientScripts` and
  `peerStoryIsolation`.
- **The config check (pass 26).** `sharing.script_classes`: on is OK ("the decided production setting"), off is a
  WARN naming this finding; it never refuses a deploy. Before: on was a WARN ("not validated"), off OK.
- **The templates (pass 26).** deploy/config.playtest.example.toml and deploy/config.production.example.toml set
  `scriptClasses = true` in [sharing] with the condition written beside it; the "LEAVE ... scriptClasses = false" lines
  are gone. The live config (`/opt/opentes3-mp/data/config.toml`) is the operator's: the line goes in at the deploy
  after the proof run, with the maintainer's go-ahead for that deploy.
- **The code default stays false** (server/config.default.toml, config.ts): every server test and the off-mode
  scenarios are written against it, and flipping it would ship the table to any config that does not name it before
  the proof run. Its comment, server/README.md and WORLD-MODEL.md now say production turns it on.

## The proof run (to run on one bake; nothing here has run)

Images: an engine baked with `TEST_HOOKS=1` and the tier2 peer, both from the same head, carrying the unbaked fixes
of findings 047-061 (the INDEX "fixed, unbaked" rows). Phase tables `auto` (run-harness.sh's default with play/mwdata).
An idle machine, one lane, no retry, as the OT3-407 gate.

1. **The journey list and the finding cases, table on** (`HARNESS_SCRIPT_CLASSES=1` adds `[sharing] scriptClasses =
   true` to every scenario's config and checks each client applied a table; mp-harness.mjs, OT3-307):

   ```
   SRC=<sweep worktree> HOST_SRC=<sweep worktree> ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 \
   HARNESS_SCRIPT_CLASSES=1 HARNESS_LANES=1 HARNESS_RETRY=0 LOG=<log> \
   SCENARIOS="s01 s03 s45 s53 s55 s100 s109 s118 s120 s121 s131 s134 s150 s155 s161 s178 s181 s183 s197 s198 \
     s202 s203 s208 s209 s913 s200 s206 s207 s242 s340 s400 s401 s405 s406 s407 s425 s426 s427 s428 s432 \
     s1341 s1340 s1120 s1121 s1265 s1220 s462 s987 s492 s1335 s1337 s1338 s1339 \
     s210 s211 s212 s213 s214 s215 s225 s474 s475 s860 s861 s862 s863 s965" \
   bash ci/jenkins/run-harness.sh
   ```

   - the first 40 are the decided OT3-407 list (~/opentes3-work/gate40.sh), run so far only with the table off;
   - s1341 (this finding), s1340 (053, 054, 055), s1120 and s1121 (055's Fighters Guild fights), s1265 (a client-class
     global script counting the character's own days), s1220, s462 and s987 (Raven Rock's client-class colony
     scripts), s492 (the main quest's trials; 056's prison is on the s710 matrix row a2_4), s1335 and s1337-s1339
     (the other fixed, unbaked findings);
   - s210-s215, s225, s474, s475, s860-s863 and s965 already set the table on themselves (the OT3-282/291 suite);
   - **left out:** s223, s430, s445, s490, s963 and s964 pin `scriptClasses = false` (the off-mode OnDeath and
     Dagoth Ur rules); the run-level switch would override them (HARNESS_EXTRA_CONFIG wins per key), so they prove
     nothing here. They stay in the ordinary sweeps.
2. **s170 and s241, the first-run scenarios:**
   `SRC=... HOST_SRC=... ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 HARNESS_SCRIPT_CLASSES=1 HARNESS_RETRY=0 bash ci/jenkins/run-fresh-install.sh`,
   then the same with `FRESH_SCENARIO=s241`. s241's hand-written config.toml carries the switch since pass 26 (the
   wizard writes config.dashboard.toml only); s170's config is the wizard's (table off): it proves the install, not the
   table.
3. **The quest matrix, table on**, against the last table-off matrix of the same head:
   `SRC=... HOST_SRC=... ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 HARNESS_SCRIPT_CLASSES=1 bash ci/jenkins/run-quest-matrix.sh --presets fullgame --modes "solo pair"`
   (output quest-matrix/full-<head>-classes/). Every row that is `played` with the table off must stay `played`; a
   new `blocked@n` or a leak is a finding.

**Passes when** run 1 and run 2 pass with no FLAKY (no retry is allowed), every client logs its table
("[mp] script classes: n world"), the harness reports no `UNCLASSIFIED SCRIPT`, and run 3 loses no row. Then the
deploy that turns it on adds `[sharing] scriptClasses = true` to the live config (maintainer's go-ahead for that
deploy, AGENTS.md).

## Proof

None run yet. The scan and the script are in this file; s1341 (pass 26) is the scenario, written and pinned
(server/test/bloodmoon-lines.test.ts "s1341": its four lines are the ESMs' first answers for the states it clicks
them in, and it stands A on the rug ColonyAssassin reads), not run. The config check's flip is pinned by
server/test/configcheck.test.ts ("finding 061") and server/test/playtest-profile.test.ts ("decided: script classes
on").
