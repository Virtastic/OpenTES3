# 1117: a muted player was never told that the mute is over, and a held account was told it may be because it is new

- **Where:** `server/src/core/social.ts` (`sweepMutes`), `server/src/l10n/en.json`.
- **What:** (1) the start of a staff mute is said, with its length and reason; its end was not, so a player had to try. (2) Five texts
  (selling, dropping, a letter, a trade twice) gave "a new account's first day" as a possible reason.
- **Who:** muted players; accounts under a moderator's review. **Severity:** low.
- **Root cause:** (1) a timed mute simply stops counting, nothing happens at that moment. (2) New accounts have not been held since
  OT3-1102; the texts were not changed with it.
- **Fix (OT3-2357):** (1) "Your mute is over: you can chat again.", once, to that player only, within 2 s of the mute running out or being
  lifted. The end of a review hold is already said the same way (`srv.staff.quarantine_lifted`), so this is no new kind of notice.
  Somebody who is offline at that moment is not told later. (2) The texts name the moderator review only.
- **Proof:** `muteover.test.ts` (failing before), `l10n.test.ts`.
- **Ships with:** the server image and an engine rebake (the texts are in the client).
