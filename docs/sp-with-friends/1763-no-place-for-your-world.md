# 1763: in a full place your quest person stood before you and would not answer

- **Where:** `server/src/core/worldstate.ts` (`refPresentFor`, `cappedHides`), `server/src/phase/budget.ts`.
- **Who:** whoever comes to a place where the simulator has no room left for one more private world, while somebody at the same step of the same quest got
  one. The more people with different records in one place, the likelier; friends of one party share a world and need one place together.
  **Severity:** high for that player: the quest stands still until somebody leaves. Nothing is lost for good. **In the live build (8093645c):** the same
  lines are there (read, not run).

Everybody whose story changed somebody at a place has a world of their own there. The simulator holds 24 a cell: 12 for people who only miss somebody
(dead or gone for them), 18 together with those who have a quest person of their own there, all 24 with private fights and walks. Who comes later is
run in the shared world until a place is free. Their screen stays right: it shows their quest person. What the server then did:

| what the late one does | before | now |
|---|---|---|
| talks to or activates the quest person on their screen, takes the quest item only they have | refused (`absent_in_phase`) as soon as somebody else at that step had a place; allowed if nobody had | allowed |
| hits somebody who is dead for them (not on their screen) | the shared one took the blow. The check against it (OT3-400) asked for a key that is withheld from exactly these players, so it never worked | dropped |
| talks to somebody only another player has | refused | refused |

- **Fix:** who waits for a place is judged by their own story, which the server knows, not by the shared world. No limit changed.
- **Proof:** `server/test/fullplace1763.test.ts` on a real server with the shipped limits: 18 strangers fill the cell, the 19th comes. Red before.
  The simulator is a bot; no engine ran.
- **Still so while they wait:** somebody hostile who stands there only for them does not move and cannot be fought, as long as nobody at that
  step has a place; if somebody has, their blows go to that one's (played by the second reader). Somebody who is dead for them stands
  there for the simulator, and could attack them unseen (read in `budget.ts`, not played).
- **Who is served first:** a private fight or walk, then a quest person of one's own, then somebody who only misses somebody; among equals the world with most
  players near, then who has waited longest. Nobody is pushed out while they are near, also not when they sleep at the keyboard. A place of somebody who
  left is free within about a second (0.5 and 1.3 s played), of somebody who walked away at once if another waits.
- **How often:** counted from the retail tables (`server/bots/phasecount.ts`), not played: all players at one place, their records mixed. Quests alone:
  nobody waits at 100 players in any town; at 256 there wait 23 in Thirsk and 2 in the temple courtyard of Mournhold. With 40 killers of townspeople in 100
  players 1 waits in Seyda Neen, at 256 players 9. How many people really kill is a guess.
- **Needs:** server. **Ticket:** OT3-3191.
