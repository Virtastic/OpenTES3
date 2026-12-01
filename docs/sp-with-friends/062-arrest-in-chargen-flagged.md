# 062: An arrest during character creation is logged as 21 refused confiscations, each a moderation anomaly (live)

| | |
|---|---|
| Category | anti-cheat false positive (moderation tally), new accounts, crime |
| Severity | low-medium (operations): nothing is refused that could have been filed, but an honest new player who steals in the Census and Excise Office and is caught there gets one `confiscated_not_stolen` anomaly per item on the moderators' list, and 21 warn lines |
| Who | every new character arrested (or paying a fine) before leaving the Census and Excise Office |
| Status | fixed, unbaked (see the INDEX row: peer, server TS) |
| Ticket | OT3-1063 (pass 26, the live log read) |

## Where

- `openmw/files/data/scripts/mp/identity.lua`: the stolen marks (`PlayerStolen`, OT3-505) and the pack declarations
  go out only once `baselineReady` (character creation ended, chargenstate -1). Until then the server has neither.
- `server/src/core/worldstate.ts` `confiscated()` (OT3-574): an item not in the character's stolen registry is refused
  (`world.confiscated_refused` reason `not_stolen`) and noted as the anomaly `confiscated_not_stolen`.
- The Census and Excise Office's evidence chest (`c:414037:...`) is networked although the office is a chargen cell
  (OT3-779, finding 019), so the arrest's confiscation reaches the server.

## What happened live (release 6, 2026-12-01, `docker logs opentes3-mp`, read in pass 26)

Vibe (account outlander-ed940c, a new character still in creation: `character.created` came at 17:13:08) took the
office's goods (bread, eggs, jerky, silverware, bottles, a basket ...), was caught (`quest.crime_client_report` theft
650, `quest.thief_shout` 17:10:17) and the arrest confiscated them at 17:10:18: 21 `world.confiscated_refused` with
`reason: not_stolen`, each with a moderation note on the account.

## How to reproduce

1. A new character in the Census and Excise Office, before its back door: take owned items in sight of an officer.
2. Be caught and pay the fine (or go to jail).
3. The server logs one `world.confiscated_refused ... not_stolen` per item and the account's anomaly tally gains as many
   `confiscated_not_stolen`.

## Root cause

The confiscation check reads a registry the client does not send during creation, and treated its absence as a forged
report.

## Fix

`confiscated()` answers an unstolen item from a player still in creation (`player.inChargen`) with one info line
(`world.confiscated_in_chargen`) and no anomaly. Nothing is filed: the server has no registry and no pack to debit in
creation, so the goods stay in the client's copy of the evidence chest for the session (they were the office's own
items, and the office is each character's private opening). After creation the refusal and the note stand as before.

## Proof

`server/test/confiscate.test.ts` "finding 062": in creation an unstolen confiscation makes no note; the same report
after creation still notes `confiscated_not_stolen`. It fails on the old code. confiscate 9/0, s654scene pass, tsc clean.

## The rest of the log (17:00-17:29 UTC, pass 26)

- `item.unexplained_increase` for a torch and shoes of a character created at 17:13:08 (declared at -2,-9 within 15 s
  of the office door): finding 058's case, fixed unbaked by 60ec12da7.
- WHEEZYOUTTAHERE's agility 40 -> 65 one second after a death wait ended (17:03:11, again at 17:09:24;
  `state.implausible_gain stat_raise`, `state.progress_implausible attr_no_level` observe): traced in pass 27. Not a
  damaged attribute: The Lover's +25 is on the base, a corpse has it taken off, and the corpse's base was declared and
  stored. Finding 063 (dc64aefc4).
- "tried to add local script twice" on the peer (nevrasa dralor, maurrie aurmine) and a client (ring_keley): engine
  warnings, no player effect seen.
- `phase.fork_capped` on Fargoth (not_admitted): a withheld blow, as designed.
