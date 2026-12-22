# 056: The Ministry of Truth's prison guards stay hostile after the Temple's pass (PrisonSafe), and four other dialogue-started calms never happen

| | |
|---|---|
| Category | sim peer, main quest (A2_4 Mehra Milo), AI settings from a client's global script |
| Severity | medium if a run confirms it: the peaceful way into the Ministry of Truth prison (Temple rank above Adept, or the Grand Inquisitor's "proper authorization") does not make three of the four guards peaceful. The player has to fight Ervas Aradil, Fadren Dalis and Favas Nilem (Fight 90) to reach Mehra Milo. The quest is not blocked |
| Who | every player on the Temple route of A2_4, every player Divayth Fyr cures (CorprusBeastSafe: the Corprusarium's seven beasts), every player who talks down Mournhold's Ordinators (fightStopOrdinators) or Bloodmoon's witches (fightStopWitches), the Colony's CO_12 (ColonyAssassin); all with `[sharing] scriptClasses` off (the live config) |
| Status | fixed, unbaked (see the commit in INDEX: engine + peer + tables). DECIDED (2026-12-01, delegated): the calm is the shared NPCs'. Read from the code and the data; the run in "How to reproduce" is still the proof |
| Ticket | OT3-1063 (pass 23, queue item 3: "the Ministry of Truth and the Nerevarine trials with friends at different stages") |

## Where

- Morrowind.esm `PrisonSafe` (a global script, client class, `dialogue-started`): started by Duldrar Saren's high-rank
  Temple greeting (INFO 13857194313057721050) or by the Grand Inquisitor's "proper authorization" (INFO
  30608182281366221362). When `GetJournalIndex A2_4_MiloPrisonSafe = 100`, it runs `"<guard>"->StopCombat`,
  `->SetFight 10` and `->SetDisposition 30` on the four guards still alive, then `StopScript PrisonSafe`.
- `openmw/apps/openmw/mwscript/aiextensions.cpp` `noteAiSettingOrder`: a SetFight on a puppet becomes an order for the
  holder only through `ordersPuppet`, which needs the class table (scriptClasses on). With it off, the change is applied
  to the talker's AI-off puppets and to nothing else.
- `server/src/core/quests.ts` `sendScriptsSync`: the peer learns a character's running global scripts at its own
  sync. PrisonSafe stops itself on its first frame, so the peer almost certainly never runs it.
- The talker's own `ActorDisposition` (the `ai` part) reaches the holder only for the NPC they are talking to:
  Duldrar Saren at most, never the other three.

## What (read from the code)

The four guards are Duldrar Saren (Fight 60, Hello 100) and Ervas Aradil, Fadren Dalis and Favas Nilem (Fight 90:
they attack on sight). In vanilla PrisonSafe makes all four peaceful, and a Temple Nerevarine walks to Milo. Here, with
the class table off, the script runs on the talker's engine only: the peer's three Fight 90 guards still attack the
player.

With the class table on, the script's orders reach the peer and set the SHARED guards to Fight 10. They are then
peaceful for everyone, a friend who never earned the pass included. That is a lesser problem, but it is a
per-character question too.

## How to reproduce (to run)

1. A: Temple rank 5 or higher (faction: seam), A2_4_MiloGone 15 with Key_Ministry_Ext (quest:, give: seams). PositionCell
   into "Ministry of Truth, Prison Keep" (or the Hall of Justice side, wherever Duldrar Saren stands), with the
   peer holding it.
2. A talks to Duldrar Saren: A2_4_MiloPrisonSafe 100 (the matrix's s710 row proves this much).
3. Check the peer's AI of Ervas Aradil, Fadren Dalis and Favas Nilem (the `ai` row the holder reports, or
   `lscript`/`mwRead` GetFight on the peer). Expected in vanilla: 10. Suspected here: 90, and they attack A.
4. B, a friend outside the Temple, follows A in. Vanilla for B alone: the guards attack. Decide what is right with
   friends.

## Proposed fix

- The narrow fix, in the same shape as finding 055: a SetFight/StopCombat from a global script that a dialogue result
  started, on a puppet, becomes an order the server admits only for lines the data has (a scanner table of
  `[script, actor, setting]` from the dialogue-started scripts' text, PrisonSafe's eight lines among them). Without a
  class table this sets the shared guards, so friends benefit from one player's pass.
- The per-character fix: the guards' calm becomes the triggering character's fact (a fork of the four guards in their
  phase, as OT3-358 does for a fight). That needs a maintainer decision on what a friend without the pass should see.

Not fixed in pass 23: the run in step 3 should confirm it first.

## Also read for queue item 3 (no defect found)

- The Nerevarine trials, two players a stage apart, are s492's (OT3-855: Sul-Matuul, Nibani Maesa, Divayth Fyr's
  cure, the Incarnate) and the s710 matrix rows. Both pass with A and B a stage apart.
- `assantusScript` (TT_MinistryHeathen, client class): "Thank you" and journal 50 when Assantus Hansar is cured. It
  runs on each client against its own journal; a friend's cure is that friend's.

## Pass 24: the class of the bug, the decision and the fix

