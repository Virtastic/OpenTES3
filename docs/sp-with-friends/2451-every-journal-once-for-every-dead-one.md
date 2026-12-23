# 2451: a hundred players around a few dead story people, and the server stood still for a sixth of a second

- **Where:** `server/src/core/worldstate.ts` (`sweepDueResets`), `server/src/server.ts` (`stillToKill`, `stillToHear`).
- **What:** every two seconds the server looks whether somebody's quest still needs one of the dead around them (findings 1470 and 1605). For each dead person
  and each player beside them it wrote that player's whole journal in lower case anew.
- **Measured** (100 players in one place, journals of 150 quests, one pass, median of 12):

  | Dead story people there | before | after |
  |---|---|---|
  | none | 0.4 ms | 0.2 ms |
  | 1 | 8.6 ms | 4.6 ms |
  | 5 | 37.7 ms | 4.6 ms |
  | 20 | 185.5 ms | 5.4 ms |

- **Who:** everybody on the server while many players stand where story people have died: movements wait for the pass. **Severity:** medium, on a full evening.
- **Fix (OT3-3396):** the journal is read once for each player and pass and thrown away when the pass is over. Nothing in the pass writes a journal, so the answers are the same.
- **Proof:** `wantedrise1470.test.ts`, "finding 2451" (counts how often a journal is read); its other tests hold the answers. The table comes from a probe on the real server.
- **Needs:** a server (peer image) rebuild. The live build of 2026-12-09 does not have the pass.
