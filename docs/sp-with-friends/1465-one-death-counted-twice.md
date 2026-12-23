# 1465: the last enemy of several was not needed: one death counted twice for a moment

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`notifyDied`), `actors.hpp` (`setDeaths`).
- **Who:** everybody, alone or with friends, with script classes on or off. **Severity:** medium: nothing stops, a fight ends one enemy early.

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

Once the server has said a number for a record, the engine does not count that record itself. For a record the server has said nothing about, it
counts as before. The same holds on the sim peer.

## Proof

- **Seen in a run:** the solo matrix on fa9f1157, `bm_skaalattack`, both attempts: the server log has one death of `bm_werewolf_skaal2a`, and stage 30 came
  from the script.
- **Test:** `server/test/killcount1465.test.ts` compiles the engine's real functions: 2 for one werewolf and 5 for four Profane before the fix, 1 and 4 with it.
- **By reading only:** the shrine, the fabricants and Berwen (the matrix stopped once at `fg_corprusstalker` 90 with no answer).
- Not played with the fix. It needs the engine and the peer built again.

**For the quest plans:** `bm_skaalattack` has to kill both werewolves now.
