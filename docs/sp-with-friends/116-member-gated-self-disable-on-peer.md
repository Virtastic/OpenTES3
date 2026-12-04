# 116: Ilnori Faustus and Therdon left for the whole world on one character's chat

| | |
|---|---|
| Ticket | OT3-1579 (child of OT3-1063) |
| Where | server/tools/scan-quests.mjs `memberGatedSelfToggle`, `memberGates` (script classes, phase refs) |
| Who | every friend of a character who talked to Ilnori Faustus or Therdon (MS_JobHunt, Mournhold) |
| Severity | medium (a friend can no longer start or finish MS_JobHunt) |
| Status | fixed, unbaked (peer: phase tables) |

## What

Finding 053's class (a per-character condition on a script that ran on the sim peer), gated by an
object local instead of a kill tally. IlnoriScript and TherdonScript Disable their NPC on
`change == 1`. Only the dialogue-started IlnoriCellCheck / TherdonCellCheck (client class) set it,
`set ilnori_faustus.change to 1` on the next CellChanged: the character's own object local
(OT3-113, filed per character). The scanner classed both NPC scripts `world-only`, so the peer ran
them on the value forwarded from the first talker and Disabled the NPC for everyone.

## How to reproduce (before the fix)

A talks to Ilnori ("become an adventurer", MS_JobHunt 1) and leaves the Craftsmen's Hall. B enters:
Ilnori is gone for B, whose journal never started. Same for Therdon (MS_JobHunt 20) in the tavern.

## Audit (retail, every world-class attached script that Disables/Enables/SetDeletes)

| script | gate | verdict |
|---|---|---|
| six Telvanni Mouths | GetDeadCount | fixed by OT3-1577 (053) |
| IlnoriScript, TherdonScript | own `change`, written only by a dialogue-started CellCheck | **fixed here** |
| Therdon2Script | `therdon.change` (another ref, another cell) + GetDeadCount | fixed by finding 117 (OT3-1580): cross-cell member replay at login, then client class |
| highPocketsScript (MS_HolyElf) | own `disable`/`change` written by HolmarCellCheck / HighPocketsCellCheck | fixed by finding 118 (OT3-1581): client class (decision in 118) |
| sothaSteam1/2, weatherPower | machine/door state | shared world mechanisms, correct as world |
| Global-gated (Stronghold, ColonyState, PlagueStage...) | story globals | unreferenced/both already, no peer issue |

## Fix

`memberGatedSelfToggle`: the 053 grammar plus own-local conditions the script never sets (the
gate) and a bare Enable. `memberGates` (in classifyScripts) requires every writer of each gate to be
the character's (a dialogue result, or a script that reads the player, a story global, or is started
from dialogue); then the script reads the player (`member-gate`): client class, and its ref is
phase-relevant (refEffects FACTION_READS). Retail diff: exactly ilnoriscript and therdonscript
world -> client; disable effects 1190 -> 1193; phase refs 2347 -> 2349. No other table changes.

## Proof

questscan.test.ts "finding 116" fails on the old scanner, passes on the new; a twin whose gate a
world script writes stays world. Needs a peer rebuild (phase tables); no scenario run.

Scenario: **s1555** (OT3-1582, `wasm-build/mp-scenarios/s1555-jobhunt-apprentices-per-character.mjs`, plan test `server/test/s1555plan.test.ts`): A plays MS_JobHunt by real dialogue, B beside A never talks; the hall and the tavern are checked for both, then A relogs in the hall. Not run yet (needs the rebake and peer rebuild).
