# 391: an unclaimed letter from an erased character expired back to the ghost

- **Where:** `server/src/persist/mailstore.ts` (`eraseCharMail`, `MailStore.expire`).
- **What:** when a character is erased, letters they wrote keep their items for the recipient
  (`from_name = '(deleted)'`), but their expiry stood. If the recipient did not collect in time, the
  sweep "returned it to its sender": `to_char` became the erased character's id, a mailbox no one
  can open. The items were gone for good.
- **Reproduce:** A mails B 3 gold, A's character is deleted, B does not collect before the expiry.
- **Who:** friends who mail items and then delete a character (a reroll). **Severity:** low (item loss).
- **Fix:** the erase clears `expires_at` on the writer's unclaimed item letters; `expire` never
  returns an item letter whose sender is `(deleted)` (it clears the expiry instead), which also
  covers rows erased before the fix. Letters already returned to an erased id stay stranded; staff
  can find them with `SELECT * FROM mail WHERE to_char NOT IN (SELECT id FROM characters)`.
- **Proof:** `server/test/mail.test.ts` "finding 391" (2 tests, failed before the fix). Server only:
  peer (tier2) rebuild, no engine rebake. OT3-1759.
