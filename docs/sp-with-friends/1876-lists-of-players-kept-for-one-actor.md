# 1876: the lists of players kept for one actor ended at 32 or 64 names

- **Where:** `server/src/core/worldstate.ts`, `server/src/core/quests.ts`; the simulator's `actors.lua`.
- **What:** five lists were cut, as those of [513](513-shared-caps-of-32.md) were:
  - *knocked out by* (32): the 33rd fighter of a story duel could miss the OnKnockout line;
  - *alarmed about* (32): to a guard who saw more than 32 criminals, the others were nobody he wanted;
  - *also fighting* (32): the 33rd whom an actor fights could talk to it as if it did not;
  - *calm for this one* (64): the 65th whose story calms a guard or a smuggler calmed him for the whole world;
  - *phases of a summon* (32): a creature summoned by one that stands in more than 32 phases was shown to every phase.
- **Who:** crowds at one actor; nobody at 30 players, except the phases (33 in one cell). **Severity:** medium.
- **Fix (OT3-3040):** a whole world fits (1024 in the server, 512 in the simulator's lists); phases as many as the engine tells apart (256).
- **Proof:** `server/test/listsofmany1876.test.ts`, `phasespawn.test.ts`. The two lists the simulator cuts itself are only read.
  Server rebuild, and peer rebuild for those two. No scenario has run.
