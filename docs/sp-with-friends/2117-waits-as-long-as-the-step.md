# 2117: waits that end at an hour of the clock were longer by as much as the clock was set back

- **Where:** `server/src/core/deathwait.ts`, `core/protection.ts`, `core/downed.ts`, `core/simpeer.ts`, `core/worldstate.ts` (`restRises`), `phase/variants.ts`, `net/ws.ts`.
- **What the player notices** after the server's clock was set back:
  - who lies dead stays dead for that much longer than the minute, and a new login does not help;
  - who was just revived cannot be hurt for that much longer;
  - a quest person whom somebody else has killed (Bolvyn Venim in the Arena) stays dead for that much longer for the others, who still have to fight him (the 2-second round asks again, so a small step
    costs only the next round);
  - a simulator that breaks in that time is started again that much later: everybody stands in a still world.
- **And set ahead** by most of a minute: every line is dropped at the next look, the simulator's too, for having been silent so long.
- **Who:** whoever is in one of these waits just then. **Severity:** middle: a long step hurts much, and is rare.
- **Root cause:** the timer runs on its own clock and wakes in time; it then compares the hour, finds it is not time yet, and sleeps again for the whole difference, or does nothing.
- **Fix (OT3-3313):** waits that live and end in the running server are measured with a clock nobody sets (`steadyNow`, `core/clock.ts`). The respawn's end is stored, so it stays an
  hour; its wait is never longer than the wait itself, and a timer that ran its time is believed.
- **Proof:** `server/test/clockback2117.test.ts`: the respawn (5 seconds, an hour), the respawn after a new login, the simulator's restart, the quest person (real server), the lines (set ahead a minute, set back an hour):
  each red before. The protection and the downed player's clock are only wired to the same clock (read). Not played.
- **Left as it is, and why:** [two-clocks-table.md](two-clocks-table.md).
- **Needs:** a server build. **Live:** the respawn, the simulator and the lines are the same there; the quest person who stands up again came later (read).
