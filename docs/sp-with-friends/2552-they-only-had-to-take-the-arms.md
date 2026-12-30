# 2552: they had nothing to say and everything to do, so the leader's dead lay there instead

- **Where:** `needsHere` in `server/src/server.ts`, `speakersIn` in `server/src/core/content-table.ts`, the table scanner. Only with `[rules] partyTarget = "story"` (finding [2270](2270-the-hero-leads-and-they-are-all-gone.md)), which is off by default.
- **What the players notice.** A hero who has finished the game leads a beginner. With the switch on, the room is the beginner's while somebody there has their next word or has to die for them. Four quests of 750 still stopped beside the leader:
  - *CO_13a 20:* five of the six Nords only take their arms. They write no stage, so they did not count, and lay dead as in the leader's story.
  - *MS_BattleBots2:* Ignatius's robots only have to fall; his own script counts them. They were scrap already.
  - *BM_BearHunt2 10:* the Skaal trackers. Their own script counts their deaths until there are ten, and three of them stand in the world from the start.
  - *CO_9a 40:* Tirvel Balen follows the player to the wolves. She has said her last word by then, and the leader's Tirvel is dead.
- **Severity:** medium with the switch on; without it the whole of 2270 applies.
- **Fix (OT3-2380 part B):** the scanner writes `story-parts.json`: who has something to do in a quest at which stages without writing one. Lines that take or give a thing, set something or walk with the player, for a stage with a first and a last number; deaths a
  speaker's script counts for their lines; deaths counted in a global until enough have fallen; deaths a script sees by the health. By reading, some 50 people of the three files. For them the room is lent like for a next word.
- **Stays:** the two other quests of the six, B2_AhemmusaKill and B4_WarLoverKill, are murders that no quest asks for. The beginner does them in their own world, without the party.
- **The switch stays off.** Turning it on for players is a separate decision; first it should be played in a browser (OT3-3432). Without the new table it works as before.
- **Proof:** `lentparts2552.test.ts` (real server with made-up tables, and the retail files), `questscan.test.ts` "story parts". The 750 plans were not run again. Not played.
- **An image without the table is refused:** `story-talk.json` and `story-parts.json` are on the lists of `server/tools/build-tables.sh` and `deploy/lib/verify-images.sh` (`configcheck-images.test.ts`, not run). The scan always writes both.
- **Needs:** peer image with new tables.
