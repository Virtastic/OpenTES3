# 054: A friend standing by while your quest set one NPC on another lost that NPC for good

| | |
|---|---|
| Category | per-character world, quests, kill effects |
| Severity | medium: the friend's own copy of a quest NPC is dead for ever (a `dead` fact), so their own quest step with that NPC is stranded; it also ran the NPC's OnDeath and moved their kill tally |
| Who | every character in sight (the same or a neighbouring cell) when another character's dialogue result or quest script orders one NPC to attack another and the victim dies |
| Status | fixed, unbaked (9ad22f9a1). Peer |
| Ticket | OT3-1063 (pass 22, from queue item 2: "two players turning in to the same quest-giver at the same moment"; found on HT_TheranaClothes) |

## Where

- `server/src/core/scriptorders.ts`: a client-class script's StartCombat on a peer-held NPC reaches the cell's holder as
  a ScriptOrder. Aimed at the player it forks the NPC (OT3-358); aimed at another NPC it moves the shared originals.
- `server/src/core/killeffects.ts` `fightersOf` / `deathOwners`: the humans a death belongs to (a human killer, the
  peer's `hitters`, a blow in the last 30 s, else the humans it targeted). EMPTY means "nobody fought it", and then every
  witness owns the death.
- `server/src/core/worldstate.ts` `actorDeath`: a phase-relevant or story NPC's shared death writes `dead` for its
  owners (sharedDeath, OT3-812) and resets the world's copy after 2 h; OnDeath goes to the owners (OT3-292).

## What

Vanilla quest results and scripts that set one NPC on another, in the player's presence:

| Quest / script | Order |
|---|---|
| HT_TheranaClothes 72 (Ra'Zahr's "new clothes": "Yes, wear it.") | `Therana->StartCombat "Ra'Zahr"` |
| MV_AbusedHealer 60 | `StartCombat "Sosia Caristiana"` |
| IL_ProtectEntius 40 | `StartCombat "Ordinator Wander_ILPE_1"` |
| DrathasThugScript, BILL_FG_Hrelvesuu, BotrirScript, avSlaveHunter, attack_slave, DrenSlaveOwners, colonyAssassin / colonyCoventina / colonyGraring / colonyWolf_Hroldar, BILL_MT_WritBaladas, beastRiekScript | NPC on NPC (all client class, so each runs on the quest character's client and travels as an order) |

No human lands a blow in such a fight, so its death had no fighter, and "nobody fought it" made every witness an owner.
A (whose quest it is) and B (a friend standing beside them, on no such step) both took Ra'Zahr's `dead` fact: B's
Ra'Zahr is gone for good, B's engine ran his OnDeath, and B's GetDeadCount moved. Anyone else got him back after 2 h.

## How to reproduce (read from the code; HT_TheranaClothes)

1. A and B stand in Tel Branora, Upper Tower: Therana's Chamber. A holds Therana's Skirt at HT_TheranaClothes 10.
2. A asks Ra'Zahr about "new clothes" and chooses "Yes, wear it.": Journal 72, the skirt goes to Ra'Zahr, Therana
   attacks him (a ScriptOrder from A) and kills him.
3. Server: `phase.*` writes `dead` on Ra'Zahr for A AND B. B's quest has lost its slave; after a relog, B's world
   still has no Ra'Zahr.

## Root cause

An order is per character by construction (each client runs its own copy of the script), but the death that came of it
was judged as if nobody had caused it.

## Fix (9ad22f9a1)

- `ScriptOrders.handle` calls `orderedFight(player, ref, target)` for a StartCombat on a named non-player target
  (never a StopCombat, never one on the player, never one refused for reach, holder or phase), before the repeat
  checks: B, on the same step, whose identical order is dropped as the idempotent repeat of A's, ordered it too.
- `KillEffects.noteOrderedFight(attackerRef, targetRecord, playerId)` keeps it for `ORDER_MS` (2 min): the ordered
  attacker's ref and the target's record count that character as a fighter (`fightersOf`), beside any human blow; a
  death forgets it. The death's owners are then the orderer and their party (`sharesKill`); a friend beside them is a
  bystander: no `dead` fact, no OnDeath, and their tally follows killEffectCheck as for any bystander.

What stays shared: the fight itself is the shared originals' (one Therana, one Ra'Zahr in the cell), so B sees it
happen and the world's Ra'Zahr is back after the 2 h reset. A per-character copy of an NPC-on-NPC fight (a fork of
both actors) would be the larger follow-up; the permanent loss is what this removes.

## Proof

- `server/test/killeffects.test.ts` "finding 054": with no human blow every witness owned the death; after A's ordered
  fight the owners are A and A's party, B is a bystander; the ordered attacker's own death is A's too; the order lasts
  ORDER_MS and is forgotten at the death. Fails on the old code.
- `server/test/scriptorders.test.ts` "finding 054": the order names A, and B's idempotent repeat names B; a fight on the
  player, a StopCombat and an order out of reach name nobody.
- killeffects, scriptorders, phasefork, deathweakens pass; tsc clean.

## The queue's question (two players turning in to the same quest-giver at the same moment): no defect

- Conversations are per talker (OT3-155): any number of players talk to one NPC at once; each runs their own dialogue
  on their own client, the grant parks the NPC while anyone talks and turns it to the latest talker.
- Rewards (`Player->AddItem`, gold, faction reputation) are the talker's own; the item-source tally is per character
  and never refuses (OT3-314).
- The NPC's locals written by a result are filed per character (OT3-113 MemberVarUpdate); disposition is per
  character.
- Orders the two results send: an order that does not depend on who sent it (the same AiTravel, the same NPC-on-NPC
  StartCombat) within 10 s is the same order and moves the NPC once (`idempotent`); a follow or escort of a
  phase-relevant NPC forks a copy per character (OT3-271); a travel order waits for the other player's conversation to
  end (OT3-357).

## Pass 23 note: the dialogue lines were never orders (finding 055)

HT_TheranaClothes 72, MV_AbusedHealer 60 and IL_ProtectEntius 40 are DIALOGUE RESULTS, not client-class scripts. Until
finding 055 (aaa66f9fd) a dialogue result's NPC-on-NPC StartCombat never reached the peer at all, in any config:
Therana never attacked Ra'Zahr, so nobody died. Since 055 those lines come as `@dialogue:` orders and take
ScriptOrders' path, so this finding's attribution applies to them too (`orderedFight` runs before the repeat checks
for every combat order). The client-class scripts in the table above (DrathasThugScript and the rest) were orders
already, with the class table on. s1340 (8163f0cc2) plays the Ra'Zahr case, not run.
