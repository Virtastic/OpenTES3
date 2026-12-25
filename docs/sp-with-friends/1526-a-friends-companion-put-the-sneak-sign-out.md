# 1526: a friend's companion or summoned creature beside you put the sneak sign out

- **Where:** `openmw/apps/openmw/mwmechanics/actors.cpp` (`updateSneaking`).
- **What:** in the original your own companions do not count when the game looks whether anybody notices you. With a friend in
  the party, the friend's hired guard, quest companion or summoned scamp was an observer like any bandit: as soon as it saw
  you the sneak sign went out, though no enemy was near. Sneak trains only while nobody notices you, so it did not
  train either.
- **Why:** finding 022 said that a party member's companion is no witness against you; the sneak sign has its own look around.
- **Reproduce:** `server/test/friendlyfire.test.ts` "finding 1526" (it reads the source; the C++ cannot be run there). In the
  game: a party of two, one summons a creature, the other sneaks in front of it.
- **Who:** parties with a companion or a summoned creature. **Severity:** medium.
- **Fix (OT3-2740):** the rule of 022 is asked here too. The companion of somebody who is not in your party still notices you.
- **On the live server (8093645c):** yes.
- **Proof:** the test above failed before; C++ syntax gate. Engine rebake. No game has run.
