# 1847: in one fight with more than 64 people the 65th had no body to search, and the boss stays dead for them

- **Where:** `server/src/core/worldstate.ts` (`deaths[].by`, `keepKillersBody`, `MAX_FORK_CORPSE_CHARS`).
- **What:** everybody who fought a quest's enemy has him dead for good. When he stands again for others, two game hours later, each of them gets a
  copy of the body. The list of fighters was cut at 64. Up to then everybody could search him where he lay; afterwards the 65th found
  no body, and with it went whatever they had not taken: a key, the Daedric Crescent, the ordinary things.
- **A quest was not lost this way:** what a quest asks for and he carries by his own record was handed to all 70 in the test, before the fix too.
- **How to reproduce:** seventy people kill Dregas Volar together, wait until he stands again, and then search him.
- **Who:** the players of a full world at the same boss. **Severity:** medium. **Live:** no copy for anybody there (finding 1720 is not in it; read).
- **Fix:** the list holds as many fighters as the simulator names (1024, finding 1876). A later kill leaves up to 256 earlier copies with only ordinary things
  on them, one full world; it was 64. Copies with something there is one of are not limited (finding 1846).
- **Proof:** `server/test/bossbody1720.test.ts`: seventy players on the real server, a second kill in between; the 65th fails on the code before.
  Not played in a browser. Server rebuild.
- **Ticket:** OT3-3152.
