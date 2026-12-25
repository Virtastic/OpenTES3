# 2571: "Looking for a party? Press O to open Social." stood on after O

- **Where:** `play/index.html`, `openSocial` and the prompt toast (`omwPromptShow`, OT3-278).
- **What:** a player below the Novice level who leaves the Census office without a party gets this message for 25 seconds. O opened
  Social, but nothing took the message away: it stood on until its time was up. The follow offer's message did the same.
- **Who:** every new player, seen by the maintainer on the live game, 2026-12-24. It comes again after each later visit to the
  office below that level (`onCellChange` in `server/src/core/social.ts`), though its comment says once. **Severity:** low.
- **Mended (OT3-3477, the maintainer, 2026-12-24; page only; not yet run, built or played):** the advert is gone. On the way out of the
  office only somebody who is waiting for the player is named (a party invite, a friend request), also one who comes within 25 seconds.
  Opening Social takes any such message away. A trade ask stays, because Y and N answer it. `promptgone2571.test.ts`.
