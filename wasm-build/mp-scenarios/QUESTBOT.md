# The quest bot: playing quests through real dialogue (OT3-404)

Until this ticket every quest scenario set journal stages with the `quest:` hook. No scenario
clicked a dialogue topic, a choice or a trade window, so result scripts, topic unlocks, service
refusals and the trade window's own bookkeeping never ran in the harness. The quest bot lets a
scenario do what a player does at an NPC, and read what happened from the game.

**Status: written, not yet run.** The Lua is covered by the local runner
(`LUA=$(command -v lua5.1) bash wasm-build/lua-tests/run.sh`, section "questbot.lua"). The C++
binding has not been compiled, and no scenario here has run in a browser. See
[What the first real run must confirm](#what-the-first-real-run-must-confirm).

## How it works

| layer | file | what it does |
|---|---|---|
| engine binding (test builds only) | `openmw/apps/openmw/mwmp/luabindings.cpp` (`mp.testDialogue`, `mp.testDialogueState`) | runs ONE step on the main thread and publishes what the windows offer afterwards |
| window forwarders (test builds only) | `mwgui/dialogue.hpp`, `tradewindow.hpp`, `inventorywindow.hpp`, `windowmanagerimp.hpp` | expose the windows' own click handlers to the binding |
| client script (test-hook region) | `openmw/files/data/scripts/mp/questbot.lua`, hooked from `player.lua` | `bot:` page commands, the step machine, the reports |
| scenario helper | `wasm-build/mp-scenarios/_dialogue.mjs` | `talkTo`, `pickTopic`, `choose`, ... with waits and failure messages |

The engine's Lua API has no dialogue-window calls: it only tells scripts which INFO answered
(the `DialogueResponse` event). So a step calls the handler the window's widget calls on a
click: the topic list's `onSelectListItem`, a choice link's `onChoiceActivated`, the Goodbye
button's `onByeClicked`, the trade window's item click and Offer button, a travel or training
row's `eventMouseButtonClick`. Everything from that handler down is the game's own code: filter
evaluation, the result script, the service refusal check, the count dialog, the haggle, the
window closing. Only the mouse hit-test is skipped (see the limits below).

The conversation itself starts with the hand's Activate (`obj:activateBy(player)`, the existing
`dlg:` path), so the server's conversation grant and every activation handler run as in play.

All of it compiles only with `OMW_TEST_HOOKS` (C++) and sits in `-- @testhook` regions (Lua):
a release bake has no `bot:` command, an empty `questbot.lua` and no binding.

## Page commands

Sent with `c.cmd('bot:...')`. One at a time per client. Each ends with one report in
`window.omw.state.bot`; `window.omw.state.botDialogue` mirrors what the windows offer.

