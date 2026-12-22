# 055: A dialogue line that sets one NPC on another never started the fight

| | |
|---|---|
| Category | sim peer, quests, dialogue, combat |
| Severity | low-medium: six vanilla quest beats never happen in anyone's world. Nothing blocks a quest outright, but each one plays differently from Morrowind: a fight the player should get help in is fought alone, a scripted death never happens |
| Who | every player, alone or with friends, in every server config (with `[sharing] scriptClasses` on or off) |
| Status | fixed, unbaked (aaa66f9fd: engine + peer + tables). s1340 (8163f0cc2) plays it, not run |
| Ticket | OT3-1063 (pass 23, found while writing s1340 for findings 053/054) |

## Where

- `openmw/apps/openmw/mwscript/aiextensions.cpp` `OpStartCombat`, `mwmp/puppets.cpp` `ordersPuppet`: a script's
  StartCombat on a puppet becomes an order for the holder only when a CLIENT-CLASS SCRIPT runs it. A dialogue result
  runs under the scope `@dialogue:<speaker>`, and `ordersPuppet` returns false for it.
- `openmw/files/data/scripts/mp/actors.lua` `noteCombat`: a client that does not hold the cell may claim only "this NPC
  now fights ME", from the conversation (`worldstate.ts` combat claim: `combat === player.id`).
- `server/src/phase/capture.ts`: a plain `combat` effect is transient (ignored).

## What

Six dialogue results in the retail data set one NPC on another:

| INFO | Speaker, quest | Line | What vanilla does |
|---|---|---|---|
| 2995477702150928555 | Ra'Zahr, "new clothes" (HT_TheranaClothes 72) | `Therana->StartCombat "Ra'Zahr"` | Therana kills her slave for wearing her skirt |
| 30647273571651030033 | Hlormar Wine-Sot, "Sosia's offer" (MV_AbusedHealer 60) | `StartCombat "Sosia Caristiana"` | Hlormar attacks the healer with you |
| 1222775192271831727 | Tul, "the choice I give you" | `StartCombat Player`, `Sterdecan->StartCombat Tul` | Sterdecan fights the Camonna Tong thug on your side |
| 10909327311897330757 | Saprius Entius, greeting (IL_ProtectEntius 40) | `StartCombat "Ordinator Wander_ILPE_1"` | Saprius fights the Ordinator who came for him |
| 26083136888685713 | Athyn Sarethi, greeting (HR_GuardSarethi) | `"Arsyn Salas"->StartCombat "Athyn Sarethi"`, the same for Gragus Lleran | the two Morag Tong assassins go for Sarethi as well as for you |

The result runs on the talker's engine, where every one of these actors is an AI-off puppet of the sim peer's actor.
The engine started the fight on the puppet (which never acts), sent a `combat` effect the server ignores, and the
client's combat claim does not cover a fight between two NPCs. So the line did nothing anywhere: Ra'Zahr lives,
Hlormar and Sterdecan stand and watch, Saprius waits, and the assassins come only for the player. A fight on the
player (`StartCombat Player`, the assassins' own `->StartCombat Player`) was never affected: it travels as the
talker's claim.

## How to reproduce (read from the code; HT_TheranaClothes)

1. Stand in Tel Branora, Upper Tower: Therana's Chamber with Therana's Skirt in the pack.
2. Ask Ra'Zahr about "new clothes", choose "Yes, wear it.": the journal reads 72, the skirt goes to Ra'Zahr.
3. Therana does not move. Ra'Zahr stands there for good, on every screen.

## Root cause

OT3-291's orders were built for client-class scripts. Dialogue results were left to the talker's claims, which only
know the talker as the target: in single-player Morrowind both actors live on the one machine, so this split never came
up.

## Fix (aaa66f9fd)

- Engine: `MWMP::dialogueOrdersFight(actor, target)` is true on a client, in a dialogue result, for a puppet actor
  and a target that is neither this player nor another player's body. `OpStartCombat` then records a combat ORDER
  (`mOrder`, `mTarget`) instead of the local fight, whatever the class table says.
- Tables: `gen-content-table.mjs` writes `dialogueFights`, the `[speaker, actor, target]` triples of every such line
  (`tools/dialogue-fights.mjs`; the retail data has exactly the six above, all lower case).
- Server: a `@dialogue:<speaker>` order is admitted only as one of those lines: kind `combat`, on, a non-player target,
  a speaker and target the table pairs, and a player who holds a conversation (or left one less than 5 s ago). The
  rule holds with `[sharing] scriptClasses` on or off. OT3-561's refusal still applies to every other order with the
  table off. The server puts the line's actor ids in the order (`args.actors`, never the client's own field).
- Peer: `scriptorders.lua` refuses a dialogue fight whose address resolves to an actor the line does not name
  (`combat:not-the-line`), so a modified client cannot aim the line at another NPC in sight.
- From there the order takes ScriptOrders' usual path: reach, holder, phase, repeats, rate, the story licence
  (OT3-164), and finding 054's attribution of the death to the character whose line it was (a friend standing by
  keeps that NPC).

## Proof

- `server/test/dialoguefights.test.ts`: the scanner's parse of the vanilla lines (a fight on the player is never
  listed; an implicit actor is the speaker); `ContentTable.dialogueFightActors`; with the class table off, Ra'Zahr's
  line from a talking player reaches the peer as `ScriptOrder {kind combat, target "Ra'Zahr", actors ["therana"]}`
  (fails on the old server: nothing was forwarded); refused with no conversation, for a target or speaker the table
  lacks, on the player, for a StopCombat, and for a client-class script with the class table off.
- Lua runner (4030 passed): the peer refuses a dialogue fight whose actor is not the line's and carries it out when
  it is.
- trust-audit, scriptorders, scripteffect, tablesstamp and killeffects pass; tsc is clean. The C++ change was read,
  not compiled.
- s1340 leg 4 (8163f0cc2): B's "Yes, wear it." must show on the peer as
  `[mp] script order combat on therana by player N (@dialogue:...)`, Ra'Zahr must die, and A beside him must hold no
  `dead` fact. Written, not run.

## Queue item 2 read in the same pass (rival guilds: Fighters, Thieves, Camonna Tong)

- Tul's line (the Camonna Tong thug, with Sterdecan on the player's side) is one of the six above, fixed here.
- The guilds' shared targets are covered by s495 (Sjoring Hard-Heart for a Fighter and a Thief), s1120 (the Fighters'
  contract on the Thieves' bosses) and s1121 (the Fighters' road through Stacey). Each death is its killer's; the other
  guild's member keeps the NPC and their contract.
- `sjoringScript` OnDeath (PCRaiseRank twice for a Fighter of rank 7 or more) and `staceyScript` OnDeath (the
  Skeleton_key) are client class. Their owners run them (OT3-292). With the class table off, every witness runs them
  and OT3-319 judges the bystander's faction change and item in `killEffectCheck` (observe at the playtest: a decision
  already logged, not a new defect).
- `staceyScript`'s Master Thief disable (`TG_KillHardHeart >= 100`, CellChanged) is a journal-gated self-disable: per
  character through the phase tables (stacey is a phase ref with `disable`).
