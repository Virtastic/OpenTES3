# 2675: a struck player never cried out, on no screen

- **Where:** `openmw/files/data/scripts/mp/actors.lua` (`noteVoice`), `avatars.lua` (`noteCry`), `player.lua` (`MP_SelfStats`), `puppet.lua` (`MP_CriesOut`); `server/src/core/playerstate.ts`.
- **What the player notices:** an enemy hits: thud, red flash, stagger, and not a sound from their own mouth. Neither from a friend's beside them. People who are struck do cry.
- **Who is affected:** everybody in a fight, alone or with friends. **Severity:** low. Found by the graphics notes (docs/graphics-overhaul/how-friends-move.md), by reading. The live build has it.
- **Root cause:** in the original about three blows in ten make whoever is struck cry out, the player too, in the voice of their race and sex. Online the blow lands on the simulator's body of the player.
  Its engine did roll the odds and pick the line, and the script that hands such lines on left out players' bodies, because "their own engine voices them". That engine never sees the blow.
- **Fix (OT3-3659):** the line goes out with the bars that fell, to the player and to whoever stands near. It is not said over another line of theirs, nor with the killing blow. No odds of our own: the original's code decides.
- **Proof:** Lua runner ("finding 2675": simulator, own page, friend's page) and `server/test/avatarstats.test.ts`. Written, not run. Not heard in a game.
- **Needs:** an engine rebake (client Lua, also in the simulator) and a server rebuild. An old page ignores the new word.
