# 2464: sent on by his own script, he stood still

- **Where:** `server/src/core/scriptorders.ts` (`handle`, the order that ends an escort).
- **What the player notices:** after the five Profane are dead (`TR_ShrineDead` 50) Urvel Dulni says his line at the shrine and stays where he is. The shrine is never cleansed,
  stage 60 never comes, and talking to him again gets the same goodbye.
- **Who:** by the code, everybody who plays Tribunal's main quest alone, with script classes on. With a friend beside them the friend's page sends the same order a moment later,
  and that one walked him. Rigmor Halfhand (`BM_Trial` 105, sent to the wolves) is sent on in the same way. **Severity:** high, a main quest stops for good.
- **How to reproduce:** take Dulni along to the Temple Shrine, alone, kill the five, let him speak. The server counts `ai.escort_ended` and no `ai.forwarded`.
- **Root cause:** an AiTravel or AiWander to somebody who follows the player says that the following is over (OT3-271). The server ended it and dropped the order. For "stay here"
  that is all there is to do. A walk was gone with it: no body walked, nobody was noted as waiting for the arrival (703), and `dulniScript` asks GetAIPackageDone for good.
- **Fix (OT3-3456):** the following ends as before; an AiTravel is then judged again as the script's first word to whoever stands there now, on the same road as every other walk.
  Away from his home that is the copy that stands up in his place; until it is there the walk waits in the line of finding 1400. At his home the player gets a copy that walks
  (1360), and the one everybody sees stays. AiWander is unchanged. AiEscort with the player is a following and never came this way.
- **Who else is sent on while following**, from all scripts and dialogue results of the three files: Satyana (`MS_ArenimTomb` 100 and later) now walks back to her place at the
  entrance instead of stopping there; nothing waits for it. Aldam Berendus and Rolf Long-Tooth have both orders, but their walks come before the following.
- **Seen without the fix:** `s2060`, two friends, 24 December, 11:48 UTC, 65b8c54f: A's order ended the escort and was dropped, B's reached the copy. That run is red at stage 60 for
  the scenario's sake too: it left A's window open, which held him for two minutes, and moved him by PositionCell on B's page meanwhile.
- **Related:** 703, 1360, 1400, 1475 (who waits for an arrival), 271 (escorts).
- **Left as it was:** a walk that leads out of the cell he stands in outdoors is still answered by placing him there (OT3-357), as for everybody else a quest touches.
- **Proof:** `server/test/followersent2464.test.ts` (the real server, a stand-in simulator): red without the fix for one player alone, away from his home and at it; two
  friends pass with and without it. Not played; `s2237` plays Dulni and Rigmor with one player.
