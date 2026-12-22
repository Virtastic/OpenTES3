# 977: a friend or stranger in the line stopped your spell

**Where:** `openmw/apps/openmw/mwworld/projectilemanager.cpp` (`passedByOwnShot`), `mwmp/playersides.hpp` (`boltPassesBy`),
`server/src/core/pvp-pairs.ts` (`OwnPairs`), `scripts/mp/avatars.lua` (`applyOwnPairs`). Plane OT3-2382.

**What a player sees.** You throw a fireball at a bandit. A friend steps into the line. The fireball bursts on the friend, does nothing to
them, and the bandit behind is not burned. With a bow only the picture is wrong: your arrow stops at the friend on your
screen, while the real one flies on and hits.

**Who is affected:** everybody who casts at a target with other players around. High.

**Cause.** Finding 961 lets a player's shot pass by whoever it may not harm, but on the sim peer only. Swings and arrows are decided
there. A spell cast at a target flies in the caster's own game, and what it touches there is what it hits. That game did
not ask, and did not know whom its player may fight.

**Fix.** The server tells each player's game whom that player may hurt (a duel, two flags, the Arena), when it changes. For most
players that is nobody, and nothing is sent. The caster's own spell flies past another player on whom none of its effects can
land. A spell that heals, or a friend's Dispel, meets them as before, and so does everything at the opponent in a duel. The
player's own arrow passes by the same way in the picture.

**Proof.** `server/test/friendlymatrix.test.ts` failed first: all 102 castable effects at a friend, a stranger and an opponent, with the rule compiled
from the header, agree with what the server lets land. The same file tests what the server sends and when. Lua runner, "finding 977". The C++ passes
the syntax check. No scenario has run.

**Left.** The caster's game does not know whose summon or companion a creature is, so a friend's creature in the line still
stops the spell.

**Needs** an engine rebake and a server rebuild, together: with only one of the two, spells pass by the opponent in a duel, or nothing changes.
