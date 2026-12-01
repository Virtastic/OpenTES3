# 063: A death takes a birthsign ability's points off the stored attribute (live)

| | |
|---|---|
| Category | persistence, progression, anti-cheat false positive (observe), deaths |
| Severity | medium: every death of a character whose birthsign (or another ability) fortifies an attribute or skill stores that stat lowered for the 60 s death wait, and logs the respawn as an implausible raise; a tab closed during the wait keeps it lowered for good |
| Who | every character with an attribute- or skill-fortifying ability: The Lover (+25 Agility), The Lady (Lady's Grace, +25 Endurance and Personality), The Steed (+25 Speed) and any other `ST_Ability` with Fortify Attribute or Fortify Skill |
| Status | fixed, unbaked (see the INDEX row: engine + peer, client Lua) |
| Ticket | OT3-1063 (pass 27, the open lead of finding 062) |

## Where

- `openmw/apps/openmw/mwmechanics/spelleffects.cpp`: an ABILITY's Fortify Attribute and Fortify Skill are applied to
  the BASE (`Flag_AffectsBaseValues`, set for `ST_Ability` in `activespells.cpp`), not to the modifier.
- `openmw/apps/openmw/mwmechanics/actors.cpp` `killDeadActors`: when the death animation ends, the engine clears
  every active spell (`ActiveSpells::clear`), which takes the abilities' points back off the base.
  `ActiveSpells::update` puts the abilities on again only while the body is alive (`!creatureStats.isDead()`).
- `openmw/files/data/scripts/mp/identity.lua` `snapProgression` / step `identity.progression`: declared each
  attribute's and skill's `.base` every second, the corpse's included.
- `server/src/core/playerstate.ts` `handleNumberMap`: a decrease is stored as it comes (never budgeted); a rise of
  more than 15 is `state.implausible_gain stat_raise`, paced by the stat bucket (`state.stat_deferred`), and judged
  by progresscheck (`attr_no_level` 30 s later when no level-up explains it).

## What happened live (release 6, 2026-12-01, `docker logs opentes3-mp`)

WHEEZYOUTTAHERE (account outlander-cd46b6) died at 17:02:10 and 17:08:06. Each time, 1 s after the death wait ended
and the respawn landed (17:03:11.8, 17:09:24.5): `state.implausible_gain stat_raise attributes agility from 40 to
65`, then `state.stat_deferred {"agility":65}`, then `state.progress_implausible attr_no_level agility` four times.
No other stat change in the 45-minute session. 25 is The Lover's Fortify Agility: the corpse's base (40) had been
declared and stored during the wait, and the real base (65) came back as a raise.

## How to reproduce

1. A character born under The Lover (or any sign with an attribute-fortifying ability).
2. Die. Wait for the death animation to end (the "YOU HAVE DIED" wait).
3. The server stores Agility 25 lower within a second (no log line: a decrease is not logged).
4. Respawn: `state.implausible_gain stat_raise agility from <base-25> to <base>`, `state.stat_deferred`, then
   `attr_no_level`. Or close the tab during the wait: the next login restores the lowered base, for good.

## Root cause

The client declared the body's base whatever state the body was in. A corpse has its abilities taken off by the
engine, so for the whole death wait its base was the base without the ability; the server cannot tell that from a
real loss (a drain is sent as damage, never as base) and stored it.

## Fix

`identity.lua`: the attributes and skills are not declared while the body is dead, nor for 10 frames after it is
alive again (`ABILITY_SETTLE_TICKS`: the resurrect is a deferred action, and the engine re-adds the abilities on a
later update); the last declaration made alive stands. The death step counts the hold; a new session resets it. The
rest of the progression step (level, reputation, mark, books) is unchanged.

The stale comment in `playerstate.ts` (#369, "abilities are MODIFIERS") now says what the engine does.

## Decision (2026-12-01, delegated)

Hold the declarations rather than subtract the abilities from the declared base. Subtracting would change what every
stored character means (all live records hold the base with the abilities on, and the restore relies on that); the
hold changes nothing for a living body. Characters already stored lowered (a tab closed during a death wait since
the death wait shipped) are not repaired: there is no record of which they are, and a repair would be a data
operation for the maintainer. Recorded in DECISIONS-V2.

## Proof

Lua runner "finding 063: a corpse's base (its abilities taken off) is never declared": a Lover character's corpse at
Agility 40 (and a skill 5 lower) declares nothing, nor does the first alive frame before the ability is back; back at
65 nothing is declared; a level-up to 66 after the hold is. It fails on the old identity.lua (5 checks: the old code
sent 65,40,65,66 and a lowered PlayerSkills). Runner 4058 passed, 0 failed. Needs an engine rebake (client Lua) and
the peer (it bakes the same scripts).
