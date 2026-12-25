# 551: an empty world told its only player it was busy

- **Where:** server `src/peers/peerload.ts`, `src/core/simadmit.ts`, `src/server.ts` (the anchor pass).
- **What:** the admission valve reads the sim peer's speed off the gaps between its actor frames. While nobody is in the world the peer streams nothing, and that pause was counted as one very slow frame. A player who leaves and comes back within about half a minute makes the whole window look slow (one 8.5 s pause among 400 frames of 50 ms reads as 0.79 of real time, under the 0.9 floor), and the next entry into an area the peer does not hold is refused for up to 30 s.
- **What the player saw (live, 2026-12-11 17:39):** alone in the world, they left and came back twice. The third time: "The world is busy right now ... You are in the queue", six times in 7 s, then the reconnects used up the sign-in budget (finding 310, fixed since) and the game stopped with a sign-in error. They came back 8 minutes later. The log line said `cells: 0`.
- **Reproduce:** server/test/busyempty.test.ts: the live timing replayed, and on the wire a friend refused after an empty spell.
- **Who:** anyone who reloads or relogs into a quiet world, and a friend who enters another area just after. One refusal in the 13 days of log.
- **Severity:** medium (a queue in front of an empty world).
- **Fix:** a pause is not a frame: the anchor pass tells the meter when the peer holds no cell, and a gap of 5 s or more is never counted (cells with no actor in them). A peer that holds nothing is not judged by its speed at all. A peer that is slow under load is refused as before.
- **Left:** a room with no NPC, held for 2 to 5 s, still counts as one slow frame. A peer under 3.4 frames a second gives fewer than the 100 frames the valve asks for in 30 s, so its speed is not judged (the cell budget still is).
- **Proof:** all four tests failed first. Server rebuild only. OT3-1916.
