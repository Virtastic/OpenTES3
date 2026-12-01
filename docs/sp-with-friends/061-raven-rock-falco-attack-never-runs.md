# 061: Raven Rock's attack on Falco never happens with the class table off: CO_12's assassins stand idle, CO_12a stalls at 20

| | |
|---|---|
| Category | sim peer, quests (Bloodmoon: the East Empire Company at Raven Rock), dialogue-started scripts |
| Severity | medium: CO_12a ("The Assassin", Carnius's side) cannot reach 30 (no timer fallback); CO_12 ("Protect Falco", the Company's side) advances by its timer, but the attack it stages never runs, so the two assassins only die if the player attacks two NPCs who are standing still |
| Who | every player at the end of the Raven Rock line, alone or with friends; with `[sharing] scriptClasses` off (the live config) |
| Status | open (pass 25: traced, fix planned, not implemented) |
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

## Proposed fix (next pass)

Two options:

1. **The class table.** With `[sharing] scriptClasses` on, ColonyAssassin is world class: the peer runs it
   (`startscript` note) where the NPCs live, and the fights, packages, `GetTarget` and deaths are all real. This is
   the root fix for 053, 055, 056 and 061 alike. It is a live config change, "not validated for a public playtest"
   (deploy/config.playtest.example.toml), so it needs a gate run with the table on before it goes live.
2. **Order this script's lines with the table off** (the 055/056 pattern, extended):
   - the engine orders a running global script's NPC-on-NPC `StartCombat` from a client with no table
     (`globalScriptOrdersPuppet(actor)`, the target not the player or an avatar), and its `AiTravel` / `AiWander`;
   - `gen-content-table.mjs` writes `scriptFights` [script, actor, target] for the scripts dialogue results start (the
     scan above: ColonyAssassin's 10 lines);
   - `worldstate.ts` admits such an order with no conversation window for a listed line only, and also admits
     ColonyAssassin's calms (056's `dialogueCalms`) outside the window;
   - `scriptorders.lua` keeps refusing actors that are not listed.

   With a friend, the fight is the holder's and every friend sees it, as in 055.

Option 1 is the recommendation; option 2 is the fallback if the table stays off for the beta.

## Proof

None yet (open). The scan is in this file. The script text is Bloodmoon.esm `ColonyAssassin` (SCTX), read in pass 25.
