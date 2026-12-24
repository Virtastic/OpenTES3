# 1100: a party invite the friend missed stayed as a dead card, and the next one was not told

- **Where:** `server/src/core/social.ts` (`sendFriendList`, `partyInvite`), `openmw/files/data/scripts/mp/social.lua`
  (`MP_FriendList`, `MP_PartyInviteReceived`).
- **What:** a party invite is good for two minutes. A friend who missed it (in a dialogue, in a shop, away from the
  keyboard) kept its card in Social for the rest of the session; Accept answered "That invitation has expired." and the
  card stayed. When the leader invited them again, nothing was said and nothing changed on the screen: the client took the
  new invite for the old one. The leader read "Party invitation sent." each time.
- **How to reproduce:** two accounts; A invites B; B waits more than two minutes; A invites B again. B's chat shows one
  line, not two.
- **Who:** anybody who does not answer the first invite in two minutes. **Severity:** high, it is how two people start to
  play together.
- **Root cause:** the snapshot the client rebuilds its panel from (on every change and every ten seconds) carries friend
  requests and world invites, but not party invites. Those were only ever added, by their own event, and the client told
  one only when it held none from that player.
- **Fix (OT3-2147):** the snapshot lists the party invites that can be answered now (none in creation, none while in a
  party, none from a blocked player), and the client rebuilds its cards from it. An invite sent when none stood is marked
  `fresh`, so it is told even in the seconds before the old card has gone. A refused Accept sends the snapshot at once.
  One that still stands is not told twice.
- **Proof:** `partyinvitelive.test.ts` (4 tests) and the Lua runner (9 checks, 6 failing before). In a browser: s2081, passed on `65b8c54f`, 24 December.
- **Ships with:** both halves: the server image and an engine rebake. An old client ignores the new fields; a new client
  on an old server behaves as before.
