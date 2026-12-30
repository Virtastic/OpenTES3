# 2837: a refused name was explained when it could no longer be changed

- **Where:** `server/src/core/playerstate.ts` (the look sent in creation), `server/src/core/chat.ts`; the page's chat (`chatLines`).
- **What:** a typed name with a digit, a full stop or an accent ("Dr. Vel", "José"), one that belongs to somebody of the game or to
  another player, or one that reads as staff is not taken. The character goes by the account's public name instead. The server said so
  at once, but as a server line, and until creation is over the page shows whispers only. So the line appeared behind the exit door of
  the Census office, where name and look are fixed, and it read "You appear as ... **for now**".
- **What a player sees:** Jiub asks, they answer, nothing happens. The review sheet shows another name, which few will look at. Later they
  are called that for good; only the staff can change it (`/rename`).
- **How to reproduce:** a new character, "Dr. Vel" in Jiub's window, go on to the exit door.
- **Who:** new players. Live from 9 to 23 December: one of 18 characters had a refused name (a full stop). **Severity:** medium.
- **Fix (OT3-3783):** while creation lasts the line goes out as a whisper without a sender, which the page shows there (OT3-370). It is
  the same line, not one more. It says until when: "You can still change it before your papers are stamped." That is so: Name on the
  review sheet asks again, and the server takes every name until creation ends.
- **What stays:** whoever is refused a second time, in the review sheet itself, has closed it when the line appears.
  Then only the staff's `/rename` is left.
- **Proof:** `appearancefrozen.test.ts`: written, not run. Not played. Live has the fault (read in `40fbfa0f6`).
- **Ships with:** the server image alone is enough for the right moment; the new words come from the client's own table, so they need the engine image.
