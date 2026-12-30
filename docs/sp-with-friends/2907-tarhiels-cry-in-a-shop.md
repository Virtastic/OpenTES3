# 2907: Tarhiel's cry was heard in a shop in Balmora

- **Where:** `openmw/apps/openmw/engine.cpp` (`executeLocalScripts`), `mwmp/puppets.cpp` (`isAwayFromItsPlace`), `mwmp/itemscript.hpp`.
- **What:** a player said on 25 December: he lay on the ground already, with no cry; then his cry was heard on entering Ra'virr's shop for the first time.
- **Root cause:** both cries are said by `fallingScript`, which hangs on his journal, and it says them on the PLAYER (`"player"->Say`), two and four seconds after the player is
  within 2,000 units of the journal. Its memory that it has happened (`fellonce`) goes along with the journal in the original. A journal the network makes anew has no
  memory: one sold to a trader, put into a chest, taken from a friend, or laid down. In a shop the player is always near enough, so the shop cries.
  Ra'virr deals in books. The simulator runs the same script on its copy of that journal, in a trader's goods or in a player's pack as soon as they are in any room:
  it takes the platform from under him outside Seyda Neen, so he falls with nobody there, and the next player finds him on the ground.
- **How sure:** the way is proven by the script and the code, and the rule by a test. That a journal lay in Ra'virr's goods (or in that player's pack without its memory) on
  that day is only likely. The measurement that would tell: the live record of Ra'virr's goods, and the player's `itemVars`.
- **The voices of people do not travel:** an `ActorSay` goes only to those in the same room or the neighbouring outdoor cells, and is played only on a body that stands there. What the
  simulator's copy of this script says on "the player" goes to nobody.
- **`core/skyfall.ts` (1230) is right:** it takes the platform away only two seconds after somebody outdoors is within 2,000 units, and puts it back with his return. The other way was the script above.
- **Who:** everybody near such a journal, and whoever comes to the place after it. **Severity:** low. Live 927852c2e has it.
- **Fix (OT3-3827):** on the page and on the simulator that script runs only for the journal of the game's own files where it lies. It is the only script on a thing one can carry, in the three
  masters, that says something without being touched; the test finds a second one. The single-player game is untouched.
- **Left:** one fall for each return of his, not one for each player. Whoever takes the journal within the four seconds of the fall hears no second cry.
- **Proof:** `cryfaraway2907.test.ts` (red before), `s2494plan.test.ts`. s2494 unrun.
- **Needs:** engine and simulator.
