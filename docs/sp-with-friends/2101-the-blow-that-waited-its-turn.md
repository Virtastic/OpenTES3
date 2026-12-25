# 2101: what a blow did was shown up to a quarter of a second late

- **Where:** `actors.lua` (`broadcastCell`), `variants.lua`.
- **What:** the simulator tells an enemy's bars at most every 0.25 s. The fatigue of somebody in a fight always moves, so the turn was mostly taken when a blow landed. The sound of the wound, the blood, the stagger and the fall hang on that report.
- **Who:** whoever strikes, and everybody beside. **Severity:** medium.
- **Counted** in a model of the report, not in a game (an enemy at 50 endurance that strikes every 1.2 to 2.4 s, a blow every 0.7 to 1.8 s):

  | pictures a second on the simulator | wait, average | one in twenty waits at least | reports a second, before and after |
  |---|---|---|---|
  | 10 | 100 ms | 200 ms | 3.32, 3.55 |
  | 12 | 104 ms | 250 ms | 3.33, 3.62 |
  | 15 | 97 ms | 200 ms | 3.68, 3.96 |
  | 30 | 115 ms | 233 ms | 3.69, 4.03 |

- **Fix:** a landed blow is told in the frame in which it is known. Everything else keeps its turn. The way over the line stays.
- **What it does to the pace of the messages:** 7 to 9 percent more of these reports, only for enemies being struck: 0.2 to 0.35 a second for each. On a bench with the real server one report cost 0.29 ms of processor time with 2 people watching, 0.39 with 8
  and 0.76 with 24. That counts the server and all the test clients together, so it is too high. A hundred enemies being struck at once, each before 24 people, would add under 3 percent of one core.
- **Live (8093645c):** the same code, so the same fault.
- **Proof:** Lua runner, checks "finding 2101". Not measured in a running game.
- **Left:** a block has no such call: its report may still wait its turn.
- **Needs:** peer image (its Lua). **Ticket:** OT3-3202.
