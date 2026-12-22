# 063: A death takes a birthsign ability's points off the stored attribute (live)

| | |
|---|---|
| Category | persistence, progression, anti-cheat false positive (observe), deaths |
| Severity | medium: every death of a character whose birthsign (or another ability) fortifies an attribute or skill stores that stat lowered for the 60 s death wait, and logs the respawn as an implausible raise; a tab closed during the wait keeps it lowered for good |
| Who | every character with an attribute- or skill-fortifying ability: The Lover (+25 Agility), The Lady (Lady's Grace, +25 Endurance and Personality), The Steed (+25 Speed) and any other `ST_Ability` with Fortify Attribute or Fortify Skill |
| Status | fixed, unbaked (dc64aefc4: engine + peer, client Lua). Repair of characters already stored lowered: written, report-only by default (eca0fff74: peer, server TS); switching it to apply is the maintainer's data operation |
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
hold changes nothing for a living body. Recorded in DECISIONS-V2. (The first decision also said lowered characters
would not be repaired, "no record of which they are"; pass 28 found the stored values themselves are that record:
see "Repairing the characters already stored lowered" below, which supersedes it.)

## Proof

Lua runner "finding 063: a corpse's base (its abilities taken off) is never declared": a Lover character's corpse at
Agility 40 (and a skill 5 lower) declares nothing, nor does the first alive frame before the ability is back; back at
65 nothing is declared; a level-up to 66 after the hold is. It fails on the old identity.lua (5 checks: the old code
sent 65,40,65,66 and a lowered PlayerSkills). Runner 4058 passed, 0 failed. Needs an engine rebake (client Lua) and
the peer (it bakes the same scripts).

## Repairing the characters already stored lowered (pass 28, queue item 1)

**Who is stored lowered.** A respawn in a live session heals itself (the alive body declares the real base and the
server keeps it, with the implausible-raise log WHEEZYOUTTAHERE shows). What stays lowered is a character whose last
declaration was a corpse's: the tab closed (or the connection dropped) after the death animation ended and before the
respawn. The restore then sets the lowered base on a body that already has its abilities, so it is permanent, and a
second such death takes another 25 off.

**What the data can prove** (`server/src/core/abilityrepair.ts`):
- Creation is deterministic: a base attribute leaves creation at race base + 10 per favoured attribute + the race's
  and the birthsign's Fortify Attribute abilities (`ContentTable.chargenCeiling`, OT3-1090; `creationFortify` is new).
- After it, a player's base only rises, with one retail exception: the Bittercup (`bittercup`, one use) lowers the
  lowest attribute by 20. Scanned in Morrowind.esm, Tribunal.esm and Bloodmoon.esm on 2026-12-01: every other
  `Mod<Attribute> -n` or `Set<Attribute>` is an NPC's (Dagoth Ur, Mastrius, Karrod, Falco) or the debug object
  `testPlayerStats`.
- So, with F the ability's points, C creation's value and S the stored value:
  - **Level 1, exact:** every unfortified attribute is exactly C and every fortified one exactly C - k*F (one k from
    1 to 4). Repaired to C.
  - **Any level, proven:** a fortified attribute is more than 20 below C, which the cup cannot explain. The true value
    is at least C - 20 and is S + k'*F, so the smallest k with S + k*F >= C - 20 is at most k': adding k*F to every
    fortified attribute never raises one past its true value (it may leave a character that rose past creation and
    was lowered twice still short; never over). The test walks every rise, cup and loss count to show it.
  - **Reported only (`unclear`):** a deficit within 20 (the cup, or a lowering after a rise), an unfortified
    attribute more than 20 below creation (the table does not describe this character), another ability in the
    spellbook that fortifies an attribute (a vampire: when it came is not recorded), more than 4 losses.
  - Nothing at all: a race or class the table lacks, no stored attributes, a character in creation, a sim peer.
- Skills are not repaired: no retail race or birthsign ability fortifies a skill.

**When.** At login (`net/connection.ts` finishAuth, through `ServerCtx.abilityRepair`), before the Welcome's record
is built, so the client restores the repaired base. Applied through the store (`'now'`), then `repairBases`
re-derives fatigue (and a level-1 health) from the repaired attributes. Idempotent: a repaired character is no longer
below creation.

**The switch.** `[persist] abilityRepair` in config.default.toml: `"report"` (the default) logs
`players.ability_repair {charId, mode, verdict, applied, level, birthsign, exact, losses, changes, why}` for every
`repair` or `unclear` character at its login and changes nothing; `"apply"` also writes the `repair` ones; `"off"`
does neither. **Enabling "apply" is a data operation for the maintainer**: back up players.db, run a release with
"report", read the `players.ability_repair` lines (`docker logs opentes3-mp 2>&1 | grep ability_repair`), then switch.

**Proof.** `server/test/abilityrepair.test.ts` (8 tests): the exact level-1 shape (once and twice), a proven level-4
loss, a deficit within the cup's 20 reported, the cup alone never repaired, an unfortified attribute far below,
a vampire's extra ability, The Lady's two attributes moving together, the no-overshoot walk, the content table's
creation values, and two logins: under the default the Welcome still carries Agility 50 and the log says
`repair, applied false`; under "apply" the Welcome carries 75 and the doc stores 75. The "apply" login fails on the
old code (50). configcheck, playtest-profile, persistence and chargenskills pass. Needs the peer image (server TS).

**Decision (2026-12-01, delegated).** The repair exists, report-only by default; applying it is the maintainer's.
Recorded in DECISIONS-V2 ("Finding 063 follow-up").

## Release 8 proof: the restore counted a learned ability twice (live since before release 7c)

s1342 failed on the release 8 images (63759b64): after the relog during the death wait A's base Agility was 80, not 55.
Not the death and not finding 063's hold: a probe on the same images (s9901, a plain relog while alive, never
committed) read 55 -> 80 -> 105 over two relogs. The restore (`identity.lua applyPhase2`, unchanged since well before
release 7c, so live today) writes the stored base, which already holds every ability's points, then purges the active
spells (`mp.clearActiveSpells`: an ACTIVE ability takes its points off) and re-adds the record's spells (each ability
puts its points on at the next update). That nets out only for an ability buildPlayer granted half a second earlier
(race, birthsign: already active). An ability the character LEARNED was not active yet, so its points were added on
top, once per login. Retail player cases: a vampire (vampire attributes +20 Strength, Willpower, Speed; vampire skills
+30 on eight skills; the clan's specials), each relog. s1342's expected 55 is right (the vanilla value).

**Fix.** `shared.abilityRestoreShift` / `identity.abilityRestoreShift`: each written base is the stored value less the
points of every record ability not active yet, plus those of an active base-affecting spell the record no longer
holds (the purge takes them off). A birthsign ability (active and kept) shifts nothing, as before; a record without
spells (no purge) shifts nothing.

**Proof.** Lua runner "finding 063 follow-up" (8 checks: the shift for a learned ability, a kept active one, a dropped
one, a vampire's three attributes; the restore end to end writes 30 for a stored 55 with mooncalf learned, 55 for a
birth Lover, 55 without spells). The end-to-end check fails on the old identity.lua (agility base 55, which the engine
turns into 80). Needs the engine and peer bake (client Lua). Characters already inflated by relogs (vampires above all)
are not repaired by this: see the backlog ticket filed with this commit's report.
