# 613. To find a player, the sim peer walked every actor of every held cell

- **Where:** `openmw/apps/openmw/mwmechanics/actorutil.cpp` (`nearestAvatarTo`, `causerAvatar`),
  `actors.cpp` (`updateCrimePursuit`, the aggression check in `Actors::update`); new `avatarindex.hpp`.
- **Who is affected:** everyone, as part of the load of finding 610. The cost grows with the number of
  actors times the number of scripts and guards, so it matters from about 100 players.
- **Severity:** medium (capacity only; no wrong result).
- **Ticket:** OT3-1971.

## Cause

On the peer "the player" in a script means the nearest player's body. `GetDistance`, `GetLOS` and
`GetDetected` found it by copying the list of every actor the peer runs and looking each one up in the
table of players' bodies, per call, per frame. A guard did the same walk every frame to look for wanted
players. And the once-a-second aggression check made three table lookups for every pair of actors before
`engageCombat` tested whether they were near each other at all.

## Fix

`AvatarIndex` keeps the players' bodies in the actors' own order. It is rebuilt when an actor is added
to or erased from the list or when the table of players' bodies changes, never on a timer, so each
lookup sees the bodies the walk would have found, in the same order. The aggression check asks the
distance first, with the function `engageCombat` itself uses; past it nothing happened before either.

## Proof

- `server/test/avatarindex.test.ts`: the index against the walk it replaces over 200,000 random changes
  (host C++), no difference; and pins that fail if a new place changes the actor list or the table of
  players' bodies without telling the index.
- Host benchmark of the walk alone: 11 to 22 microseconds per call with 500 actors, 30 with 1,000;
  0.2 to 2.4 with the index.
- Retail data: 89 of 632 scripts in Morrowind.esm ask for the player's distance or sight. The 3x3
  cells round Balmora hold 45 such asks, Vivec 52, an average exterior cell 0.3. So the saving is about
  1 to 2 ms a frame at the spread30 load and about 5 ms with 1,000 actors: an **estimate**, not measured.

Needs a peer rebuild (C++). The engine rebake carries the same code, where the table is empty.
