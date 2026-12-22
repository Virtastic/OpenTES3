# 053: Therana's skirt and the councillor books ran on the sim peer: wearing the skirt did nothing, and each book opened for its first reader only

| | |
|---|---|
| Category | sim peer, quests (House Telvanni, the Great Houses), script classes |
| Severity | medium: one of the two endings of a Telvanni quest (HT_TheranaClothes, "New Clothes") never happens; and 14 placed books (three Great Houses) open, and give their topics, to the first player who reads each copy and to nobody after that |
| Who | every player who wears Therana's skirt for her; every player after the first who clicks a copy of the Brown, Red or Yellow Book of 3E 426, and anyone who reads one from their inventory |
| Status | fixed, unbaked (0efce7263). Peer (the scanner runs at image build; the server sends the classes to clients) |
| Ticket | OT3-1063 (pass 22, from queue item 1: "Telvanni quests whose scripts run on the sim peer, played with two players") |

## Where

- `server/tools/scan-quests.mjs` `analyzeScript` / `classifyScripts`: each script gets a run class. `client` when it
  reads the player (a `player->` call, the `PC..` / `OnPC..` functions ...), `world` (the sim peer only) otherwise.
  A DECLARED local never counted as a player read (it shadows a GLOB of the same name).
- `openmw/apps/openmw/mwmp/puppets.cpp` `scriptRunsHere`: a client skips every world-class script; the peer skips
  every client-class one.

## What

Morrowind's engine sets a few locals from the player's own hands: `OnPCEquip`, `OnPCAdd`, `OnPCDrop`, `OnPCHitMe`,
`OnPCRepair`, and reads `PCSkipEquip` back. A script must declare them (`short OnPCEquip`), so the scanner took them
for ordinary locals. Four retail scripts read nothing else of the player and were classed `world`:

| Script | On | What it does in vanilla | What happened |
|---|---|---|---|
| `theranaSkirtScript` | Therana's Skirt (HT_TheranaClothes) | while you wear it, `Set "Therana".wearingClothes to 1`; her own script (client class) then force-greets: "You're wearing me skirt! How dare you wear my skirt!", Journal 70, she attacks | the skirt sits in YOUR inventory, on your engine, which skips world scripts; the peer has no such item. Therana never notices; stage 70 never comes. Only the other path (give it to the slave Ra'Zahr, stage 72) finishes the quest, although Therana's own line is "Why don't you put it on." |
| `brownBookScript` (Telvanni), `redBookScript` (Redoran), `yellowBookScript` (Hlaalu) | bk_brownbook426 (5 copies: Telvanni Council House, Tel Aruhn, Tel Branora, Tel Mora, Tel Vos), bk_redbook426 (3), bk_yellowbook426 (6) | on activation (or reading it from the inventory): `StartScript CouncilorTopics<House>` (AddTopic for each councillor), `Set doOnce to 1`, `Activate` (the book opens) | the click is forwarded to the peer, which ran the script for the first reader (topics sent to their client, book opened). The PEER's copy then held `doOnce = 1` for the whole world: every later reader's click was buffered (`RefData::activate`: the script asked for OnActivate) and never read (the script returns before it), so for them the book did not even open. Reading a copy from the inventory never ran anywhere. |

## How to reproduce (read from the code and data)

1. A and B both stand in Sadrith Mora, Telvanni Council House, Entry. A clicks the Brown Book of 3E 426: it opens,
   A's topic list gains Master Aryon, Master Neloth, Archmagister Gothren, Mistress Dratha, Mistress Therana.
2. B clicks the same book: nothing happens, ever (until the peer restarts).
3. A takes Felisa Ulessen's "new clothes" errand, travels to Tel Branora, equips the skirt in front of Therana: she does
   not react; the journal never reaches 70.

## Root cause

The declared-local rule hid the engine's own player locals. Vanilla's single player runs every script on the one
machine, so where a script runs never mattered; here a player's inventory item and a player-only read must run on that
player's client.

## Fix (0efce7263)

