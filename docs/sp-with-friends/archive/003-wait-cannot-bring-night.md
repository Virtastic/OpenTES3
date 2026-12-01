# 003: Waiting or resting cannot bring the night (or the day): time-of-day quest steps need real-time waits

| | |
|---|---|
| Category | rest and time; quests |
| Severity | high for the single-player bar. Several quest steps happen only at certain hours, and the player cannot Wait for them; they must stand around for up to 40 real minutes |
| Who | everyone on the multiplayer server, solo or with friends |
| Status | **decided 2026-12-01 (OT3-1096, delegated) and fixed in the code**: a rest moves the character's own clock in full for their scripts and dialogue, the drawn sky stays shared (`[rules] restClock = "character"`, DECISIONS-V2 "OT3-1096"). Proof: s1096 (written), the Lua runner and worldtime.test.ts. Needs the engine bake and the peer |
| Ticket | OT3-1063 |

## Where

- `server/src/core/m7.ts` `offsetBody`: under `[rules] restSky = "shared"` (the shipped default,
  configcheck `ships: 'shared'`), only **whole days** of a rest's offset reach the client's clock.
- `openmw/files/data/scripts/mp/world.lua` `MP_TimeOffset`: the clock is moved back to the shared
  hour plus whole days.

## What

In single player, "wait until night" is how you meet these:
- Fargoth at his hiding place (`lookoutScript`, MS_Lookout: 22:00 to 4:00);
- Taren Andoren (`tarenEnableScript`, MS_Adulterer, Tribunal: night only);
- the Raven Rock conspirators (`ColonyAlfbrand` ... `ColonyValgeir`, CO_13a: 20:00 to 22:00);
- the Sixth House sleepers' night greetings (`sleeperScript`);
- the lycanthrope's change (`werechangeScript`, 21:00 to 6:00);
- Barenziah's assassin (`barAssScript`, TR_Assassins).

Under the shared sky, a Wait of 10 hours moves the player's GameHour forward for a moment. Then the
server's TimeOffset puts it back, because only whole days count, and the world scripts on the peer
read the shared hour anyway. So no Wait or Rest brings these hours closer. At the default timescale
of 30, going from noon to 22:00 takes 20 real minutes.

A rest still heals, and whole days still advance the calendar (see 002). Only the hour of the day
is shared.

## Why it is that way

OT3-278: "one sun for everyone". The peer burns vampires by its own clock (`spelleffects.cpp`
SunDamage), and a rest must not turn noon into night on one screen while a friend beside you sees
noon.

## Options (for the maintainer)

1. Keep the shared sky (today) and accept real-time waits for the steps above. A cheaper partial
   step: when a character Waits or Rests, tell them it does not move the hour. Today the clock just
   snaps back, with no explanation. That would be a vanilla message box, not a HUD element.
2. `restSky = "personal"`: each character's own sun and hour. Needs the peer to judge
   per-character time for SunDamage and for the world-class time scripts above (`lookoutScript`
   and the colony scripts run on the peer). It is the same move OT3-777 made for the day counters
   (002): take the time-of-day scripts as client class, keyed on the character's clock. A friend
   beside you would see another sky.
3. A party-wide wait: the party's members, or everyone in a quiet region, agree to skip. This is
   the usual MMO answer, but it is a new feature.

## How to reproduce

1. MS_Lookout at 20, Seyda Neen at noon (shared clock).
2. Wait 12 hours (T).
3. The clock snaps back to the afternoon, and Fargoth does not walk to the stump until the shared
   clock reaches 22:00.

## Proof

Read from the code (m7.ts `offsetBody`, world.lua `MP_TimeOffset`, the retail scripts). GATE
EVIDENCE notes s150, s70 and s135 were changed to expect the shared sky (OT3-278). No scenario
plays a night-only step by waiting.
