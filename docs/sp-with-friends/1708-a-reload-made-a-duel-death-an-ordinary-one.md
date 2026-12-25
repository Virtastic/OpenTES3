# 1708: a reload in the minute after a lost duel made it an ordinary death

- **Where:** `server/src/core/pvp-consent.ts` (`duelDeaths`).
- **What:** who loses a duel lies there for a minute and gets up without a penalty. A page reload or a lost line in that minute lost
  the note that the death was agreed to: they came back weakened if it was their second death in five minutes, and it counted
  towards the next one.
- **How to reproduce:** lose a duel and reload the page before the respawn.
- **Who:** the loser of a duel. **Severity:** low.
- **Root cause:** the note was kept under the session's number and dropped with the session (350: a number is used again).
- **Fix (OT3-2797):** the note is kept under the character for the same two minutes, and old ones are swept. A number used again
  brings nothing with it.
- **Left:** who stays away for more than two minutes, or meets a server restart in that minute, still gets up as from an ordinary death.
- **Proof:** `pvp-consent.test.ts` ("finding 1708", failing before), `playerleak.test.ts`. Not played.
- **Ships with:** the server image. The live build 8093645c has the fault.