`analyzeScript` counts a declared `OnPCEquip` / `OnPCAdd` / `OnPCDrop` / `OnPCHitMe` / `OnPCRepair` / `PCSkipEquip`
that the script reads (or, for PCSkipEquip, writes) as a player read (`onpc`), so the script is client class. On the
retail data exactly those four scripts move from world to client; every other table (phase refs, ref effects, stages,
guard refs) is byte for byte the same.

With the client class each reader's own engine runs the book (its own doOnce, its own topics, the book opens) and the
skirt in the wearer's inventory (Therana's local on their own engine; her greeting is a client-class dialogue, and its
`StartCombat Player` goes to the peer as a script order, as for any quest fight). The peer no longer runs either.

## Proof

`server/test/questscan.test.ts` "run classes: a declared OnPCEquip / PCSkipEquip reads the player (finding 053)":
vanilla's theranaSkirtScript and brownBookScript word for word, a PCSkipEquip writer, and an ordinary local whose name
starts with `onpc` that stays world. It fails on the old scanner. tablesstamp, contentreach, scriptclasses and
scriptclasstable pass. A retail scan before and after: only those four classes change.

## The queue's other Telvanni reads (pass 22)

- **The six Mouths** (Arara Uvulas for Neloth, Mallam Ryon for Gothren, Felisa Ulessen for Therana, Galos Mathendis
  for Aryon, Raven Omayn for Dratha, Enar Releth for Baladas) carry world scripts: on `CellChanged`, `if GetDeadCount
  "<councillor>" > 0` then `Disable`. A player's kill of a councillor is a fork (OT3-269/270: a per-character death);
  the peer's tally is the world's and does not move, so the Mouth never vanishes, for nobody, the killer included
  (vanilla removes it for the killer). Low: the Mouth still talks, nothing is blocked, and nobody else loses a Mouth
  (the opposite, a world tally bump, would have removed it for everyone). Making it vanish for the killer only would
  need the Mouth in the phase tables as a death-gated self-disable; reclassing the scripts to client alone would be
  WORSE (a client Disable of a non-phase ref is the shared world's). Not fixed; noted.
  **Pass 44: fixed (OT3-1577).** The scanner's `deathGatedSelfDisable` makes these six scripts client class AND their
  Mouths phase refs, so the killer's engine reads its own tally and its Disable is that character's fact. See
  SESSION-LOG pass 44.
- **Tel Vos's teleport lights** (`TelVosTeleport1`, world, OnActivate + Position): covered by OT3-349.
- **Therana's own script** (`BILL_MT_WritTherana`), Neloth's, Aryon's and every other councillor script are client
  class (journal, story globals); two players run their own copies. No defect.

## Pass 23 note: the live config runs the class table off

The live server runs `[sharing] scriptClasses = false` (`deploy/config.playtest.example.toml`, "not validated for a
public playtest"). The live peer logs `script classes: 0 world ... 1172 both`, and clients get no table. There every
engine runs every script: the reader's client runs the book's script and the wearer's client runs the skirt's, so
neither defect shows live. The fix matters the day the class table is switched on. s1340 (138a88de0, 8163f0cc2)
plays both with the table on, not run.

## Release 8 proof (s1340 failed at step 2): reading a councillor book from the pack teaches nothing in OpenMW itself

On 63759b64 s1340 step 1 passed (the Brown Book clicked by A, then by B, each learned the Telvanni councillors: the
class fix holds) and step 2 failed: A read the Yellow Book from the pack (the Book window opened) and learned none of
the Hlaalu councillors. Not a multiplayer defect: this engine never sets `OnPCEquip` for a book.
`InventoryWindow::useItem` (upstream OpenMW): "Ingredients, books and repair hammers must not have OnPCEquip set to 1
here"; a book gets `PCSkipEquip` instead, which yellowBookScript does not declare. So the books' `OnPCEquip` branch runs
in no single-player OpenMW game either. The "reading it from the inventory" path above is therefore not reachable on
this engine; the class change still matters for the click (both readers) and for the skirt (clothing does set
`OnPCEquip`). s1340 step 2 now only logs the topics (a scenario fix); the scenario's other steps are unchanged.
