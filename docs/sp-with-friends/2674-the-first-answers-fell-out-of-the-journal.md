# 2674: the journal forgot the first things people had told

- **Where:** `server/src/core/quests.ts` (`MAX_TOPIC_LOG`).
- **What the player notices:** the journal's Topics tab keeps every answer somebody gave, with who gave it. After some forty hours of talk the oldest are gone at the next login: the way to a cave asked for in the first week is not
  under its topic any more.
- **Who is affected:** everybody who talks to people, alone or with friends. **Severity:** low (they can be asked again, if they still live).
- **Root cause:** 2,000 answers were kept, and with one more the oldest went without a word. The three content files have 17,015 different answers to 2,096 topics, many of them only for other races, houses and ranks.
- **Fix (OT3-3665), the first half:** 10,000 stay on record, so nothing more is dropped. About 75 bytes each, 0.75 MB if they are ever all used. The record is written whole each time, and an account
  over 2 MB is noted in the log (`doc_size`).
- **Fix, the second half:** the login still brings the newest 2,000, and says how many older ones there are. The page asks for those, gets them in parts of 400 as fast as the line takes them, and enters the oldest first, 40 a frame
  (before, all 2,000 went in in one frame of the login). If nothing comes for 15 seconds, the newest go in alone, as before. By reckoning the tab of a very long game is complete some five to ten seconds after the character stands
  there; until then it is short. An answer heard in those seconds stands above the older ones under its topic until the next login. An older page asks for nothing and has the newest 2,000.
- **Proof:** `server/test/longgamelists1958.test.ts` "finding 2674": all on record, 2,000 told, the older ones in parts and in order; Lua runner "finding 2674" (five checks). Written, not run. Not played. What has been dropped does not come back.
- **Needs:** a server rebuild for the first half, an engine rebake (client Lua) and the server for the second. The live build has it.
