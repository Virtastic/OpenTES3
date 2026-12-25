# 1956: a lent death took with it what the friend's own quest had done

- **Where:** `loan` in `server/src/phase/respawndead.ts`, called by `release` in `server/src/phase/fork.ts` and by `lendDeath` in `server/src/server.ts`.
- **What:** you kill somebody in a private fight and your friend only stands by. By finding [1180](1180-friend-lost-the-giver-my-quest-killed.md)
  the friend sees the body for as long as they stay, and has the person alive again afterwards. If the friend's own quest had done something to
  that person before, it was undone: a thing they had already handed over was on them again, a thing the quest had given them was gone, and
  somebody the quest had moved within the place stood where they were at first.
  The same for whoever stands by when an enemy whom another player's quest needs gets up again (finding 1470).
- **Who:** a friend or stranger who strikes no blow, and only with somebody a quest has given or taken something, or moved within their own
  place. Somebody a quest has brought into the world dies another way, where the friend's record is not touched. **Severity:** medium: rare, but
  for good, and a thing of a quest can be missing or be there twice.
- **Since when:** with finding 1180, not in the live build.
- **Root cause:** a character's record of a person is in layers, and `dead` ends all below it. That is right for a death of one's own. A lent
  death was written the same way, and when it ended the whole record of that person was cleared.
- **Fix (OT3-3251):** the loan remembers what lay there (`was` in `respawnDue`) before the death is written, and puts it back when it ends. An
  older server reads the same file and leaves `was` alone.
- **Covered since:** somebody lured over the border of their own outdoor cell and killed there: finding [2230](2230-a-lent-death-over-the-border.md).
- **Proof:** `server/test/lentdeath1956.test.ts` on the real server with made-up tables: moved, given a thing, moved and taken a thing from.
  All three failed before the fix. 135 neighbouring tests (1180, 1470, 1468, 1721, private fights) pass with it. No retail quest has been played for it, and nothing in a browser.
- **Ships with:** a peer image build (server only). No engine rebake.
