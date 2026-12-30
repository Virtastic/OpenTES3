# 3864: the first blow on somebody whose script answers with a fight did nothing

- **Where:** the simulator: `openmw/files/data/scripts/mp/combat.lua` (`onForkHit`, `MP_ActorForkResult`).
- **What the player sees:** they strike Feruren Oran, King Helseth or Almalexia first, and the blow takes no health, not even one that should kill. The fight begins, and the second blow counts.
- **Who:** everybody, alone or with friends, against 19 people whose scripts (16 in the retail files) say "struck by the player: start the fight". **Severity:** medium. Live has it.
- **How it was found:** s2192 on the final play build (29 December): 30 struck, his health 90 before and after.
- **Cause:** the first blow is withheld from the person everybody shares, and the private copy stands up with its damage taken off. The page runs the person's script at the blow, so the order for the
  fight reached the server a few milliseconds before the simulator asked about the blow. The copy had been ordered by then, without the wound; the answer was "already", and that dropped the blow.
- **Fix:** every blow that hurts is held until the server has answered. A new copy has it in its health, and it is let go; where the fight had begun already it lands on the copy, on the health the
  copy has. A second swing before the copy stands is no longer lost either.
- **Proof:** Lua runner, "finding 3864". s2192 (14852) has to pass on the next build. Needs the server image, and the engine from the same commit.
- **Ticket:** OT3-3864.