**The class.** A retail scan (server/tools/dialogue-fights.mjs `scriptsStartedBy` + `calmLinesOf` over the three
ESMs) finds six global scripts that a dialogue result starts and that set AI on named NPCs, every one ending in
`StopScript` on its first run: PrisonSafe (4 guards), CorprusBeastSafe (7 corprus beasts, main quest A2_3: after
the cure they no longer attack), fightStopOrdinators (8 Mournhold Ordinators, Tribunal), fightStopWitches (14 of the
Glenmoril coven, Bloodmoon), ColonyAssassin (CO_12) and ShishiOdirniranFights (the Telvanni/Hlaalu sides at
Odirniran). With the class table off each ran only on the talker's client, on AI-off puppets: nothing changed on the
peer. With the table on, PrisonSafe and CorprusBeastSafe (client class, they read the journal) were already ordered
(OT3-291); the four others are world class and the peer runs them (OT3-95's startscript note).

**Decision (2026-12-01, delegated; DECISIONS-V2 "Finding 056").** A dialogue-started CALM is the shared NPCs':
the four guards are Fight 10 for everyone once a character earns the pass. Why: it is what the class-table path has
always done (an aisetting order reaches the shared actor); the friend who goes in with the Temple player walks in
peacefully with them, which is what playing the game together means; a stranger who later finds calm guards loses a
fight, never a quest; the calm persists in the cell snapshot (actors.lua SNAP_AI), as in the earner's save. A
per-character calm (a fork of every guard for each character with the pass) would need a new variant kind for AI
settings and would split the prison into copies; not worth it for a calm. HOSTILE lines are NOT shared: a SetFight
at 80 or above from such a script (ShishiOdirniranFights' Fight 90 on the rival house) would set shared NPCs on every
player for one character's rank, so it stays on the talker's puppets as before (a per-character hostility is OT3-358's
fork, the open follow-up).

**Fix.**
- Engine: `MWMP::globalScriptOrdersPuppet` (puppets.cpp): a multiplayer client with NO class table, an NPC/creature
  puppet, and a running GLOBAL script. `noteAiSettingOrder` then records the SetFight as an order too (still applied
  to the puppet), and `StopCombat` marks its combat-off note as an order (still stopped here). C++ read, not compiled.
- Tables: gen-content-table.mjs writes `dialogueCalms` [script, actor, 'fight' | 'stopcombat', value]: every
  calming line (StopCombat; SetFight under 80) of every script a dialogue result starts. 81 lines in the retail data.
- Server: worldstate.ts `dialogueCalmOf` admits such an order with the class table off only for a line the table has
  (the script, StopCombat or exactly the value the line sets) from a player in (or just out of) a conversation, and
  hands the line's actors to the peer. Any other order from a global script is refused at debug (honest clients now
  send them; the peer runs those scripts itself). The order then takes ScriptOrders' path (reach, holder, phase,
  repeats, rate, the story check).
- Peer: scriptorders.lua refuses any order carrying `actors` whose actor is not listed (now for every kind: 055's
  fight check moved up front), so a modified client cannot calm or set fighting any NPC in sight.

**Proof.** server/test/dialoguecalms.test.ts (4): the scan (a hostile Fight and the player never listed), the table
lookup, PrisonSafe's StopCombat and SetFight 10 reach the holder with the line's actors (fails on the old server), and
the refusals (no conversation, a value or script the content lacks, a fight, a dialogue result's own line).
dialoguefights, scriptorders, trust-audit, tablesstamp pass; tsc clean. Lua runner 4032 passed (2 new: an unlisted
calm refused, a listed one carried out).

**Left.** ColonyAssassin runs its lines after the dialogue closes (MenuMode return, a timer): past the conversation
window its calm is refused (low: Falco's guards). Pass 25 traced it: the calm is the least of it. The script stages
Raven Rock's attack on Falco minutes after the talk, and with the class table off none of its fights reach the peer
(finding 061, open). Vanilla's `->SetDisposition 30` on the guards is the talker's own
disposition (OT3-155), unchanged.

## Pass 24's other reads (queue items 4 and 5, no new defect)

- **Two players at one merchant on the same day (queue item 4).** The stock is one shared shop by decision OT3-640:
  the record's restocking entries come back every 24 game hours (OT3-126, only the shortfall), the rest of the
  first-seen stock on its own 72-hour timer from the sale that left it short (restockFixedStock / noteStockShort, read:
  a sale back that covers the shortfall clears the timer, nothing doubles, a dead merchant restocks nothing); the
  merchant's gold is each character's own purse (OT3-411). B, shopping after A the same day, finds what A left,
  which is the decided trade for one world. One-time pickups (OT3-165): quest items never deplete (questItems), a
  carried quest item is owed once per credited character (questloot.ts), quest-reward artifacts bind (OT3-445).
  Nothing new.
- **The Stacey Skeleton Key lead (queue item 5).** `staceyScript` OnDeath: `if ( doneKey == 0 ) AddItem
  Skeleton_key 1, set doneKey to 1` (onto his own corpse; Skeleton_key is neither a quest item nor a reward
  artifact). The worry: with the class table off the PEER runs it, so its copy's doneKey = 1 after the first kill and a
  second character's kill of Stacey would drop no key. Read: when the server forgets a storied death (the reset that
  stands Stacey up for the next character), the holder revives its actor fresh, the script's locals at 0
  (actors.lua reviveLocal, OT3-826: `mp.resurrect(obj, { fresh = true })`, luabindings resetToRecord); a puppet's
  client-run locals are reset too (OT3-833). So each kill finds doneKey 0 and drops a key. No defect. (A friend in
  the same fight may loot the key off the shared corpse first: ordinary shared loot, as for any party.)