| command | does | fails with |
|---|---|---|
| `bot:talk:<npc record id>` | Activate the nearest living NPC of that record (within 220 u) | `no-npc`, `too-far:<u>`, `window-open:<mode>`, `timeout:...` |
| `bot:topics` | re-read the offered topics | `no-dialogue` |
| `bot:topic:<topic id>` | ask about an OFFERED topic | `not-offered`, `in-choice`, `goodbye-only`, `no-response` |
| `bot:choice:<n>` | answer the choice menu; `n` is the choice's value in the result script | `no-such-choice` |
| `bot:bye` | the Goodbye button (or the goodbye line) | `in-choice` |
| `bot:service:<Mode>` | click a service row: `Barter`, `Travel`, `Training`, `SpellBuying`, `SpellCreation`, `Enchanting`, `MerchantRepair` | `not-offered`, `refused` (with the refusal's INFO) |
| `bot:barter:buy:<item id>[:<n>]` | click n of the merchant's item into the offer | `no-barter`, `no-item`, `not-enough:<have>`, `not-accepted` |
| `bot:barter:sell:<item id>[:<n>]` | click n of our item into the offer | same |
| `bot:barter:offer` (`accept`) | the Offer button at the shown price | `refused` (nothing offered, cannot afford) |
| `bot:train:<skill id>` | the Training window's row for the skill | `no-training`, `not-offered`, `not-trained` |
| `bot:travel:<n \| cell name>` | the Travel window's nth row, or the row of that name | `no-destination`, `cannot-afford` |
| `bot:disp:<npc record id>` | disposition toward us (and the purse, in any window) | `no-npc` |
| `bot:close` | drop every window (cleanup) | |
| `bot:msgbox` | the script message box on screen: `msgbox`, `msgboxText`, `msgboxButtons` (OT3-626; it pushes no UI mode, so it is read whatever window is open) | |
| `bot:msgbox:<n>` | press its button n (0 = the first, GetButtonPressed's numbering) through the button's own click event; reports the box up a moment later (the script's next question, or none) | `no-msgbox`, `no-such-button` |
| `bot:take` | the Take button of the scroll or book open to read (uiMode `Scroll` or `Book`), through the button's own click event: the engine's take, then the window closes (OT3-619; these windows are in the scaled JournalBooks layer, see s590's `inBook` for a click) | `no-book`, `no-take-button`; `bad-op` / `bad-command` on a bake before it |

Also possible on any command: `busy:<running command>`, `bad-command`, `no-binding` (the
engine was built without `mp.testDialogue`).

The report:

```
{ seq, cmd, ok, result,
  info,                      // id of the last INFO that answered during this command
  responses: [{ type, topic, info, actor }],   // every DialogueResponse heard, in order
  topics, choices, inChoice, goodbye, mode,    // the windows after the step
  gold, goldDelta,           // our gold now, and how it moved during the command
  purse, disposition,        // the NPC's barter gold and disposition on THIS client
  ...command extras }        // price/balance (barter), offered, from/to (train), cell (travel)
```

`seq` rises by one per finished command. `_dialogue.mjs` waits for a report with a higher
`seq` and the same `cmd`.

## Scripting a quest line

```js
import { RETAIL, BOOT, STEP } from './_phase.mjs';
import { talkTo, pickTopic, choose, goodbye, stageExpr, countOf, changeCellAndBack } from './_dialogue.mjs';

const a = await ctx.launchClient('q-a', '', BOOT);            // retail data
const hello = await talkTo(ctx, a, '<npc id>');                // approach + Activate
assert.ok(hello.topics.includes('<topic id>'));                // the topic is OFFERED
const r = await pickTopic(a, '<topic id>', { expectInfo: '<info id>' });
await a.waitFor(stageExpr('<quest id>', 10), STEP, 'journal 10');
await choose(a, 2, { expectInfo: '<info id>' });               // when r.inChoice
await goodbye(a);
await changeCellAndBack(ctx, a);                               // a script waits for CellChanged
```

1. **Find the ids**, never the text. `server/tools/scan-quests.mjs` `load([...esm])` gives
   `dials` (topic id -> INFOs with `id`, `actor`, `conds`, `result`); the quest-solvability
   tool's `quests.json` names, per quest stage, the setter (`info:<topic>:<info id>` or
   `script:<id>`). s440 lists its five INFO ids that way. Do not paste dialogue or journal text
   into the repo.
2. **Assert the INFO id** (`expectInfo`). The stage alone does not tell which response
   answered; the INFO id does, and a wrong one names the filter that failed.
3. **Assert the offer before the pick.** `not-offered` usually means the topic was never
   taught to this character (a greeting or an earlier response adds it).
4. **Read results where the game put them**: `stageExpr`/`stageOf` (the engine journal),
   `countOf`, `goldOf`, the report's `disposition` and `purse`, server facts through
   `_phase.mjs`.
5. **Two players**: give each a different `side` in `talkTo(ctx, c, npc, { side })` so they do
   not stand in each other; a conversation is not a lock (OT3-155), so both can talk at once.
6. **Scripts that react on the frame after a cell change**: `changeCellAndBack(ctx, c)` (out
   through the nearest load door and back).

Examples: `s440` (one player, a whole quest), `s441` (two players at different stages at the
same NPC), `s442` (two players at one merchant, with the race for a single item).

## What the bot cannot do yet

- **Persuasion** (admire, intimidate, taunt, bribe): the persuasion dialog is not driven. A
  quest gated on a disposition the character does not have needs it.
- **Haggling**: `barter:offer` settles at the price shown (always accepted). The +/- buttons,
  Max Sale and typed offers are not driven.
- **Inside the other service windows**: `service:` opens spell buying, spellmaking, enchanting
  and repair, but nothing clicks inside them. Companion share is not opened at all.
- **Script message boxes, the keyboard**: `bot:msgbox:<n>` presses a button by its click event
  (OT3-626), so a run says nothing about Enter/Tab on the box. s450 checks Enter on a Yes/No box
  separately; Tab between buttons is not covered.
- **The mouse itself**: the hit-test is skipped. A topic row scrolled out of view, a row under
  another window or a widget MyGUI would not deliver a click to is still "clicked". The
  hyperlinks inside response text are not clicked (the topic list reaches the same handler).
- **Choices by text**: a choice is picked by value. Two choices with one value cannot be told
  apart (the game cannot either).
- **Getting there and getting the items**: `moveNear` snaps beside the NPC (it does not path).
  Quest items are still handed over with `give:` or taken with the existing `loot:` / `takeref:`
  hooks; a container's real loot window is not driven.
- **Forced greetings**: a window a script opened works with `topic`/`choice`/`bye`, but the bot
  does not know the NPC (no `purse`/`disposition`, and `service:` answers `no-npc`).
- **Fights, kills, waiting, resting**: other hooks (`_realfight.mjs`, `sleep:`).
- **Travel names**: a destination is matched by the cell name the window shows (or by row).
- **Release builds**: none of it exists there, by design.

## What the first real run must confirm

Needs an engine bake with `TEST_HOOKS=1` (C++ and Lua changed) and retail data. Run
`SCENARIOS="s440 s441 s442"`.

1. **The C++ compiles** (it never has). Touched: `mwmp/luabindings.cpp` and four `mwgui`
   headers, all under `#ifdef OMW_TEST_HOOKS`. A release configure (`TEST_HOOKS=0`) must be
   unaffected.
2. **A step answers before the next Lua frame.** `questbot.lua` assumes an action queued with
   `LuaManager::addAction` has run by the next `onFrame`; if not, steps still finish but one
   frame later. `timeout:the engine to run <op>` in a report means the action never ran.
3. **`DialogueResponse` reaches the player script for topics and choices** (it is known to for
   voices). `no-response` on a pick that visibly answered means it does not.
4. **The topic id of the ring quest is `ring`** and Fargoth's greeting teaches it to a
   `?start=` character (s440 step 2 prints the offered list if not).
5. **A message box near Fargoth** (the tutorial boxes within 300 u of the census office) may
   hold the world while the bot talks; if `talk` times out with no lock answer, close it first.
6. **The count dialog path**: buying one of a stack of five must open the count dialog and
   take the bot's number (`no-count-dialog` says it did not open).
7. **`give:gold_100` becomes 100 gold** in the pack (s442 fails early and says so if not).
8. **The nearest door at the Seyda Neen start is Arrille's Tradehouse** (s442 asserts the cell).
9. **s441 step 3 and s442 steps 2 and 4 are product assertions**, not bot checks: a failure
   there with clean bot reports is a finding about per-character variables, purses or refunds.

## The matrix: every quest's dialogue path (OT3-645)

**Status: built; first solo run 349d6da7 (OT3-865, below). The full matrix runs in slices with
one command: "The full matrix, in slices" below.** The generator is `server/tools/quest-plans.mjs` (unit test
`server/test/questplans.test.ts`, synthetic records only); the runner is the scenario
`s710-quest-matrix.mjs`. A measurement, not a gate: s710 SKIPs unless `QUEST_MATRIX=1`.

```
QUEST_MATRIX=1 [QUEST_MODE=pair] [QUEST_PRESET=guilds] [QUEST_FILTER='^fg_'] [QUEST_LIMIT=40] [HARNESS_SCRIPT_CLASSES=1] \
  SRC=... HOST_SRC=... ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 SCENARIOS=s710 LOG=<file> \
  bash ci/jenkins/run-harness.sh
```

**Generation** (`node server/tools/quest-plans.mjs --out-dir <tmp> --data-dir play/mwdata`; s710
runs it itself into a temp dir, or reads `QUEST_PLANS`). From the load order's DIAL/INFO, SCPT,
NPC_, FACT and CELL records, per journal:

1. Stages in ascending order. A stage is taken when one of its setters is reachable from the
   path so far; a setter that needs the quest's own journal elsewhere is another branch and is
   passed over; the path ends at the first finished stage. A path that stops short gets a `hook`
   step (the stage set by `quest:`) for the first stage past it that any record sets.
2. A dialogue setter becomes `{ npc, cell, pos, topic | greeting, expectInfo, choices: [{ n,
   expectInfo }] }`: the speaker is the INFO's actor, or a placed NPC its filters admit (faction
   and rank, race, class, sex, cell prefix, the Not* conditions); a Choice condition walks back
   to the INFO of the same topic that offers that value (up to 12 opener chains are tried).
3. Every condition talking cannot meet is a SEAM: `journal`, `global`, `item`, `faction` (the
   PC-faction filter with its rank), `skill`, `attribute`, `pcreputation`, `disposition` (the
   INFO's above the NPC's own), `local`, `dead`, `expel`, `level`, or `unsupported` (a
   persuasion INFO, a creature speaker, a stat with no hook). PcGender, SameSex and SameRace are
   judged for the runner's character, the masters' `player` (a male Dark Elf, Personality 30:
   `DEFAULT_PC`); TalkedToPc is listed as `requires`. A disposition filter is a seam when it is
   above the NPC's base adjusted for that character (same race +5, Personality 30 -10).
4. A stage reached through an actor's death (scan-quests `killStages`: OnDeath, GetDeadCount)
   is a `kill` step; one only a script sets is a `script` step.
5. Two more kinds: per faction that ranks by skill, a **rank-up** (rank 1 to 2 through the
   `advancement` INFO with PCRaiseRank under RankRequirement 3; the FACT table's attributes,
   skills and reputation are the seams); per faction with a PCClearExpelled line, a
   **readmission** (PCExpell is the seam, the paid line is played).
   Since OT3-2308 and OT3-2378 the planner also meets three things a player meets by playing: another
   quest's line that would answer first is moved past by a journal seam; a speaker whose own script hides
   them until another quest's stage is met at that stage (Constans Atrius, CO_9 10); and a line for
   vampires only is asked as one (`vampire`: the game's own Vampire_<Clan>_PC script).
6. Per cell a step stands in, a content ref to run a script line on (a door first): the
   runner travels with `mwscript:<that ref>:Player->PositionCell` (or `Position` outdoors).

The plans hold ids, cell names and positions only. On the retail masters (2026-11-17): 772
plans (758 quests, 7 rank-ups, 7 readmissions); planned classes talk 50, seams 506, script 159,
unplayable 57 (17 with no step at all). INFOs are in the engine's order (PNAM, as ESM::InfoOrder:
OT3-882); `mayAnswerFirst` is still a hint (a filter the plan judges leniently), and the run's
`expectInfo` decides.

**Running** (s710): per step, travel, meet the seams (each logged), `talkTo`, teach the topic
when it is not offered (a logged seam), `pickTopic`, `choose`, check every answering INFO,
wait for the stage (or the rank, or the readmission), `goodbye`. Per plan one `MATRIX` line:
`played`, `seams` (with the list), `blocked@<stage>` (with what answered instead), `no-path` or
`not-run` (past `QUEST_BUDGET_MIN`). `QUEST_MODE=pair`: B plays each step right after A, one
stage behind and beside A; A's step must not move B's journal or gold, nor B's step A's (a
`LEAK` line, and the run fails). The check is a delta across the step, read right before and
right after it (`_isolation.mjs`, OT3-864): B arrives at a plan with its quest often already
moved by earlier plans (journal seams, a greeting or topic line whose result journals another
quest), logged as "carried in", which is not a leak. The JSON goes to `quest-matrix/<run id>-<mode>[-classes].json` (gitignored).

**What the first solo run taught (OT3-865, 349d6da7: 2 played, 37 seams, 89 blocked of 128).**
Nearly every block came from the runner or the plans rather than the game, so:
- **Each plan gets a fresh character** (a new account and browser; `QUEST_FRESH=0` keeps one
  character for the whole run). With one character, the 2nd plan's script hooks
  (c3_destroydagoth 50) put it at the endgame. A seam of a2_4_milogone made SpyMasterScript
  disable Caius (9 plans). Setting fg_killcronies 10 made Eydis and Lorbumol start combat, so the
  window was refused (16 plans, "noopen"). Seams killed Lorbumol and Nibani, and journal seams
  carried later quests to their after-the-quest lines. `_qmrun.mjs`.
- **Travelling seams go first**: a `dead` seam walks to its victim, and the talk used to run
  there ("not seen", 13 plans).
- **A side branch that shadows the path is passed over** by the generator. In B5_*Hort 5/10, the
  RedoranMurdered seams make the murder lines answer the Hortator step first. In
  FG_DissaplaMine 55, Teres's death makes "You're still here?" answer the reward. A step whose
  `mayAnswerFirst` INFO tests what an earlier step's seam or kill set has that earlier stage
  re-planned as another branch.
- **An NPC some line Enables** (the cavern ghosts, which only the Moon-and-Star enables) is
  `enableable` in the plan, and enabled as a logged seam when it is not seen.
- **A stage already passed** (one line set a later stage too) is a pass, not a block.
- **`QUEST_OUT` outside the checkout** is mounted into the harness container (the container
  sees only `/repo`), and a failed write falls back to `quest-matrix/`.
**The second solo run (OT3-871, 80f43aa0: 78 seams, 50 blocked of 129)** had 40 steps answered
by another INFO than the plan's. 25 were Dead filters (4 of them also a creature victim the plan
gave no cell): the runner's `dead` seam ran killnpc 3 s after the cell
change, before the victim was puppeted, and "gone from the probe" passed as a kill, so every Dead
filter after it read 0; 2 more were speaker seams (ModDisposition) run before the speaker was
there. The seam now waits for the victim (or the speaker) and holds only on the client's own
GetDeadCount (`killCountOf`). The planner's share, fixed in quest-plans.mjs:
- a stage whose OWN journal makes an earlier line answer a later step is another branch (Yngling
  10/20, Zainsubani 31-34, Curio 50/60/65, Dunirai 10/110), like a seam's;
- of two choice openers, the one no earlier line answers first wins (A2_6_Incarnate 15); an earlier
  line wanting none of an item is stopped by giving it (Caius and the Progress of Truth);
- a choice line filtering on the same value earlier in the topic answers first (B7 Dratha 5,
  Aryon 50: the character's sex), so that stage is passed over;
- the speaker must fit every line of the choice chain (A2_1 20: the opener was Zabamund's);
- disposition is judged against the character's real start (Uupse Fyr, Arobar, Addammus: 45);
- a `dead` seam names where a creature victim stands and how many must die (Hunger, three cave
  rats, Dagoth Hlevul, Fyr's stalkers); a speaker with no such local never answers a Local filter,
  and a local its script recomputes from GameHour (sleeperOn) is `unsupported`.
No block was a product bug on this evidence; the next run with the waiting seam tells a Dead filter
that still reads 0 after `killCountOf` reached the count apart (that would be one).

Also (OT3-871): a played line's `"npc"->PositionCell` and a script move gated by GetJournalIndex
send the later steps to the new spot (Mehra Milo to the holding cells; vivecArenaScript puts Bolvyn
in the Arena Pit at B5_VenimHort 30). A kill step carries `pcCell` when its script writes the stage
only in a cell (bolvynScript's `GetPCCell "Vivec, Arena" == 0` branch writes RedoranMurdered) and
`follower` when only a following NPC's script writes it (ulyneFollow, FG_Vas 70): the runner checks
the cell and fetches the follower beside it before the kill.

**The 8f7a1778 runs (OT3-881)** blocked 12 kill plans in solo and pair alike on the dead seam
("GetDeadCount <npc> reached n", 30 s), plus fg_vas 70 and b5_venimhort 50 on their kill steps.
None was the product's: the runner killed with `killnpc:`, which kills THIS client's copy of the
victim. Every NPC is the sim peer's and that copy is a puppet, so the death never reached the peer
(s40 pins that a client kill of a peer-owned NPC reaches nobody): no ActorDeath, no kill credit,
no WorldKillCount. The seam "held" only where the local corpse stayed down long enough for the
client engine's own death counter to read 1 (a calm victim: the peer sends no bars while they do
not change). A hostile victim fought back, its bars streamed, and the client stood it up ("actor
dovres verethi alive on its holder (hp 104.0), dead here: stood up"). And the scripts that run on
the peer (ulyneFollow's GetDeadCount, bolvynScript's OnDeath) never saw a death. The seam and the
kill step now kill the way a player does: `hitn:` blows at the nearest living body, which
combat.lua relays to the peer (a test hit rides the relay under `[limits] harness`). The peer kills
its own body and credits this character as the hitter, and the seam holds on the WorldKillCount
that comes back (`_qmrun.mjs` killHit/afterHit). The kills the earlier runs passed were not real
either; the next run says which kill plans still block when the peer really kills.

**The 8f7a1778 runs (OT3-882)** blocked 8 plans on "answered by INFO a, the plan wants b". The
planner's share, fixed in quest-plans.mjs:
- `Journal` only raises the index (Gilvas Barelo writes A2_4_MiloGone 50 then 49: the character is
  at 50); a line that wrote a later stage passes the stages up to it;
- disposition is the engine's derived one: the faction term (FACT reactions, fDispFaction* GMSTs),
  PCRaiseRank/PCJoinFaction, and a played line's ModDisposition/SetDisposition (Sul-Matuul's
  PCRaiseRank makes Sakiran 54: her disposition-50 Needle line answers; A2_6_Incarnate 20);
- the greeting runs before a topic: its result (Dratha's -25 to a man: her disposition-0 line, not
  the 40 one; B7_DrathaHort 30), and a greeting that opens a choice or says Goodbye makes the topic
  unaskable unless a seam stops it (Divayth Fyr's Dwemer-piece greeting: stage 15 is its choice 1,
  A2_3_CorprusCure); TalkedToPC is judged (0 through the first conversation with that NPC);
- an INFO an earlier one with the same filters or fewer always answers before is never planned
  for that speaker (Duldrar Saren's low-rank Temple greetings before the high-rank one:
  A2_4_MiloPrisonSafe 100 now goes through the Grand Inquisitor's "proper authorization").
Not the planner: A1_SleepersAwake needs night (sleeperScript recomputes sleeperOn from GameHour;
planned unplayable); A2_3_CorprusSafe, FG_DebtOrc (solo) and B6_UlesHort (solo) had their planned
disposition seam (ModDisposition on Uupse Fyr, Nar gro-Shagramph, Nevena Ules) not hold at the
pick, while the same plans played for A in the pair run (OT3-883). The seam runs as a dialogue
result with no conversation open, which nothing records (no ScriptNote: "@dialogue" scope; no
conversation end to diff), so the holder's next shared base (actors.lua MP_ActorDisposition:
base + our modifier) wrote over it whenever one landed between the seam and the pick -- a race,
hence solo/pair differences. The same overwrite hit a real line's ModDisposition inside a
conversation still open. Now a change this client made since its last write is folded into the
character's modifier before a new base is applied (actors.lua unrecordedDrift), and an "answered
by" block carries the disposition the filter read.

**The 8f7a1778+2d2a7e16 runs (OT3-884)**, the kill plans through the peer (14 plans, 5 blocked in
solo and pair alike). None was a product bug:
- fg_vas 70 read 80: ulyneFollow writes 70 and ForceGreetings, and Ulyne's greeting ("journal < 80,
  Daris dead") writes 80 on the spot, as in the game. A kill step whose script ForceGreetings now
  carries `forceGreets`, the greeting step after it `forced` (passed once the journal reads its
  stage: `stepPassed`), and the kill step waits for its stage or a later one.
- fg_alofsfarm 30: Alof was "disabled for this character" because the plan's own stage-15 seam
  had killed him (Eydis's "Alof is dead" branch), then asked him for 30. A talk step's speaker the
  path killed answers nothing; the stage that killed it is another branch when the path without
  it plays the stage the death skipped (also tt_diseasecarrier 40, mt_db_contact 60, bm_wildhunt 49;
  hr_honorchallenge drops its 80, Ondres's greeting after a kill: that stage wants him beaten, not dead).
- fg_rathunt 100: one cave rat stands in Drarayne Thelas' house and two in her storage. A `dead`
  seam over n > 1 bodies carries `spots` (every placed body), and the runner kills cell by cell
  (`killSpots`; also mv_strayedpilgrim, hr_mudcrabnest, eb_pest).
- a1_sleepers_neldris 1: the dead seam killed Dagoth Hlevul, and Hlevul killed the fresh level-1
  character too; the server respawned it in Seyda Neen (player.death, respawn.sent -2,-9), so solo
  ran its next line on a shrine door it no longer stood near ("no ref of door_cavern_doors10") and
  pair waited for Neldris at 6,-7 standing in Seyda Neen (adhoc pair run, 15:03:49). A death since
  the seams (`deathsOf` in the server log) is logged as a seam and the trip made again.
- b3_zainabbride 22: the plan of that head played stage 22 again after the line that writes 22 and
  20; OT3-882's "Journal only raises" planner has no such step.

**The fb598a53 runs (OT3-889)**: four new blocks, each in one mode only. Three were a fresh
level-1 character killed by a cell's hostiles (vanilla Fight 90-100) where OT3-884 did not look,
since it counted deaths only around the talk step's own trip. The respawn put the character in
Seyda Neen (`-2,-9`, whose plan via is `chargen_ship_trapdoor`, the door every failing line ran
through):
- fg_telasero 75 (pair): Telasero's dreamers killed A after step 70, so the Enable and fetch of
  Sondaale ran in Seyda Neen and she was "not seen". B's Sondaale lay dead ("no-npc").
- b2_ahemmusasafe 25 (pair): the antechamber's witches and golden saint. A died as Hlireni's
  window opened ("closed-again": a dead player's client tears the window down). B died after
  step 20 and again on its way back. The solo row logged two DIED seams.
- b6_omanihort 50 (pair A): Navil Ienith (Fight 100) in Dren's villa. A struck 12 blows from
  Seyda Neen ("no victim", killCountOf unset, probe row gone, not one CombatHit on the peer). B
  killed Orvas Dren normally after it.
Now a death since the last step is a seam (`DIED ... since the last step`), and the step travels
from where the respawn put the character. A block in a step the character died in starts with
`_qmrun.mjs diedNote`. The kill stops striking once the character died and visits the spot again,
once. The talk travels again after a death at it, twice at most. A speaker whose only body lies
dead is blocked as such. The fourth block, a2_4_milo_hola_go 1 (solo), had the sim peer's Blatta
Hateria about 240 u below the deck the ESM places her on (z -154 for 86, in the harbour under her
ship). The first snap landed on the deck, and the warp beside her body fell to the seabed. A
speaker drawn on another floor than its placed spot (`offSpot`, more than 150 u) is now fetched
back to that spot as a seam. Why she was there is OT3-890. None of the four was the
OT3-875 rooms change: `mpTestHit` and the probe are client-side, Ebonheart is exterior (room 0),
and the other three were in one shared room.

**Blatta Hateria again on f8a771dc (OT3-903)**: the peer had OT3-890's placeheal, and she was still
drawn at z -147/-154 on every approach. The probe's z is the client's copy, and an NPC copy 228 u
straight under its holder's pose was never snapped back: puppet.lua's far-gap snap measured the
flat distance (4 u), and the 3D distance snap starts at 256 u. Now the far gap is 3D
(`interp.lua farGap`), and a puppet's probe row carries its holder's z (`hz`). A failed approach
says `[puppet holder z N]`, and the FETCH seam says `its holder's at z N`. When the two z values
differ, only the client's copy left the floor. When they match, the peer's body is down there too.

**After 1716f98d (OT3-903, 2026-11-28)**: the two solo runs on the 1716f98d code (64a381c7,
8fcd3763) played a2_4_milo_hola_go with no failed approach, so neither printed a holder z, and a
passing s710 keeps no peer log: the first drop is still unexplained. From the code, a body at
-147/-154 sits at swim depth under the deck, under the foundation's solid top at -20.5. A fall from
the deck cannot get there. A move can: the grant snapshot (the holder's 5 s ActorSnapshot can fold a
fall into the cell doc before placeheal's second check, and every later grant put her back in the
sea), the dialogue face-turn (an onGround trace), a relayed scripted move or cell change, or a
puppet snap. The grant no longer restores a pose under a placed NPC's spot: `the grant snapshot of
<cell> has it at (...), N under its spot -> put on its spot (...) instead`. The peer names every
mp move of a content NPC on the holder, and the `fell off its spot` line ends with the last one
(`last mp move: grant 0.4s ago, z 74 -> -154`, or `no mp move in the last 120s: it fell`). A
face-turn that drops the body says `the dialogue face-turn (onGround) dropped it from z A to B`, and
a snap or scripted move onto a target under the spot says `a <source> move puts it under its own
spot`. After every plan, s710 prints these lines and the client's `off its holder's floor` snaps
as `(OT3-903 peer: ...)` and `(OT3-903 qm-aN: ...)`, on a pass too (`_qmrun.mjs dropLines`).

**The f8a771dc runs (OT3-909)**: solo b6_uleshort 50 and pair b6_omanihort 50 died twice at the
`dead` seam on "orvas dren druglord" in Dren's villa ("died after 1 blow(s)" counts the character's
own blows). Not a peer fault: Navil Ienith (Fight 100, wild viperblade with a 1-20 poison) and
Galos Farethi (level 28, daedric katana, chop up to 44 before strength) each hit about as hard as or
harder than a level-1 maximum of 35, faster than the 1 s keep-alive. After a death in a dead seam
the runner now raises the maximum to `TOUGH_HP` (215) with the toughen ladder from where the
respawn stands, before it travels again (`_qmrun.mjs toughenSteps`, a `TOUGHENED` seam on the row).
A kill step's retry after a death is toughened the same way (audit 2026-11-27).

**The fb598a53 runs (OT3-888)**: four plans failed in solo and pair alike. None was a product bug:
- a1_sleepersawake 1: Dralas Gilu's sleeper greeting wants sleeperOn 1, which sleeperScript writes
  from GameHour (0 between 6 and 18), and the run talked at the morning start, so "Greeting 9"'s
  NoLore line answered. The plan was already marked unplayable. A local that the speaker's script
  sets from the hour alone is now an `hour` seam (quest-plans `clockValueAt`/`clockHourFor`: the
  script's GameHour tests run for each hour, its other tests read false). The runner rests this
  character's clock to that hour (`rest:`). s710 runs with `[rules] restSky = "personal"`, because
  the shared sky lets only whole days of a rest offset reach the client. A local that follows its
  own last value (rolfScript's rolftime) is still judged as a plain local. At night sleeperScript
  ForceGreetings within 150 u, so a greeting step whose speaker's script ForceGreetings is
  `forced`: its result can run before our Activate, and the step passes once the journal reads the
  stage.
- b4_killwarlovers 41: the plan showed the robe (35), and then Han-Ammu's "journal >= 35" line
  answered the give-the-robe line (41). Without 35, the planner's retry took 40 (give it, below
  disposition 90). That stage is >= 35 too, so the retry still had the shadow and the planner gave
  up. Now the stage the retry takes instead, when it casts the same shadow, is another branch too.
  The retry is dropped if the extra exclusions add a hook. The plan is now 5, 10, 41 (disposition
  90), 50, as it was on 8f7a1778.
- a2_4_miloprisonsafe 100: "proper authorization": goodbye-only, in solo and pair. The Grand
  Inquisitor gives one greeting while TalkedToPC is 0, and that greeting names the topic. Every
  later greeting is SetFight 100 and Goodbye. So the topic can be asked only in the first
  conversation, and the run's talk was not the first. The logs do not say what spent it: in
  solo, a Dialogue window with him was already open before our Activate. The step is now
  `firstTalk`: the runner teaches the topic before the talk when it is not known, and never asks
  again in a second conversation. A goodbye-only answer names the greeting INFO that opened the
  conversation, so the next run tells "the first conversation was spent" apart from "a filter".
- fg_sanit: nothing in the three masters writes FG_Sanit (Hrundi's Dagoth Velos errand: two
  stages, no line, script or death sets either). This is cut content. Such a plan is `orphan`, and
  the runner reports `orphan`, not `no-path` (17 journals on the retail masters).

**The 2771453d runs (OT3-891)**: two main-quest plans blocked in solo and pair alike. Neither was
a product bug:
- a1_sleepersawake 5: the move to Caius's house never ran. The line went to a ref the mwscript:
  hook cannot find ("mpTestRunScript: no ref of ..."). Pair stood in 0,-7, whose via was
  `prisonmarker`: a DOOR record the engine hides and leaves out of every Lua object list
  (`isHiddenMarker`: prisonmarker, divinemarker, templemarker, northmarker). The planner skips them
  now (3 cells changed: 0,-7, 1,-13 and the Royal Palace courtyard). Solo stood in 0,-8 (the door
  back from Dralas Gilu's house opens there), which has no via, and took the probe's `mudcrab`: a
  leveled spawn (`@0xb7`, no content file). The runner now takes the via of a neighbouring exterior
  cell (the hook searches the 3x3), else only a content actor (`_qmrun.mjs viaFor`). The block said
  "console: " because the console was read before the line was sent; it is read after the wait now.
- a2_4_miloprisonsafe 100: the "greeting INFO" of the solo row (1282210422208319210) and of pair B
  (25898138414280219) are Attack voice lines (topic `attack`, no speaker), said after the greeting:
  the report's `info` is the last INFO heard. Pair A's, 1357629128158639483, is the Grand
  Inquisitor's TalkedToPC 1 greeting (Goodbye, SetFight 100), so his first conversation was spent
  before ours. In solo and pair A a Dialogue window with him, the lock granted, was already up
  before our Activate, and the runner closed it, spending that first conversation. He has no script
  and no script names him, so what opened it is unknown (OT3-896). Not a filter: his TalkedToPC 0
  lines come first in Greeting 1, and Greeting 0's Temple line for an Ordinator's uniform wants
  WearingOrdinatorUni, which only OnPCEquip sets (the item seams `give:` the armour, unworn).
  Now a `firstTalk` step takes a conversation with its speaker already open as the talk
  (`adoptOpenTalk`), and a block names the first response that is not a voice bark
  (`greetingInfo`).
- OT3-896, what opened it: vanilla data, not the product. The engine's greeting
  (`mwmechanics/actors.cpp updateGreetingState`, run on the player's own client, never on the sim
  peer) says the NPC's "Hello" voice line when the player comes within Hello x
  iGreetDistanceMultiplier of it, and `DialogueManager::say` runs that line's result. Several Hello
  lines are `ForceGreeting` with a `TalkedToPC == 0` filter, so the conversation opens by itself on
  the first approach: 247923152300814562 (male Dunmer) and 48066753191184303 (female Dunmer) in
  Ministry of Truth, Hall of Processing, the Grand Inquisitor among them; Hlireni Indavel's own
  (25270130051054127635) and the other Ald Daedroth witches'; Duldrar Saren; the Kogoruhn ash
  creatures; the Ordinators and one Dunmer line in Ald Daedroth. Morrowind does the same. The
  client then takes the dialogue lock as forced (`player.lua` UiModeChanged -> `mpDialogueForced`
  -> `quests.onDialogueForced`), which is the granted lock the runner saw. The window opened while
  the runner stood beside him for its item and disposition seams. It happens on most runs: both
  358f964e rows adopted it. The sleepers' windows before the Activate (Dralas Gilu, Neldris Llervu)
  are sleeperScript's own ForceGreeting within 150 u at night (OT3-888).
  The planner now marks such a step `helloGreets: <INFO id>`: the first talk with a speaker whose
  first fitting Hello line is a TalkedToPC 0 ForceGreeting (in its cell). A greeting step it plays
  is also `forced`. talkTo takes that window as the talk, whatever the step (before, only a
  `firstTalk` step did, and Hlireni Indavel's stage-20 window was closed). The 3 plans that have one
  are a2_4_miloprisonsafe (Grand Inquisitor), b2_ahemmusasafe 20 (Hlireni Indavel) and ms_ragruzgob
  (Ra'Gruzgob). A pair row now prints B's reason too (`B why:`). On 358f964e,
  a2_4_miloprisonsafe's `B=blocked@100` had no reason anywhere in the log.
- OT3-935, pair B still blocked a2_4_miloprisonsafe at 100 on 358f964e and f8a771dc: B adopted the
  window his Hello line opened, and it offered nothing ("offered []", not Goodbye). This was the
  runner, not one character's conversation reaching the other. The Hello line has a
  `TalkedToPC == 0` filter and runs on B's own engine, so B's copy of him had not been talked to.
  A's answer (30608182281366221362) sets no Fight. The dialogue window builds its topic list only
  when it opens and after an answer (`mwgui/dialogue.cpp` setPtr -> updateTopics), and
  `DialogueManager::addTopic` does not touch a window that is already open. The plan's topic was
  taught in his cell, after the arrival and the item and disposition seams. A known "proper
  authorization" is always listed, because its fallback line has no filter. So B's window opened
  before the teach. B walks into a cell the peer already holds around A, with him there at once,
  so B's Hello comes before its teach, while A's came after its own. `teachBeforeTrip`: the topic
  of a `firstTalk` or `helloGreets` step is now taught before the trip to the speaker, so a
  window that opens on arrival lists it. A teach made in the speaker's cell while the window is
  already open is named on the block ("after its window had opened").

**The f8a771dc runs (OT3-911)**: two talks failed because the character no longer stood where it
had arrived:
- a1_sleepers_neldris 1 (solo): the dead seam's trip killed Dagoth Hlevul in Assemanu's shrine,
  and the character fell there too (no KEPT ALIVE refill on the row: one blow from full). Its
  `player.death` reached the server log only after the trip on to Neldris Llervu (6,-7) and
  `bringNpc` had seen her. The server takes a client's PlayerDeath only once the peer's bars read 0
  (`state.death_unconfirmed`, then the 5 s resend), so the log lags the death by seconds. The
  respawn put the character in Seyda Neen during the journal seam, and the talk waited 60 s there
  for "sees neldris llervu". No death retry fired: OT3-889 counts from before the travel, OT3-898
  from the conversation's start, and the death was logged between the two.
- fg_telasero 75 (pair A): Telasero's dreamers (Fight 90) killed the character once in the step
  (the travel loop went back) and killed Sondaale, the escort, around it. The talk said "no-npc"
  (questbot `findNpc`: no living body of hers nearby), not why. The game's hostiles, as in OT3-898.
Now a talk that fails with the character away from the step's cell (`awayFrom`), after a death
since it arrived, or with its speaker lost ("no-npc", never seen) travels back to the speaker and
talks once more (`backToSpeaker`), logged as a `BACK to <npc>` seam. It waits up to
`DEATH_LOG_MS` for a death the server has not logged yet. `bringNpc` there sees the speaker,
enables or fetches it, or blocks with "lies dead", headed by the cause. A character already away
before the talk goes back before it instead of waiting 60 s.

**The f8a771dc pair runs (OT3-933)**: 12 B rows blocked on A's kill one step ahead (and the same
rows on 358f964e, 2771453d and fb598a53): 11 `dead` seams timed out after 60 s "seen standing"
(Dagoth Hlevul, Nerer Beneran, Daldur Sarys, Burub gra-Bamog, Sevilo Othan, the cave rats, Alynu
Aralen, Dovres Verethi, Rels Tenim, Zallay Subaddamael, Calvario) and fg_vas's kill step found
Daris Adram "lies dead". Not a product bug: these hostile-by-default kill targets die in the
SHARED world (phase/fork.ts OT3-270). The killer keeps them dead with its own `dead` fact, and for
everyone else the body is a `reset` death, forgotten after `UNIQUE_RESET_HOURS` (2 game hours,
about 4 real minutes at timescale 30) and stood up by the holder at the next cell entry (the
server reads deaths when it sends a cell). s489's B waits for the same reset. Now a victim the
character did not kill, lying dead where the seam or the step stands, is waited for by the game
clock (`_qmrun.mjs sharedReset`), with a trip out to the retail start and back once it is due (twice
at most, `RESET_REAL_MS` real-time cap), logged as a `WAITED for the shared reset` seam. One that
still lies dead after that blocks with "did not stand again after the 2 h shared reset".

**Pair B a1_6_addhiranirrinformant 5 on f8a771dc (OT3-934)**: Adaves Therayn walked down the
waistworks ramp, and four Activates measured her 224 to 246 u away ("too-far"). B never moved: the
probe row, which lags a walking NPC, drew her 157 u away, inside moveNear's 160 u reach. Now after
a too-far Activate the next approach aims at the body the Activate measured (the report's `npcAt`,
`_qmrun.mjs aimAt`) within a tighter reach (`retryReach`: 160, 96, then 80).

**Pair fg_telasero, blocked on every pair run (OT3-936)**: fb598a53 and 2771453d A@75, 358f964e
A@100 B@75, f8a771dc A@75 B@100. A's talk said "no-npc" (no living Sondaale of Shimmerene after the
step-75 trip back). B's Hrundi answered 1928280813149921891 (Dead "sondaale of shimmerene" >= 1, no
journal filter, FG_Telasero 110) over the reward line. The runner keeps its own character alive
(OT3-892) but never fights, so Telasero's dreamers (`dreamer`, `dreamer_f_01`, `dreamer_02` in the
lower level, Fight 90) lived on and killed the escort (Fight 30) around it. Vanilla fails the
contract the same way, and a human clears the route first. So the escort is kept alive the way the
character is, under the same switch:
- The planner marks `escort: true` on every talk step of an escort: the owner of a follow script
  (`GetCurrentAiPackage == 3`: sondaaleFollow, ulyneFollow), or a speaker that a line of the plan's
  own path sends `AiFollow` / `AiEscort` with the player (`markEscorts`). On the retail masters that
  is 56 plans, among them fg_telasero 30/50/75, fg_vas, the mv_* traders, the il_rescue* and
  hr_* rescues, and mg_escortscholar*.
- Before such a talk, after the arrival and the step's seams, s710 kills the living hostiles that the
  probe lists around the escort (Fight >= 80, not far, never an actor the plan needs, nearest to
  the escort first, at most `CLEAR_MAX`), through the holder with the kill seams' `hitn:` blows
  (`killThroughHolder`). It logs them as a `CLEARED around the escort ...` seam (`_qmrun.mjs
  hostilesAround`, `clearedNote`). A kill that fails is named on the seam and does not block.
- `QUEST_KEEPALIVE=0` turns this off too, and the escort then dies as it would beside a player who
  does not fight.

**Pair totals (OT3-645, audit 2026-11-27)**: a pair run's totals counted A's verdicts only
(f8a771dc pair: "seams 126, blocked 2" while 15 rows had B blocked). The JSON now carries
`totalsB` beside `totals`, and the `MATRIX TOTALS` line prints `B {...}` (`_qmrun.mjs matrixTotals`).

### The full matrix, in slices (OT3-645)

Every run up to f8a771dc used `QUEST_FILTER='^(a1_|a2_|b[1-8]_|c3_|fg_|ee_)'` (129 of the 772
plans, quests only) with script classes off. The acceptance wants all plans (Morrowind, Tribunal,
Bloodmoon; quests, rank-ups and readmissions), script classes off and on, both totals in
docs/GATE-EVIDENCE-V2.md, and a ticket per `blocked` row. All 772 overrun one
`QUEST_BUDGET_MIN=720` run, so the matrix runs in named slices. `QUEST_PRESET=<name>` selects
one (`_qmrun.mjs PRESETS`), and `QUEST_FILTER` still narrows it. A plan's slice comes from its
kind, its expansion (`ms_*` is both Morrowind's and Tribunal's) and its id prefix. Any quest that
none of the named lines claims belongs to `misc`, so a new id can never fall out of the matrix.
`qm-runner.test.ts` pins that every retail plan is in exactly one slice, with the counts below.

| preset | holds | plans | with steps | steps | solo (est.) | pair (est.) |
|---|---|---|---|---|---|---|
| `main` | Morrowind main quest (`a*_`, `b*_`, `c*_`, `cx_`) | 104 | 104 | 273 | 1.3 h | 2.6 h |
| `guilds` | Fighters, Mages and Thieves Guild, Morag Tong (`fg_ mg_ tg_ mt_`), plus the 7 rank-ups and 7 readmissions | 160 | 156 | 416 | 2.0 h | 4.0 h |
| `houses` | Great Houses Hlaalu, Redoran and Telvanni, and the Temple (`hh_ hr_ ht_ tt_`) | 133 | 130 | 450 | 2.0 h | 4.0 h |
| `imperial` | Imperial Cult, Legion, East Empire Company, Blades (`ic*_ il_ eb_ blades_`) | 144 | 139 | 294 | 1.5 h | 3.1 h |
| `tribunal` | every Tribunal quest (`tr_*`, Tribunal's `ms_*`, `merc_*`) | 59 | 57 | 264 | 1.1 h | 2.2 h |
| `bloodmoon` | every Bloodmoon quest (`bm_*`, `co_*`) | 67 | 67 | 395 | 1.6 h | 3.1 h |
| `misc` | every other Morrowind quest (`ms_ mv_ town_ va_ da_ rules_ ...`) | 105 | 102 | 381 | 1.7 h | 3.3 h |
| **all** | | **772** | **755** | **2473** | **11.2 h** | **22.4 h** |

CX_BackPath (the Wraithguard back path) was in `misc` until OT3-438's coverage audit (2026-11-30):
`main` read `c\d_` only. The per-slice step counts above are from that day's plans.

**The audit's Phase 1 set (OT3-438)**: `QUEST_FILTER=phase1` (`_qmrun.mjs NAMED_FILTERS`) selects the
main slice, the whole Fighters Guild line and the first contract of every other faction (mg_bcshrooms,
tg_diamonds, il_widowland, ic1_marshmerrow, tt_compassion, mt_writoran, hr_mudcrabnest, ht_muck,
hh_indesp1, co_1): 146 plans, 402 steps, about 1.9 h solo and 3.8 h pair. It replaces the filter
every run up to f8a771dc used, `'^(a1_|a2_|b[1-8]_|c3_|fg_|ee_)'` (129 plans), which left out
cx_backpath, c2_sunder, c0_act_c, c0_act_c_expo, the B2 side lines b2a_kausi, b2b_dutadalk and
b2c_yenammu (`b[1-8]_` wants the underscore after the digit) and every first contract but the
Fighters Guild's, and whose `ee_` matched nothing. Any other QUEST_FILTER value is a regex on the plan id, as before.
The coverage map is docs/AUDIT-PHASE1-COVERAGE.md.

**The whole game (OT3-1030)**: `fullgame` (`_qmrun.mjs PRESET_GROUPS`) names every slice: all 772
plans the generator produces, Morrowind, Tribunal and Bloodmoon, quests, rank-ups and readmissions.
`ci/jenkins/run-quest-matrix.sh --presets fullgame` (also its default) plays them slice by slice,
solo then pair, and merges. `QUEST_PRESET=fullgame` in one s710 run selects the same plans, but a
pair run of it overruns the 720-minute budget (about 23 h). `--estimate` prints the table below from
the data before a run (`_qmestimate.mjs`; pair = `PAIR_FACTOR` x solo, the f8a771dc ratio 2.04):

| preset | plans | with steps | steps | solo (est.) | pair (est.) |
|---|---|---|---|---|---|
| `main` | 104 | 104 | 273 | 1.3 h | 2.7 h |
| `guilds` | 160 | 156 | 416 | 2.0 h | 4.1 h |
| `houses` | 133 | 130 | 450 | 2.0 h | 4.1 h |
| `imperial` | 144 | 139 | 294 | 1.5 h | 3.1 h |
| `tribunal` | 59 | 57 | 264 | 1.1 h | 2.2 h |
| `bloodmoon` | 67 | 67 | 398 | 1.6 h | 3.2 h |
| `misc` | 105 | 102 | 380 | 1.7 h | 3.4 h |
| **total** | 772 | 755 | 2475 | 11.2 h | 22.9 h |

The full-game coverage map, with the commands for the coordinator, is docs/FULLGAME-COVERAGE.md.

The estimates use `_qmrun.mjs soloSeconds`: 15 s per plan (the fresh character's join) plus 11.7 s
per step, fitted to the f8a771dc solo run (128 plans with 356 steps in 6129 s). Pair took twice as
long (12517 s). The fit comes from main-quest and Fighters Guild plans, so other lines may run
slower. Slices of 2 h or less keep a pair slice near 4 h, well under the 720-minute budget.

**One command** (`ci/jenkins/run-quest-matrix.sh`) plays every slice through s710, first solo and
then pair. Each slice is one `run-harness.sh` call (`HARNESS_LANES=1 HARNESS_RETRY=0`). The
script then merges each mode's slice JSONs into one report (`_qmmerge.mjs`, `_qmrun.mjs
mergeMatrices`): every row once, A's totals and in pair B's (`totalsB`), every slice's leaks, and
any slice that wrote no JSON or any duplicate row, by name. Run it from the pinned sweep
worktree of the baked head on a quiet machine, once with script classes off and once on:

```
cd <pinned sweep worktree>
for CLS in 0 1; do
  HARNESS_SCRIPT_CLASSES=$CLS ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 \
    bash ci/jenkins/run-quest-matrix.sh
done
cat quest-matrix/full-<head>/summary.txt quest-matrix/full-<head>-classes/summary.txt
```

- Output goes to `quest-matrix/full-<head>[-classes]/` (gitignored): `qm-<mode>-<preset>.json`,
  `.log` and `.out` per slice, `qm-<mode>-merged.json`, and `summary.txt`, which holds one line
  per mode (`MATRIX pair 772 plans: {...} B {...}; leaks 0`) for GATE-EVIDENCE-V2.
- A slice whose JSON is already there is skipped, so a stopped run resumes. `--force` reruns it.
- `--presets "main tribunal"` and `--modes solo` run part of it. `--merge-only` merges what is
  there. `--dry-run` prints the harness calls.
- The exit status is 0 only when every slice wrote its JSON and no slice leaked.

Then persuasion and message boxes in the bot, which turn some `unsupported` seams into steps.

### The fast matrix (OT3-2185 to OT3-2188): the same plans in hours, not days

The slices above give every plan a new character and a new browser: about 34 h for both modes. In the
kept f8a771dc runs a third of the time was browser starts and about half of the rest fixed waits.
`s2073-quest-matrix-fast.mjs` plays the same plans with the same steps (it calls s710's `playStep`):

- **About ten plans to a character.** `server/tools/quest-foot.mjs` reads from the game data what each plan
  changes (journal, globals, ranks, items, deaths, topics) and what each plan's lines ask for. Two plans
  that can feel each other are never on one character. A plan that moves the clock, takes a follower or
  makes a vampire is the last on its character. The 755 plans with steps fit about 140 characters.
- **Six browsers in one world**, each on its own quests, as players are; three pairs in `pair`. In a pair
  each leads one plan while it follows the other's one step behind.
- **Waits end on what the page says**, not on time. s710 keeps the times its kept runs were measured with.
- **A block in company is not a verdict.** The plan is played again by a new character, and that counts. A
  plan whose browser died is played once more. Nothing else is repeated.
- **One file per plan** (`<out>/<mode>/<plan>.json`), so a run stops at its time and the next goes on.
- After every step: nobody else's journal or purse moved. One leak fails the run.

```
cd <pinned sweep worktree>                     # npm ci --include=dev in server/ first (CLAUDE.md "Sweeps")
export ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2
bash ci/jenkins/run-quest-matrix.sh --fast --estimate                       # the hours of what is left
bash ci/jenkins/run-quest-matrix.sh --fast --merge-only                     # the reports of what is there, nothing is played
QUEST_LIMIT=12 bash ci/jenkins/run-quest-matrix.sh --fast --modes solo --minutes 20 --slices 1   # does it run at all
bash ci/jenkins/run-quest-matrix.sh --fast --model --modes solo             # the CPU model first, then all solo
bash ci/jenkins/run-quest-matrix.sh --fast --modes pair --tiers "1 2"       # never played by the matrix
bash ci/jenkins/run-quest-matrix.sh --fast --modes pair                     # the rest
```

The same command goes on where it stopped; `--slices n` stops after n slices of `--minutes` (110).
Output: `quest-matrix/fast-<head>-<renderer>[-classoff]/`, `report-<mode>.md` and `summary.txt` there. A new head is a new
folder, and so is the other renderer.

**Renderer and frame rate.** WebGPU unless `HARNESS_RENDERER=webgl2` says otherwise (also without `--fast`); the
harness image needs `WEBGPU=1` and the engine `OMW_WEBGPU=1`. Browsers start one at a time, until joined. A
software renderer stops the whole run before a plan is played (`<out>/STOPPED` says why), and so does a wrong
renderer on the first browsers. A browser that changes to another renderer later is closed and its plan played
again. Under 8 frames a second (`S2073_MIN_FPS`) at the end of three plans in a row, there is one browser (or pair)
fewer. Another browser starts only with `S2073_CLIENT_GB` (2.5 on WebGPU, assumed, not measured) to spare over 8 GB.
The report's head names the renderer, the most browsers at once, the lowest and middle frame rate and every plan
that ended under 8. A browser that leaves WebGPU while it plays gives
its plan back: the row is `webgpu`, never `blocked`, and the plan is played again alone (twice so: the class
"the browser left WebGPU there twice"). The row, the slice log and the report keep what its console said, from the
harness's own buffer: the page's `[renderer] webgpu failed` line, every `wgsl miss` with its key, the `[gpu]`
errors, the cell and position and the last 40 lines before the reload; `LEFT WEBGPU` lines at the end of the run
list them all. Three plans in a row stop the run with one line and exit 1. A page setting the WebGPU bake
has no shaders for (`S2073_PARAMS` with `&noshadow=1`; the first WebGPU run, 2026-12-22, was void for it) is
refused at the start. The verdicts of a slice's first ten plans are printed as they come, then one line for
all ten (`FIRST 10 PLANS: ...`): a void run is seen in minutes.

**Order.** Tier 1: never played by a kept matrix run, and its code changed since 2026-12-04 (the audits in
`docs/quest-audit/` that name a fix, and plans with deaths, escorts or quest scripts). Tier 2: never
played. Tier 3: played, changed since. Tier 4: the rest. Inside a tier, plans sorted by place.

**A pair (OT3-2809)** is two strangers side by side, not a party: nobody is invited, so party credit and a party's
shared view of the world are not played here, and the other's journal must stay still. Its order is its own, what
only two can break first (`_qmfast.mjs` `PAIR_BLOCKS`): one body for two, people who come along, deaths of one's own,
things that happen once, scripts, things to carry, talk; last what the same folder's solo run says stopped alone.
Plain talk fills up the bundles before it, because a browser start costs more than five such plans. It can be cut at
any minute; `--tiers` still says which plans. While one plays a step the other waits: at its next speaker, or in
Seyda Neen when that step begins with a fight, a stage or a greeting said once, and it is kept alive there. A body
that is everybody's stands up for the one a step behind, whose quest wants it (finding 1470: 8 s are given, then the
step itself waits; `ROSE` on the second's row says the server did it); 245 s only where the death begins the quest. A leak has the
server's lines in its file. `Journal entries to look at` in the report are entries nobody is known to have written.

**A party (`--modes party`, OT3-2809)** is two friends in one party. The first plays each step, the friend goes along, and a
stage the server credits to the friend is not played again (`CREDITED 40 by ...` on their row). What the server leaves to each
character (an answer, a pick, a journey, a dream, a death that begins a quest) the friend plays afterwards, and the first goes
home meanwhile: beside each other both would see the leader's world. A death both have a share in is not asked for again
(`SHARED`), and what the harness itself had put into the first's hands for a credited step the friend is given too. Both see the
world of who leads the party, so that one begins a plan that starts with a death or needs another quest's stage. Before a blow
or a talk the leader waits up to 25 s for the friend to come through the same door: who is still outside has no share in it
(finding 693). Where a step wants several of a kind, both pages' own counts are told, `KILLS <plan> <record> A 3 B 3 of 3`;
`WAS COUNTED SHORT` stops the plan, `not shared` means that the friend has theirs still to fight.
`FIRST 10 PLANS` says how many stages were credited; with none the run halts, for then it is no party. Money is not
compared here (a helper is paid as well).

**What `leaks` compares**: the journals of both, and for two strangers the money of a step. Not bodies, doors, locks, hidden people or
things lying about. `HARNESS_KEEP_SERVER_LOG=1` keeps the server's log for that.

**Script classes** are on, as players have them, unless `HARNESS_SCRIPT_CLASSES=0`; a folder holds one setting.

**The other endings (`--endings`, OT3-2308).** One character plays one way through a quest. A stage only another
way reaches gets a plan and a character of its own (`hh_bankfraud+100`), played from the quest's start with no
hook on its journal: 372 plans more, tier 5, after the rest. Off unless asked for.

**The ways read by hand (`--hand`, OT3-3418).** 22 plans the planner does not find (`server/tools/quest-handplans.mjs`), alone and in a folder of
their own. `needs` (a woman, a bribe) is for the model: the browser runner blocks those five and says so. `bounty` is the price on the head a
line asks for, `reach.cast` a spell put on the owner of a script.

**What a step may ask of the runner:** `before` (lines asked first in the same talk), `leave` (the answer that
puts a menu off, given before goodbye), `spots` (a speaker a script puts at one of several places), `bring` (a
victim a script brings), `clothes`, `again` (a line behind a random number is asked again). A menu left open
(finding 436) opens in place of the greeting, and the talk goes on from there.

Since 2026-12-23 the plan also names what a script reads, and the runner does that instead of writing the result
(the model has played all of it, no browser yet):

| in the plan | what the runner does | example |
|---|---|---|
| `worn` | puts the thing on; its own script sets the value | the gloves of tg_ss_generosity1 |
| `put` | moves the thing into the chest the script watches | mg_sabotage 100 |
| `item` with `use` | uses it from the pack | |
| `soul` | adds a filled gem | |
| `spell` | `AddSpell` for a script that asks for one | bm_skaalattack 50 |
| `hour`, with `shows` before the search | sets the character's clock; the speaker is only out then | co_13a 20 |
| `days` | rests that many days with the script running | the strongholds |
| `talk`, with `leave` | a line of somebody else first, then out of the cell and back | ms_summoner 1 |
| `falls` | kills each as often as its script makes it stand up | co_10 30 |
| `then`, `oneOf` | the second victim the first one's script calls in; either end of a contract is right | the Morag Tong writs |
| `follows`, `beside` | brings the companion the line asks for | mv_recoverwidowmaker |
| `laid` | activates a body that lies there from the start | |
| `sameInfo` | another line with the same result is right: `OTHER LINE, same result` on the row | mt_writnavil 100 |

A line that makes the speaker attack or leave is an ending of its own. A speaker behind no door, or hostile from
the start, is the last choice. A stage only a dying speaker's line gives is `not reachable in OpenMW either`.

**Faults of the run, not of the quest.** A step in which the server's event loop stood still over 2 s
(`server.loop_stalled`), a character that could not be moved and a browser that stopped answering are `runner:` rows
and are played again by a new character. A move runs its line on something in the cell that is switched on for this
character, on the next one after 10 s, and goes out by a load door when nothing takes it. A character that has
played starts its next plan without a bounty. A death must still be counted 2.5 s later (`FELL BACK` if not).

**Time.** `--estimate` uses assumed step times until ten plans were played in that folder, then their own
pace. A pair takes 2.7 h at the solo pace of fa9f1157 (242 browser starts), and no pair has been measured. The starts set
the pace: one at a time, about 35 s each. The first whole solo run on WebGPU (fa9f1157, 2026-12-23, 755 plans)
took 2 h 8 min from start to end. Not in the estimate: plans played again alone.

**The report** sorts every plan:

| class | meaning |
|---|---|
| defect | a new character was stopped, alone. The last server lines are under it. Read these first |
| company | stopped after other plans, passed alone: `quest-foot.mjs` missed a clash, or the server did |
| runner | the browser, the machine or the runner failed twice |
| plan | the plan's fault: without an engine the same step stops at the same line, so the original game answers so too |
| original | nothing in the game data sets a stage (17 plans) |
| open | not finished |

**What the fast matrix cannot show that s710 can:** a fault that needs a character with nothing else in the
journal (the plan alone is only played after a block); how a plan looks (480x270, low tier, no shadows);
frame rates; the time a plan takes. What neither shows: walking there, finding the NPC, the fight at its
real length, prices, and any stage a hook sets (`seams` in each result).

### The matrix without an engine: `server/bots/questmodel.ts` (OT3-2187)

All plans against the real server with the retail phase tables, no Docker and no GPU: about 4 minutes solo and
9 in pairs with the 347 other endings. A connection speaks the client's protocol and answers a click with the line the
retail rules give that character; a stand-in for the sim peer reports the deaths. `--model` above runs it.

```
cd server && sh tools/build-tables.sh ../play/mwdata /tmp/tables
../ci/capped.sh 4 -- npx tsx bots/questmodel.ts --data-dir ../play/mwdata --tables /tmp/tables --out /tmp/model [--real-checks]
```

- **A pass proves** that the server takes, keeps and gives back every stage, global, rank and kill of the plan
  for that character and no other (checked after each step and at a new login), and that the plan asks for
  the lines the game's rules give. `--real-checks` runs the production anti-cheat instead of the harness
  settings: a refusal there is an honest player refused.
- **It proves nothing** about the engine, the client's Lua, the game's own scripts (their stages are written as
  the plan says), walking, or fights. A pass here is never a pass of the matrix.
- 2026-12-22, 1,102 plans with steps: 1,082 pass solo and 1,078 in pairs, 12 and 16 only alone, 8 stop (1 since
  mended), nothing of another character moved. Most of the rest stop because the server pays a victim's quest items
  into the pack, where the original leaves them on the body (bm_retribution 100, ms_apologies 110).
- Of the 128 plans of f8a771dc solo, model and browser agreed on 123. Three stopped only in the browser, in
  a fight or a script; two stopped only in the model.

## The original plan (kept for the reasoning)


Goal: one runner scenario that takes a generated plan per quest and plays its dialogue path
with the helper, alone and with a second player one stage behind, and prints a matrix of
quests against verdicts. Built as "The matrix" above.

**Inputs** (read at generation time from the operator's own data; nothing copied into the repo):

- The quest-solvability tool's output (`quests.json`, written by `solv.mjs` in the audit
  scratchpad, outside the repo). Shape: `{ rules, quests: [{ id, exp, line, stages, itemDeps,
  stageList: [{ i, fin?, setters: [{ src, rules, off, on, ids }] }], off, on, blockersOff,
  blockersOn }] }`. `src` is `info:<topic id>:<info id>` for a dialogue result or
  `script:<script id>` for a script; `rules` classes the setter (R01 = set by a dialogue result
  only), `off`/`on` are its verdicts with script classes off and on.
- `server/tools/scan-quests.mjs` `load()`: for each INFO its speaker (`actor`, or the race,
  class, faction and cell filters), its conditions (`conds`: journal, item, dead, choice,
  globals, locals, PC stats) and its result script; plus where each NPC is placed.

**Generation** (a Node tool beside `scan-quests.mjs`, output to a temp dir like `realTables()`):

1. Pick the quests whose every stage has an `info:` setter. Start with those whose setters
   are all R01 and `ok` in both columns: they need nothing but talking.
2. For each stage, in journal order, resolve one setter into a step:
   `{ cell, npc, topic, choices: [n...], expectInfo, expectStage, seams: [...] }`.
   - speaker: the INFO's `actor`; without one, any placed NPC that satisfies its filters;
   - `choices`: when the INFO has a Choice condition, walk back to the INFO of the same topic
     whose result opens that choice, and emit pick + choose; chains repeat;
   - `seams`: every condition the bot cannot satisfy by talking becomes an explicit, logged
     seam (an item -> `give:`, a kill -> `hitn:` blows through the holder (OT3-881; `killnpc:` kills only the client's puppet), a global or a rank -> its hook). A plan
     says how much of a quest was really played.
3. Compute topic unlocks: a topic is offered only once known. The tool may scan response text
   and `AddTopic` results while generating to order the teaching responses first; it writes ids
   only into the plan.
4. Mark between steps where the next setter is a `script:` source: the runner then calls
   `changeCellAndBack` (or waits) and expects the stage without a dialogue step.

**Running** (one generic scenario, plans chosen with an environment variable):

- per step: go to the cell, `talkTo`, `pickTopic` with `expectInfo`, `choose`, wait for
  `expectStage`, `goodbye`;
- per quest: `played` (no seam), `played with seams`, or `blocked at stage N: <bot result>`
  with the report (the winning INFO id tells which filter decided);
- second pass with two clients: B replays the same plan one stage behind A at the same NPCs;
  assert A's steps never move B's journal, offered topics, items or disposition (s441's shape);
- batch quests by region so one browser boot plays many; keep it out of the default sweep (a
  soak run with its own budget), and write the matrix as JSON for the audit to diff between
  builds.

**Order of work**: (1) run s440-s442 and fix what the first run shows; (2) the generator for
R01-only quests and the solo runner; (3) seams for items and kills; (4) the two-player pass;
(5) persuasion and script message boxes in the bot, which unlocks the quests they gate.

## The Temple / Morag Tong / Ashlander pair run (OT3-1052)

The single-speaker talk/item/kill chains of these lines that s1160-s1167 do not play are the
matrix's to play, once, as a pair (solo first), on the domain filter (about 100 plans):

```
QUEST_MATRIX=1 SCENARIOS=s710 QUEST_MODE=pair \
  QUEST_FILTER='^(tt_|mt_|ms_whiteguar$|mv_(outcast|innocent)ashlanders$|b2[abc]_|town_tel_vos|(rank|readmit):(temple|morag tong)$)' \
  SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 LOG=<file> bash ci/jenkins/run-harness.sh
```

Each blocked row becomes a ticket (OT3-1052). Three gaps the matrix cannot judge are hand-written:
s1420 (the Puzzle Canal drowning puzzle), s1421 (a writ in a party whose members are more than one
stage apart) and s1422 (the Dark Brotherhood contact chain on per-character dispositions); they are
in JOURNEY.md. The run needs an engine and peer bake of the head and an idle machine (the gate rule).
