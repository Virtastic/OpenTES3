# 1691: the second player to make the same spell under the same name lost it

- **Where:** `server/src/persist/recordstore.ts`, `server/src/core/m7.ts`.
- **What:** a made thing that is equal to an older one is given the older one's id. For a spell the older one can be
  somebody else's, and a spellbook with another account's made spell in it is refused (a guard against taking spells).
- **Result:** the second player's whole spellbook message was refused and noted against them, and the spell was gone at the
  next login, its gold paid. The friend who made it first kept theirs.
- **How to reproduce:** two players make "Fireball" with the same effects and the same name; the second logs out and in.
- **Who:** friends who copy a good spell from each other, and strangers with the same idea and name.
  **Severity:** high (a paid thing is lost, an honest player is noted). Live build: has it.
- **Fix (OT3-2818):** a spell is equal only to one of the same account. Potions and enchanted items still share, so that they
  stack between friends.
- **Proof:** `madespell1690.test.ts`: two accounts make the same spell on a running server and both have it in the saved
  character; asked twice, the same account gets the same id. Fails before. Server only.
