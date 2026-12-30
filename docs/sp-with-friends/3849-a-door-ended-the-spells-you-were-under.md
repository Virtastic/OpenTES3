# 3849: a door into a place where nobody was ended the spells you were under, and your summon never left

- **Where:** `openmw/apps/openmw/mwlua/objectbindings.cpp` (`teleportNotPlayer`) and `mwmechanics/actors.cpp` (`dropActors`), on the simulator.
- **What a player sees:** you summon a scamp in a house and walk out into a town where nobody is. The scamp comes along, and it stays after its minute is over, for as long as you play. Shield, Sanctuary, Reflect
  or Invisibility end for the fight at the same door, while their icons run on: blows land as if there were none. After a Recall or an Intervention to such a place the summon left behind is gone at once, and
  the enemy it fought heals to full (finding 2250 meant it to fight on).
- **Cause:** your body on the simulator is moved by a script. When the place it moves to is not loaded yet, the engine takes the body out of the scene, and there it ends every spell with a time to run. The
  engine's own doors ask it not to (`ActionTeleport`, `keepActive`); the script's move did not. The summon goes with its spell; but at a door it is in the middle of its own move in that frame and cannot be deleted.
  So it lived on, and nothing held it any more that could end it.
- **And a second one:** the simulator closes a room the moment its last player is out, before the body's own move is carried out. Closing it ended the spells of everybody still listed there.
- **Who:** everybody with a spell running who goes through a door, or travels, to where no other player is: alone nearly every door. **Severity:** high. Live has it (read).
- **Also:** a creature under your Command that goes through the door with you lost the Command there (read).
- **Fix:** on the simulator a move by script keeps the spells of the body, as the engine's own doors do, and a room that closes leaves them to a player's body and to whoever is on their way. A body
  deleted where nothing is loaded ends them there. Pages are not changed.
- **Proof:** s2497. 384902 failed on 28 December on the build without the mend: the scamp stood there 20 s after its spell was over. 384901, the scamp comes along, held there already. With the first half alone 384902 failed again (09:09 UTC); with both it passes (09:19 UTC, server of c340b05443).
- **Needs:** peer rebuild (in the test server since 28 December). OT3-3847.
