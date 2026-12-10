# 397: a stronghold guest's own drop was stranded on the friend's floor

| | |
|---|---|
| Ticket | OT3-1784 (child of OT3-1063) |
| Where | server/src/core/worldstate.ts `take` (the OT3-198 guest refusal, before finding 330's dropper rule) |
| Who | a party member visiting a friend's stronghold (Indarys Manor, Rethan Manor, Tel Uvirith) without building it themselves |
| Severity | low (the item comes back once the visit ends: the owner goes offline or leaves the party) |
| Status | fixed, unbaked (server / peer image rebuild; no engine rebake) |

## What

A guest sees the owner's copy of the stronghold and may "look, not take" (OT3-198). Drops are not
guest-checked: a drop is one shared world object, not the owner's copy. But every take was refused
`guest` before the finding-330 rule that lets a dropper take back their own drop, and the owner is
refused `not_yours` on it. The guest's item (dropped to shed weight, or by a mis-click) stayed on
the floor, untakeable by anyone, for the whole visit.

## How to reproduce (before the fix)

A builds Tel Uvirith (HT_Stronghold). B, in A's party, walks into Tel Uvirith, Tower Upper, drops an
iron dagger, tries to pick it up: refused `guest`. A tries: refused `not_yours`.

## Fix

The guest refusal skips a net ref whose `byAccount` is the taker's own account. The owner's drops,
chests and content refs stay look-only for the guest.

## Proof

server/test/strongholddrops.test.ts "finding 397": fails on the old code (`[false, 'guest']`),
passes on the new; the same test asserts the owner's display is still refused `guest`.
strongholds.test.ts unchanged and passing. No scenario (a server-only refusal order; the unit test
drives the real server).

## Also checked this pass, no defect

Stronghold build timers (Strong_Build*_H/R/T, Strong1-3 walls) are client class from the story
global and the player; the house-war lords (bandenIndarysScript, raynasaRethanScript: GetPCRank),
the Shurdan kwama (kwamaShurdan1), the HR_Stronghold prison rescue (freleneAcquesScript,
hlaaluPrisonGuard) are all `reads-player` client class; StrongholdWifeTeleport is dialogue-started
client; the miners' `hiredMiner` and the soul check's `hasSoul` are speaker locals (OT3-113, finding
396). Hortator votes (CountTelvanniHortator etc.) and Venim's duel were already audited (passes 24,
133; findings 097, 130, 189).
