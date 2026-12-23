# 1454: Gedna Relvel grew stronger with every visitor of another level, without a limit

- **Where:** `server/src/core/scriptorders.ts` (`BY_LEVEL`, `levelGifts`); Tribunal.esm `Plague_Gedna` (MS_CrimsonPlague 140).
- **What:** her script gives her 100, 400 and 300 times the player's level in health, once. Online she is one body for everybody.
  Finding [124](124-one-shot-stat-mod-stacks-per-client.md) stopped equal amounts from adding up, and accepted that other levels do. A player
  of level 20 who loses leaves her 16,000 more, the next one of level 10 adds 8,000, and so on until somebody kills her.
- **Who:** whoever does the Crimson Plague after others have failed at it, and friends of different levels. **Severity:** medium: the
  longer nobody wins, the less anybody can. Needs `[sharing] scriptClasses`, as every script order does.
- **Fix:** she has what the strongest visitor gives her, never the sum. Her death forgets it, as before.
- **What stays:** a weak player after a strong one meets the strong one's Gedna. She is not weakened for them, because that would also
  shorten a fight somebody else is in.
- **Read beside it:** every script that adds to or takes from somebody else's numbers. Hers is the only one that goes by the player's level.
- **Proof:** `scriptorders.test.ts` "finding 1454". Read and tested, not played. Server only (peer image). OT3-2721.
