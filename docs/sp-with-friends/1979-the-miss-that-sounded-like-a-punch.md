# 1979: a miss could sound like a punch that landed, and a friend's punches showed nothing

- **Where:** `puppet.lua` (`MP_Stats`), `companion.lua` (the simulator's hit handler), `actors.lua`, `variants.lua`, `global.lua`, `worldstate.ts`.
- **What:** bare hands take fatigue, not health. The page took any loss of an enemy's fatigue within a second of your swing for your punch. But each swing of the enemy costs it at least 2 fatigue, and so do a block and a run. You missed, with a sword
  too; the enemy struck back; and you heard a thud and saw it stagger. The other way round, the punches of a friend or of an NPC were neither heard nor seen by anybody else.
- **Who:** everybody in a fight at close quarters. **Severity:** medium (it says "hit" for a miss).
- **Fix:** the simulator says when a punch landed (`pn`), and an enemy's copy goes by that alone. On a friend's body, in a duel, your own swing decides as before: that report has no such word.
- **Live (8093645c):** the same code, so the same fault.
- **Proof:** Lua runner, checks "finding 1979" (red on the old scripts); `actorhitpos.test.ts`. Not seen in a running game.
- **Needs:** engine, peer image, server. With an old peer image an enemy's punches are silent, so ship them together. **Ticket:** OT3-3189.
