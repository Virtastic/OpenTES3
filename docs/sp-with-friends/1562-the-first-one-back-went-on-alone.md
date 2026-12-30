# 1562: after a restart of the server, whoever is back later than the leader missed the quest steps taken meanwhile, and every later one

- **Where:** `server/src/core/quests.ts` (party credit), `core/resume.ts`.
- **What the players notice.** The server restarts while friends are in the middle of a quest. One is back after twenty seconds and goes on talking; the other's page still loads. The second one is back beside
  the first and does not have the step, and by the rule "adjacent" gets none of those that follow ([1560](1560-the-friend-whose-page-reloads.md)).
- **Why.** 1560 keeps a step for a member whose page is away, but only when the server has seen them leave. A server that has just started has seen nobody.
- **Who:** every party in the middle of a quest at a restart. At the release of 2026-12-25 every page has to load a new engine, so friends come back minutes apart. **Severity:** high for that night.
- **Fix (OT3-3085, server):** a server that stops in order writes down who was playing and where, for the reconnects (`resume-tickets.json` in the world's data folder); the build that is live on the evening of the release,
  8093645c, does so too. The next server reads from it whom to wait for, also when the reconnect itself has run out meanwhile. A step taken beside the place they stood in, in the first 15 minutes after the start, waits for
  them until 30 minutes after it, and comes as in 1560: 8 seconds after they are back, judged by the same rules. Nobody else waits for anything. From this build on the file also says when each player last did something, so
  who had left the keyboard before the stop is not counted; the live build does not write that, and on that evening they count.
- **A file that is missing, cut off, older than an hour or something else** does not keep the server from starting; the records are asked instead ([1564](1564-after-a-crash-nobody-was-waited-for.md)). It is deleted as it is read.
- **At the deploy** (read, not run): `deploy-compose.sh` stops with 60 seconds of grace, and the gateway gives the world 20 of them before it ends it by force. The file is written last, after the saves; a stop that takes longer than
  20 seconds leaves none, and then 1564 stands in. The log line of the old server is `resume.saved`, of the new one `quests.expected_back`. The smoke test beside the live site has an empty data volume with the config only, so
  it cannot pick the file up; the backup holds a copy, which is too old to count when it is ever put back.
- **A crash** writes no file: 1564. Steps that were waiting for somebody as the server stopped were lost: [2529](2529-steps-that-wait-are-lost-with-the-server.md).
- **Proof:** `server/test/reloading1560.test.ts` ("1562", two tests: a real server stopped and started on the same data, with the file in the shape 8093645c's own code writes and its reconnects run out; and a file cut off), the first red
  before the fix; `questcredit.test.ts` and `resume-restart.test.ts` ("finding 1562": the times, the place, the other character, the keyboard, old, foreign and broken files). Not played.
- **Needs:** server rebuild only. It is of use from the opening itself.
