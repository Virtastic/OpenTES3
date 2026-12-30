# 2545: who had left Carnius's last fight on the old build found him calm

- **Where:** `server/src/core/stuckrepair.ts` (`LINE_FIGHTS`). **Ticket:** OT3-3413. **Severity:** low. Read, never met in a game.
- **Who:** characters who heard one of these lines on a build before finding [1379](1379-carnius-calm-after-a-broken-off-fight.md) and died, left
  or closed the page: Carnius Magius (CO_13 40), Toralf (CO_13a 30), Mastrius (VA_VampCurse 90).
- **What:** 1379 keeps such a fight from the line on. Their line was said before that. He stands calm, and no line begins the fight again;
  the way on was to strike a peaceful man.
- **Fix:** at the login the fight is written into the record when the stage is exactly the line's, he is not dead for them and the record
  has no fight with him. From then on it is as in 1379. A friend who was only credited with the stage gets it as well: in the original he is
  hostile at that stage.
- **Not mended, on purpose:** Hairan (MV_InnocentAshlanders 75): Tinti writes the same stage without a fight, so the record proves nothing.
  Lucan Ostorius (MV_ThiefTrader 90): a script places him, and the old build kept no body of his (see OT3-3367).
- **Proof:** `server/test/questattacks1379.test.ts` and `stuckrepair942.test.ts`, "finding 2545": red without the fix. Server only (peer image). Not played.
