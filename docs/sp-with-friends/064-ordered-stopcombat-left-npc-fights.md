# 064: A quest script's StopCombat on the sim peer ended only the fight with the reporting player

| | |
|---|---|
| Category | sim peer, quests (Bloodmoon, Raven Rock), script orders |
| Severity | medium once the script-class table is on (finding 061's decision): Raven Rock's attack on Falco cannot end as written |
| Who | every character on CO_12 / CO_12a (Raven Rock's factor), and any client-class script that stops an NPC-on-NPC fight it started |
| Status | fixed, unbaked (eed930dfe: engine + peer, client Lua) |
| Ticket | OT3-1063 (pass 27, the second s1341 risk noted in finding 061) |

## Where

- `openmw/apps/openmw/mwscript/aiextensions.cpp` `OpStopCombat`: on a puppet of a client-class script's NPC, the
  stop is withheld and sent as an ORDER (`combat`, `on = false`).
- `openmw/files/data/scripts/mp/scriptorders.lua` (the peer): the order became `MP_ScriptOrderSelf {kind =
  'stopcombat', target = the reporter's avatar}`, and nothing at all when the reporter had no avatar.
- `openmw/files/data/scripts/mp/companion.lua` `MP_ScriptOrderSelf`: removed only the Combat packages aimed at that
  avatar.

## What goes wrong

ColonyAssassin (Bloodmoon.esm, client class) sets Baslod on Falco Galenus and then, once Falco fights back:

```
if ( "Falco Galenus"->GetTarget "Baslod" == 1 )
	"Falco Galenus"->StopCombat
	"Afer Flaccus_guard"->StopCombat  (and the two other guards)
	"Falco Galenus"->SetFight 0
	Journal CO_12a 30
...
"Baslod"->StopCombat
"Baslod"->ForceRun
"Baslod"->AiTravel -197897 160923 952
```

On the peer, each StopCombat order ended only a fight with the reporting player. Falco went on fighting Baslod, the
guards went on fighting Baslod, and Baslod went on fighting Falco instead of running: the scene the journal
describes (Baslod flees, the guards let him go) never played, and the next stage (`falcoguard`) waited on a Baslod
still in combat. No run has shown it yet (s1341 is written, not run); the code path is certain.

## How to reproduce

1. `[sharing] scriptClasses = true`, a character at CO_12a 20 or CO_12 10 in Raven Rock (s1341's setup).
2. Baslod attacks Falco; Falco fights back. The client's script orders StopCombat on Falco, the guards and Baslod.
3. On the peer they all keep fighting each other (`scriptOrder` mirror: `combat:<rid>:<by>`, packages unchanged).

## Root cause

The OT3-291 rule "StopCombat from ONE character's script ends the fight with THAT character only" was written for
an NPC fighting players: another player's fight with it is that player's story. It also dropped every fight with an
NPC or a creature, which is nobody else's.

## Fix

`scriptorders.lua` sends `{kind = 'stopcombat', target = avatar, npcs = true}` (an avatar is no longer required).
`companion.lua` filters the packages through `shared.stopCombatKeeps`: the Combat package aimed at the reporter's
body ends, and with `npcs` every Combat package aimed at an NPC or a creature ends too; a Combat package aimed at
another player's body (`leaderIsPlayer`: the mpStory avatar set) stays, as before.

## Decision (2026-12-01, delegated)

An ordered StopCombat ends the actor's fights with the reporter and with every NPC and creature; fights with other
players go on. Recorded in DECISIONS-V2. A script that stops an NPC fight another character's script started stops
it for everyone; retail's stops all follow a fight the same script started, so the case is the content's own.

## The other s1341 risk (read, no defect)

Baslod's Enable is the character's fact, so on the peer Baslod is present in the reporter's phase only. The order
names Baslod by ref; the server admits it because the ref is present in the reporter's phase (`phaseRefused` reads
`refPresentFor`), and the peer's `actors.actorOf` finds the one Baslod object, tagged with that phase. Falco, the
target, is found by record beside him (`nearestByRecord`). Nothing to change; s1341 still logs it.

## Proof

Lua runner: "StopCombat ends the fight with THAT player ... and the NPC fights (finding 064)" (the order carries
`npcs`), "companion.lua: stopcombat filters through shared.stopCombatKeeps", and five `shared.stopCombatKeeps` cases
(the reporter's fight ends; Falco's fight with Baslod and a fight with a rat end; a fight with another player goes
on; other packages stay; an order without `npcs` ends only the reporter's fight). The first two fail on the old code.
Runner 4063 passed, 0 failed. Needs an engine rebake (client Lua) and the peer (it runs scriptorders.lua and
companion.lua).

## Pass 27's other reads (queue item 3: Tribunal and Bloodmoon with two players; no defect)

- **The Mournhold arrival.** `MHTransportScript` (Tribunal.esm, started by the "transport to Mournhold" lines) is a
  dialogue-started global of class `client`: `Player->PositionCell ... "Mournhold, Royal Palace: Reception Area"`,
  then `StopScript`. It moves the talker only; a friend takes the same line for themselves. Nothing shared.
- **The Royal Palace.** `HelsethScript` (client class) sets Karrod on the player and writes `kinghit`: with the table
  on its StartCombat player reaches the peer as an order on the reporter's avatar (OT3-291), and `kinghit` is a story
  global, kept per character. Teleporting in Mournhold is OT3-651's (the player's own rule).
- **The Dark Brotherhood attacks** (`dbAttackScript`, client class): per character, live-confirmed in this log
  (`world.actor_spawn_private_forwarded db_assassin1b by WHEEZYOUTTAHERE`, the helper's party credit for TR_DBAttack).
- **The Skaal village and Raven Rock.** Every Skaal and colony NPC script read here is client class (`skaalguardscript`,
  `skaalwere1..3script`, `colony*`); what they do to NPCs is ordered, which is where finding 064 was.
- **The boat trips** (Khuul and Ebonheart to Fort Frostmoth, the Raven Rock and Skaal boats) are travel services:
  each player pays and goes alone; a party member following a leader is finding 038's. No new case.

