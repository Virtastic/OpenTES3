# 036: A friend's kill of a lair vampire moved the watching vampire's clan-war count (VampKills)

| | |
|---|---|
| Category | per-character world, kill effects, vampirism |
| Severity | low-medium: a clan quest gate (VampKills) moves for kills the character did not make; under enforce the check had a hole |
| Who | a vampire character on the clan war (VA_VampCountess 50) with a friend in a rival lair |
| Status | fixed, unbaked: c8614072c. Peer (server TS) |
| Ticket | OT3-1063 (pass 13, queue item "vampirism and the Clan quests with a friend") |

## Where

- The lair vampires' scripts `Vampire_Aundae`, `Vampire_Berne` and `Vampire_Quarra` (Morrowind.esm, 61 actors) do
  `set VampKills to VampKills +/- 1` in `OnDeath`, gated on `VA_VampCountess` 50.
- `server/src/core/quests.ts` `globalVar`: the `CHARACTER_GLOBALS` branch (`pcvampire`, `vampclan`, `vampkills`,
  werewolf state; backlog #151) stored the write on the writer's doc and returned. It returned before the OT3-292
  kill-effect check that judges every other global.

## How to reproduce

1. B is a vampire on the clan war (VA_VampCountess 50). A is in a rival lair with B.
2. A kills an Aundae vampire.
3. With `[sharing] scriptClasses` off (the default), B's engine runs the dead vampire's OnDeath too and reports
   `GlobalVarUpdate VampKills`. The server stores it on B.

## Root cause

A character global can also be an OnDeath effect. The bystander rule did not cover the one branch that holds
vampire state. In single player every death is the player's own.

## Fix (c8614072c)

- The character-global branch runs the same check first (`refusedKillGlobal`, shared with the story-global path).
- Observe counts it. Enforce refuses it and tells the bystander's engine its own count back.
- The killer's write, and a write with no death behind it, are unchanged.

## Not changed

- PCVampire and VampClan writes from cures and dialogue: no OnDeath writes them, so nothing changes for them.
- The peer never holds a character's PCVampire, so `cattleScript`'s "submit to your feeding" branch (OnPCHitMe on
  the peer) never runs. This was found by the same read but is not fixed here: the fix would hand the fighter's
  vampire state to the peer for the fight (as `peerStoryForFight` does for story globals). Proposed for a later
  pass.

## Proof

- `server/test/killeffects.test.ts`:
  - Enforce: A kills an Aundae. B's VampKills stays and B is corrected; A is not. This fails on the old code.
  - Observe stores B's write.
  - No death: the write is the writer's own, relayed to nobody.
- tsc clean.
