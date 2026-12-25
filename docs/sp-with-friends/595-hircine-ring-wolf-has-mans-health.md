# 595: the wolf made by the Ring of Hircine kept the man's health, and the server flagged the change

- **Where:** `server/src/core/playerstate.ts` (`newBase` in the bar claims; the change-of-form cure cause).
- **What:** a werewolf's maximum health is twice the man's and its maximum magicka is 0. With the Ring of Hircine
  the server refused both changes as an implausible step. The body that fights kept the man's maximum, and each use
  of the ring put marks on the account.
- **After a relog in that form (by reading, not played):** the client takes the record's maximum for a wolf's, so
  the change back halves the man's. The server accepts a drop of up to 60 points, so a character with a maximum of
  120 or less would keep half of it for good.
- **Who:** anyone who uses the ring. **Severity:** medium.
- **Reproduce:** wear the ring, answer Yes, read `base_step` in the server log and the maximum in the record.
- **Root cause:** the server knew a werewolf by the disease ("werewolf blood") or `PCWerewolf` 1. The ring sets a
  lycanthrope's `PCWerewolf` to -2 while it works, and it also works for a character who is no lycanthrope.
- **Fix (OT3-2019):** one rule, `canTurnWolf`: a lycanthrope (`PCWerewolf` 1 or -2, or the disease) or whoever
  carries the ring. It decides the exact doubling and halving, the magicka of 0, and that a change of form clears
  attribute damage. Anyone else's jump of the same size is still refused.
- **Proof:** `server/test/avatarstats.test.ts` "finding 595" (2 tests, both failed first). s1844 (finding 594) plays
  the ring over a relog and compares the maximum before, during and after; it is unrun. Needs a server rebuild.
