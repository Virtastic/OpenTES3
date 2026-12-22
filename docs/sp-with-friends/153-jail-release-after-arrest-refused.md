# 153: A jail release after an arrest was refused as a same-cell teleport

| | |
|---|---|
| Category | crime and jail, anti-cheat false positive |
| Severity | medium: under the code default (`[limits] sameCellJump = "enforce"`) the prisoner is put back where the guard caught them and flagged `cell_jump`; under observe (the example configs) an honest player is counted |
| Who | anyone arrested by a guard (the pursuit's forced greeting) who takes "Go to jail" in a town whose PrisonMarker is in the same exterior cell |
| Status | fixed, unbaked (server; OT3-1624) |
| Ticket | OT3-1063, OT3-1624 |

## Where

`server/src/net/connection.ts` (the #361 same-cell jump check), `server/src/core/quests.ts` `crime`.

## What

A guard's arrest window takes no DialogueLock (backlog 343), so `lastDialogueAt` is stamped only when it
opens (PlayerArrest) and nothing marks its close. "Go to jail" forfeits the bounty in the window
(World::goToJail), then the jail screen (a 0.5 s fade plus a 2 s progress bar) releases the prisoner at the
closest PrisonMarker's own position (OT3-743). All seven retail markers stand outdoors in their town's own
exterior cell: Seyda Neen -2,-9, Balmora -1,-3, Pelagiad 0,-7, Ebonheart 1,-13, Sadrith Mora 18,3, Gnisis
-2,5 and Fort Frostmoth -22,17. So an arrest in that cell more than 1024 u from the marker produced a same-cell
jump long after the arrest's 5 s stamp. No cast, door, held conversation or recent declaration explained it,
and it was refused or counted.

s182 serves the sentence in a held conversation (its close stamps `lastDialogueAt`), so the arrest path was
never run.

## Reproduce

Get a bounty under 1000 in Seyda Neen, let a guard catch you away from the marker at (-10204, -71510), read
the greeting for a few seconds and choose "Go to jail". With enforce you are released back at the spot where
you were caught. The server logs `conn.cell_change_refused`.

## Fix

An accepted bounty drop (a fine paid or a sentence taken, out of an arrest or a guard's conversation) stamps
`player.sentenceAt`. It explains ONE same-cell jump within 30 s, and that jump consumes it. Nothing else changes.

## Proof

`server/test/jailarrestjump.test.ts` 3/0. The release is accepted; a second far hop is still refused; with no
sentence the jump is still refused. The first two tests fail on the old connection.ts. The neighbouring tests
(enchantcastjump, redteam-client, stuck, playtest, jailrelease) pass 82/0 with 2 skipped, and tsc is clean.
s1566 (written, unrun; s1566plan.test.ts 3/0) runs it: a pursuing guard arrests a player 1200 u or more from Seyda Neen's marker, the player reads the window 8 s and takes jail, and the release must stand under enforce with real checks.
