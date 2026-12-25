# 1755: friends round a wanted player kept the guard from the arrest for good

- **Where:** `mwmechanics/aipackage.cpp` (who may walk past people), `aipursue.cpp` (the arrest).
- **What:** a guard arrests from 100 units away or less. Players' bodies are solid to him on the simulator, and players pass through
  each other, so friends can stand as close as they like. Since [1232](1232-somebody-in-the-doorway.md) an NPC whom people hold up walks past them
  after about five seconds; whoever fights or hunts somebody was left out of that. A guard on the way to an arrest hunts.
- **How often** (host model with the engine's own avoidance, 300 tries each, two minutes at most; the friends stand close in rings):

  | friends round the wanted player | arrested before | now | longest now |
  |---|---|---|---|
  | 0 or 3 | 300 | 300 | 3 s |
  | 6 | 275 | 300 | 11 s |
  | 18 | 0 | 300 | 11 s |
  | 30 | 0 | 300 | 10 s |

  One player in a doorway is enough as well: nobody who was left out of the rule came through it in 300 tries.
- **How to reproduce:** steal in a shop with a friend in the doorway: the guard stands outside for as long as the friend does.
- **Who:** everybody with a bounty among friends or in a full shop. **Severity:** medium. **Live:** 8093645c has it; nothing logs it.
- **Fix:** the rule of 1232 holds for a guard on the way to an arrest too. He still goes round people first.
- **Left as it is:** an enemy in a fight is stopped by people, as in the original: to stand before a friend is a way to protect them.
- **Healers, trainers, merchants and quest givers in a crowd** need nothing more (read, not run): players walk through each other (688), a
  click on somebody in front goes to the person behind (578), and any number of players talk to the same person at once.
- **Proof:** `server/test/doorway1232.test.ts`, syntax gate. Not run in an engine.
- **Needs:** peer rebuild. **Ticket:** OT3-2897.
