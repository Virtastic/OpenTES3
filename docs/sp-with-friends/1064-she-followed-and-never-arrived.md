# 1064: she followed, and never arrived

- **Where:** `openmw/files/data/scripts/mp/companion.lua` (`followedPlayer`), `scriptorders.lua` (the follow/escort branch), `actors.lua` (`aimAt`).
- **What the player notices:** the Imperial Legion, Radd Hard-Heart's contract about Jocien Ancois (`IL_RescueHermit`). Assaba-Bentus comes along, but at the
  end of the way nothing happens. Stage 30 never comes, and Zennammu does not give Jocien up: she asks for at least 30.
- **Who:** by the code, everybody, alone or with friends. The live build `8093645c` has the same lines in `companion.lua`. **Severity:** high for this quest; it is no
  main quest, and nothing is lost.
- **How to reproduce:** take the contract, agree with Assaba-Bentus (topic "mabrigash"), walk her to the place. Not played yet.
- **Root cause:** her line gives `AiFollow player 0 85344 -3536 640`. `assabaScript` waits for `GetAIPackageDone`. Its second way asks for `xPos > 84700` and
  `xPos < 83700`, which is never true (a slip in the original). The page tells the simulator that she follows, but not where to: only an Escort carries its place.
  So she never arrives.
- **Seen:** the party trial of 24 December, 07:54 UTC, on `65b8c54f`: the server and the simulator got her as a plain
  follower (`actor.follow_claim ... "escort":false`, `aimAt assaba-bentus ... (escort=false)`).
  Nobody walked her to the place there.
- **Ways on in the game's data (read, not played):**
  - With Zennammu, Mimanu Zeba-Adad and Mamaea Ashun-Idantus all dead, Jocien's greeting writes 70, and Radd pays in full (100).
  - If Jocien is dead, Radd writes 200, disposition -20.
  - Either opens his next contract (Dandsa). Until then his "orders" stay at this one. Promotion does not ask for the contract.
- **Who else (read):** every other script that waits for "done" without ordering a walk itself, and writes a stage, has a second way: the player's cell, or a
  distance. Three of them are main quest, and there the second way works: `A1_7HuleeyaInformant` 20, `B2_AhemmusaSafe` 40 and `B3_ZainabBride` 47
  were each written by their own script for one player alone (`s2238`, 109ab2100, 24 December, 13:21 UTC, `z0walk-on.out` 101 to 103).
- **Fix:** open, **decided: January.** The place has to travel with the Follow, and the simulator's "done" has to reach the page that owns the follower. It touches
  everybody who follows, so a failing test, a second reader and a played round come first. Engine rebake and peer rebuild.
- **Proof:** none yet. Read in the code and in the retail script, plus the log line above. OT3-3457.
