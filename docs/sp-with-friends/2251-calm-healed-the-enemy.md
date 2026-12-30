# 2251: a Calm or Command spell on a wounded enemy healed it to full

- **Where:** `openmw/apps/openmw/mwmechanics/threat.cpp` (`idle`, `reset`), on the sim peer.
- **What:** you and a friend have an enemy nearly down, and one of you casts Calm on it (or, on a creature, Command). It stops, as it should, and
  has all its health back. A weak or a short Calm does the same, and the enemy, whole again, goes on fighting. In the original its wounds stay.
- **Why:** an enemy whom all its opponents have left forgives them and heals to full (`[aggro] resetHeal`, on purpose: nobody can wear it down by coming
  and going). It is told by its table of opponents running empty while it is out of combat. Calm and Command take it out of combat too
  (`AiSequence::stopCombat`, `stack`), with everybody still there.
- **Reproduce:** fight an enemy, cast Calm on it, strike it again: its health bar is full.
- **Who:** everybody online, alone or with friends. **Severity:** medium: the work of the fight is lost, no thing and no quest. Live has it.
- **Fix:** a fight that a Calm or a Command ends is forgiven at once, as before, but the wounds stay and the table is kept. The enemy heals when
  none of the players it fought is there any more: dead, logged out, in another room, or more than 4096 units away (the table's `leash`).
- **Nobody left while a Calm still runs:** it heals then, at once, Calm or no Calm. So nobody can wear it down with a Calm and a walk.
- **A friend calms it while I still fight:** it stops and keeps its wounds. If I strike it, it fights back or not as the original decides, from the
  health it had. When the Calm runs out it does not heal either, as long as one of us is there.
- **A Command that makes it fight for me:** no healing while it follows a player, whoever else has gone. If it fought for me, the old fight is
  forgotten (as before this fix), so it keeps its wounds afterwards; if it only followed, it heals once everybody has gone.
- **Calmed again and again:** the same every time: no healing in between, one healing when everybody has gone.
- **The commanded one's allies (January, OT3-3409):** a Command ends their fight, too (`AiSequence::stack`). No Calm holds them and they follow nobody, so they healed to full. They keep their
  wounds now by the same rule: healed when none of the players they fought is there any more. An ally who fights on with somebody else is as before.
- **Unchanged:** an enemy also heals when a script ends its fight (`StopCombat`). The game's scripts that do so at a low health
  (the Redoran duels, Karrod, Giras Indaram) have written their quest stage by then, so nothing is lost there.
- **Proof:** all of the above but the last half of the Command line by the host test of the table (`aggro_test.cpp`, run by `aggro.test.ts`); its place
  in the engine by a source check and the syntax gate (g++ and clang, all modes). The path from "out of combat" to healed is in the logs of earlier
  runs; a Calm itself was read, not played. Peer rebuild. OT3-3362.
