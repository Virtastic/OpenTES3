# 1122: putting on a ring, drinking a potion or logging in refilled magicka

- **Where:** `openmw/apps/openmw/mwmechanics/creaturestats.cpp` (`recalculateMagicka`), on the sim peer.
- **What:** whenever the Intelligence of a player changed (a Fortify Intelligence ring on or off, a potion, a drain and its
  cure, a level-up) or their Fortify Maximum Magicka, their magicka jumped up, to a full bar if about half was left. Taking a
  ring off and putting it on again worked as a free magicka potion. The Atronach, who must not regenerate, got magicka the
  same way.
- **Reproduce:** Intelligence 60, magicka 30 of 60, no racial bonus; put on a +20 ring. The game gives 40 of 80. Online the
  simulator's copy of the player had 80 of 160, and the player's own bar took the 80: full.
- **Who:** every player with something that changes Intelligence; most at a login with such a ring on. A race or birthsign
  with a magicka bonus gets less of it. **Severity:** high: free magicka, by accident or on purpose.
- **Cause:** the game gives the player 1 magicka per point of Intelligence (`fPCbaseMagickaMult`) and an NPC 2
  (`fNPCbaseMagickaMult`). On the simulator a player's body is an NPC to the engine, so it got the 2. The engine keeps the
  share of current to maximum, so the current doubled with the maximum, and the simulator's current is what the player's
  bar shows.
- **Fix (OT3-2200):** `mp.setAvatar` tells the engine that the body is a player's, and `recalculateMagicka` then uses the
  player's number. The rule is in `openmw/apps/openmw/mwmp/avatarmagicka.hpp`. NPCs keep theirs.
- **Proof:** `server/test/avatarmagicka1122.test.ts` compiles that rule and runs the cases above; it also checks that the
  engine asks it. The jump itself was read in the code, not seen in a game: no scenario has run. Peer rebuild.
