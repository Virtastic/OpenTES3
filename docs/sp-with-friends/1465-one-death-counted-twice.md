# 1465: the last enemy of several was not needed: one death counted twice for a moment

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`notifyDied`), `actors.hpp`, `scripts/mp/actors.lua` (`MP_WorldKillCount`), `server/src/core/worldstate.ts`.
- **Who:** everybody, alone or with friends, with script classes off (as live). With them on, `OnDeath` is the server's grant, which is sent after the count. **Severity:** medium: nothing stops, a fight ends one enemy early.

## What the player sees

- **The attack on the Skaal village (`BM_SkaalAttack`).** Two werewolves are in the Greathall. After the first one the journal says that the fight is won.
- **The Shrine of the Dead (`TR_ShrineDead` 50).** Clean after four of the five Profane.
- **The fabricants in Mournhold (`TR_MHAttack` 30).** Over after the third of the last four.
- **Anybody whose line wants exactly one death.** Berwen has no answer about the corprus stalker if she is asked in the half second after it has fallen.

## Cause

The server sends the character's own count of a record as the actor is killed. When the fall ends, one to three seconds later, the engine
added one of its own (`Actors::notifyDied`). `actors.lua` took it back on its next beat, up to half a second later. `OnDeath` becomes 1 in
the same call. So `wereskaalScript` (`OnDeath`, then `GetDeadCount BM_werewolf_skaal2A >= 2`) and `profaneScript` (`>= 5`) read the count exactly
while it was one too high.

## Fix

- **The count names the body it holds.** `WorldKillCount` says whose death it is; the end of that fall adds none (`Actors::deathCounted`).
- **A death that is not yours** (`KillNotCounted`, new), and a body that lay there before you came, add none either.
- **Every other fall still counts by itself:** its number is still on the way, or the server never hears of it.

The last point matters. `OnDeath` is read once. A first version (6b401786c) went by the record: once the server had given a number for werewolves,
the engine counted none of them any more. If the second one's number came after its fall, the script read 1, and the quest would have
stopped for good.

"Only if the number has not grown since the death began" does not work. The number is set in the frame in which it comes, and
the puppet dies one frame later, so the number has always grown already.

## Which scripts read both

31 retail scripts have `OnDeath` and `GetDeadCount`. Only two count their own record in the frame of `OnDeath`: `wereskaalScript` (2) and `profaneScript`
(5). The others that read both in that frame ask for somebody else: the two goblin warchiefs, Molag Grunda and Nomeg Gwai, the six
Nords of `CO_13a`, the writs on Navil and Ranes Ienith and on Vendu and Seloth, Coventina, Denegor. There the other one's count
must be right when this one's fall ends; the repair holds for them in the same way.

**`CO_13a` could stop for good (by reading).** Each of the six writes 40 only if the other five read exactly 1. If the last two came to rest within
half a second, the one before last still read 2, and nobody was left to write it. That is mended too.

## Can the number be late?

- **Script classes on:** no. The grant for `OnDeath` is sent after it.
- **Classes off, a death on the simulator** (shared, a private copy, a variant): the server sends `ActorDeath` and the number in one go. Only a
  connection that stalls between the two lets a fall end first. A corpse opened and disposed of while it falls ends the fall at once.
- **A death a script makes on the page** (findings 1490 and 1491): the server sends no number if the simulator never hears of it. The engine's own count
  stands until the next number or login, as before. No script that counts its own record is killed that way.
- **Back after a new page load:** the counts come before the bodies, and `OnDeath` is muted for those.
- **On the simulator:** each death, of a copy too, comes back with its own body named.

## Proof

- **Seen in a run:** the solo matrix on fa9f1157, `bm_skaalattack`, both attempts: the server log has one death of `bm_werewolf_skaal2a`, and stage 30 came
  from the script.
- **Tests:** `server/test/killcount1465.test.ts` compiles the engine's real functions: 2 for one werewolf and 5 for four Profane before the fix, 1 and 4 with it;
  with the first version 1 instead of 2 when the number is late. The Lua runner has the page's side, `killtally319.test.ts` and `phasevariants.test.ts` the server's.
- **Scenario:** s2185 (`BM_SkaalAttack`: 25 after the first werewolf, 30 after the second), not played yet.
- **By reading only:** the shrine, the fabricants and Berwen (the matrix stopped once at `fg_corprusstalker` 90 with no answer).
- Not played with the fix. It needs the engine, the peer and the server built again, together.

**For the quest plans:** `bm_skaalattack` kills both werewolves since dfeed32eb.
