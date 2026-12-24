# 2461: Rolf's second walk in the Ristaag went over the edge of a cell, and the hunt stood still

- **Where:** the server: `server/src/core/worldstate.ts` (`ActorCellChange` of a private copy, now `restCrossed`), `server/src/server.ts` `onVariantCellChange`.
- **What:** `BM_BearHunt1` (Bloodmoon's main quest). `trackerScript` sends Rolf Long-Tooth on three walks and after each waits for `GetAIPackageDone`. The first ends 24 units over the edge
  of his home cell, in -21,23. The rule for a walk into another cell (OT3-357) puts him there for the character. The second leads back over the edge, into -22,23.
  - The copy walked. The simulator said so, and the server only wrote `phase.variant_left_cell`: a crossing was taken for somebody who follows a player and for nobody else.
  - His record stayed at the first stop. The simulator's "he has arrived", sent from the new cell, was refused (`phase.variant_stale`), and so was any order from there.
  - When the next stage gave the world a new name, he was stood up again at the first stop, without his order.
- **Who:** everybody on that hunt with script classes on, a party and one player alone. With classes off a walk out of the cell goes to the body everybody shares, whose crossings are taken.
- **Which other walks:** of the 17 retail scripts that order an `AiTravel` and wait for `GetAIPackageDone`, five walk outdoors. `trackerScript` alone comes back over an edge.
  `hentusTravel` crosses one once and stays there; `lookoutScript`, `colonyAssassin` and `rigmorScript` stay inside one cell.
- **Severity:** high: the hunt stands still.
- **How it was found:** s2066 on 65b8c54f, two friends. Stage 45 at 21:48:21.1, over the edge at 21:48:21.55, "arrived" refused at 21:48:30.25. In the third walk Rolf stood at the first stop
  for the whole 420 seconds. In the data saved during the run one friend's script waited for the end of the third walk and the other's for the end of the second.
- **Not explained:** one of the two pages went on to stage 50 at 21:48:31 all the same, about when he must have arrived. By what road it heard so is not known.
- **Fix (OT3-3434):** the server takes the crossing of a copy that a quest has put somewhere.
  - Its place goes with it for everybody whose quest had put it at that place: to the end of the walk if that lies in the new cell, else to where it went over. Home or a third cell alike.
  - The simulator keeps the body and its order, and only files it anew. A stage written on the way changes the name and nothing else.
  - The order kept for a restart (findings [1476](1476-a-walk-a-restart-interrupts.md) and 2001) names the new cell too.
  - A late or repeated word of an old crossing names a copy that is no longer there, and changes nothing.
  - Escorts, the walks inside one cell and the body everybody shares are as they were.
- **Whoever is stuck already:** the kept order is given again after a restart of the server, and now it ends. Else: go more than 500 units away from Rolf and come back; his script then gives the order again.
- **Left open:** if he arrives in the moment between the crossing and the server's answer, the word still carries the old name and is refused. No retail walk ends that close behind an edge
  it has crossed on foot.
- **Proof:** `server/test/walkback2461.test.ts`, a real server with a stand-in simulator: alone and with a friend, a stage written in the middle, a third cell, no order, a late word, a stranger, coming
  back later, a restart before and after the edge, a new simulator. All eleven are red without the fix.
- **Played (24 December):** s2066, two friends in browsers, script classes on, build 65b8c54f with this fix laid over it. The first run went from stage 15 to 100 and was red for faults of the scenario only.
  With those mended the second passed in 284 seconds.
  - Rolf spoke 0 and 25 units from his first and second stop, and stood about 75 from the third. His crossing back was taken at 05:30:09.845 (`phase.rest_crossed`, filed for both friends).
    No `phase.variant_left_cell` and no `phase.variant_stale` in the whole log.
  - Both friends have the quest at 100 after a relog, and a stranger sees no hunt.
- **The whole of s2066 passed on the release head `36aaf16f6`** (24 December, 22:01 UTC, first try, WebGPU, script classes on): every stage from 15 to 100 by play, his way back over the edge again taken for both friends.
- **On the release head 36aaf16f6 (24 December, 15:47 to 16:01 UTC):** s2066 was red by faults of the scenario. The second walk itself is shown: his crossing back was taken at 15:50:53.702 for both
  friends, he spoke 21 units from the stop, no `phase.variant_left_cell`, no `phase.variant_stale`. Stage 70 (the third way and the werewolves) and stage 80 (the heart) are not shown: the
  scenario had put one friend 560 units from Rolf, which holds him, and set 70 by hook. Played again and shown at 22:01, above.
- **Seen in that run, left for January (OT3-3444):** when `trackerScript` turns the third walk into "follow the player", he starts from the end of his second walk, about 2,400 units back, and is with the
  friends again after about 10 seconds. The server gives a copy that a quest had put somewhere no present place to start from, only the last one it filed. No quest stops: from stage 60 on
  nothing asks for Rolf, and in the first run, where he did not follow at all, both friends reached 100. By the code Urvel Dulni (Tribunal, the Shrine of the Dead) does the same inside one room.
- **Live:** 8093645c has the same gap in the code (read only), but script classes are off there, so nobody meets it.
