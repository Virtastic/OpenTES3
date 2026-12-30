# 1445: back after more than two minutes: the companion stayed behind, and an honest player got a mark

- **Where:** `server/src/core/quests.ts` (`takeDroppedTalk`), `server/src/server.ts` (`REPLAY_NOTES`).
- **What the player notices:** as in 1442: an NPC agreed to come along as the line died. If the way back takes longer than two minutes the NPC stands
  there for good. The staff's list has a mark "follow_claim" against the player.
- **Who:** whoever has such a talk open when a longer outage begins. **Severity:** medium, rare.
- **Root cause:** the talk the last session was in admits what it did, for 120 s after the line died. The page says it whenever it gets back.
- **Fix (OT3-2672):** the talk is remembered for six hours (also over a planned restart), but after the 120 s it admits only what is said in the first
  minute of the next session, once each. A modified page gains nothing: it could have said the same during the talk.
  Refusals of kinds an honest page collects while it says old things again (follow claim, reach, a thing not in the pack) are no mark
  in the first minute after a player comes back; they are refused and logged as before.
- **Proof:** `droppedtalks-restart.test.ts`, `deadfollow1442.test.ts` ("1445"). Not played.
- **Left:** after a crash of the server the talk was not remembered: [2530](2530-agreed-to-follow-as-the-server-crashed.md).
- **Needs:** a server rebuild.
