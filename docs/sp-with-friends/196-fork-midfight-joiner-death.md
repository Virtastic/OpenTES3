# 196: a friend who partied up mid-fight killed the fork copy, but it stood again in their own world

- **Where:** `server/src/phase/fork.ts` (onDeath, release); `server/src/core/worldstate.ts` variantDeath.
- **What:** A (unpartied) strikes a townsperson: the fight forks into A's own phase, members fixed at
  the first blow (A alone). B joins A's party mid-fight and follows A into the fork's phase
  (partyphase.ts, OT3-273), so B sees and fights A's copy. When it dies, variantDeath bumps B's
  per-character tally (B is a witness of the phase), but the `dead` fact went to the fork's members
  only. Once the party splits, the actor stands again in B's world while B's GetDeadCount counts it
  as killed: finding 163's tally/fact mismatch, through a fork. B can kill it again (a second tally).
- **Repro:** A and B unpartied by an NPC; A hits it; A invites B, B accepts; kill it together; leave the
  party: the NPC stands for B.
- **Who:** friends who team up after a fight began. **Severity:** medium (quest kill counts, a body that
  is dead and alive).
- **Fix (OT3-1690):** a fork copy's death is also written (`dead`, plus quest loot through onDead) to
  every human witness in the fork's phase who is not a member, is loaded and holds no fact of their
  own on the actor. Logged `phase.fork_death_witness`. Server only, no rebake, no peer rebuild.
- **Proof:** `phasefork.test.ts` "finding 196" (fails before); phasefork, partyphase, questloot, escort,
  friendlyfire 106/0; tsc clean.
- **Also seen (design, not changed):** the opposite order (A, forked, accepts B's invite and follows
  B) puts A's avatar in B's world: the fork phase empties, the copy is retired and the fight is
  dropped (FORK_ENDED_WOUNDED, wounds kept 5 min for A). The NPC stops fighting at full health in
  B's world. That is the documented disengage rule (fork.ts header); a merge of fork copies does not
  exist. Left for the maintainer as a design note, not a defect.
