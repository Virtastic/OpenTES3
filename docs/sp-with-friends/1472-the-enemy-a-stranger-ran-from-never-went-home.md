# 1472: an enemy a stranger ran from stood cells away from its home for good, and whoever a quest sent to it found nobody

- **Where:** `server/src/core/worldstate.ts` (`noteActorAway`, new `bringDrawnHome`), `server/src/persist/cellstore.ts` (`drawnOff`),
  `openmw/files/data/scripts/mp/actors.lua` (`MP_ActorGoHome`, simulator only).
- **What the player sees:** a stranger meets the bandit your quest wants, outdoors, and runs. The bandit runs after them over two or three cell borders,
  until the stranger is out of its range, Recalls, or logs out. Your quest sends you to where the bandit lives. Nobody is there, today or tomorrow.
- **Who:** everybody whose quest names somebody who lives outdoors and attacks on sight. 64 of the people and creatures whose death a quest
  counts, and which a quest's lines or scripts touch, are placed outdoors; how many of them attack on sight was not counted. **Severity:** high for that quest.
- **Cause:** after a fight the engine has an actor walk back to where it was. It walks only while somebody is near enough for the place to be loaded, and the
  one it ran after has gone. In the single-player game that is the player's own doing, and they know where they left it. A new simulator (every deploy)
  puts it back where it stood and has forgotten the way home: then it stays for good.
- **Fix:** the server notes who crossed a border in a fight (or as a guard after a thief) and with nobody they followed. When a player comes into sight of the
  place where it stands, or of its home, it is put back at its home, if the last border was two minutes ago, nobody else sees it, and it is not
  the one who had it behind them. A dead one is left: the world stands it up at its own place later (finding 529).
- **Not touched:** a companion, also one told to wait somewhere; somebody a quest sent walking; anybody who was away already before the fight.
- **Not covered:** those who are away from before this build carry no such note and stay where they are until somebody passes and they walk home. Inside
  one cell (drawn from the end of a cave to its mouth) nothing changes: it is still there to be found.
- **Checked, no defect, read in the code:** nothing else moves a quest target. Bodies stop each other and do not push. Telekinesis reaches things and doors, not people.
  A door stops at somebody who stands in it. A blow, also a summon's, can knock down but throws nobody. A fall off a ledge: the simulator's rule against
  walking off (finding 145); below the world: finding 519. Into water: people drown as in the game, and nobody struck them, so everybody who saw it has the kill.
  An enemy does not follow through a door into or out of a house, only a companion does.
- **Proof:** `server/test/drawnoff1472.test.ts`, five cases on the real server with two simulators; the two that find it at home fail before. Lua runner, "finding 1472".
  On a real simulator (s2177, 28 December, the two plays with a debug log) the bull of the netch pair walked home by himself within seconds, before the server had to act: not judged. Server and peer rebuild. With the server alone a simulator that still has it far away keeps it there, though the server says home.
- **Ticket:** OT3-2948.
