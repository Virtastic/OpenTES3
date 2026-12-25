# 1707: a duel with a body on the ground turned an ordinary death into one that was agreed to

- **Where:** `server/src/core/pvp-consent.ts` (`duel`), `server/src/server.ts` (the mail's `downed`).
- **What:** a player killed by a monster lies there for a minute. In that minute they and a friend could challenge each other,
  and the duel began. The respawn ended it at once: the friend "won the duel", and the death counted as a duel death. The
  weakness for dying twice within five minutes was waived.
- **How to reproduce:** die twice within five minutes at level 5 or above, and agree on a duel with a friend while lying there.
- **Who:** anybody with a friend beside them. **Severity:** low.
- **Root cause:** the duel never asked whether either of the two was dead. The mail asked only for the downed state, which the live
  world has switched off, so a corpse could send and collect letters. Trade and travelling after the leader were mended by 370 and 802.
- **Fix (OT3-2796):** no duel begins while either lies dead or down, whoever asked first. The mail asks the same question.
- **Proof:** `pvp-consent.test.ts` (two tests "finding 1707", failing before). Not played.
- **Ships with:** the server image. The live build 8093645c has the fault.
