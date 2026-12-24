# 1101: the visibility setting showed "Friends" after every login although "Nobody" was in force

- **Where:** `server/src/core/social.ts` (`sendFriendList`), `openmw/files/data/scripts/mp/social.lua` (`MP_FriendList`),
  shown in Social > Settings.
- **What:** a player who once chose "Nobody" stays that way: the server keeps it. Their own panel says "Friends" from the
  next login on. Every friend who invites them reads that they are not online, and a new friend's request finds no such
  player, with nothing on either side to say why.
- **How to reproduce:** Social > Settings > Nobody; reload the page; open Settings: "Friends". A friend's party invite is
  refused.
- **Who:** anybody who ever changed the setting. **Severity:** medium: rare, but the two cannot find each other and cannot
  find out why.
- **Root cause:** the client starts at "Friends" and only heard its own changes; nothing told it the stored value.
- **Fix (OT3-2190):** the snapshot carries the player's own stored visibility and availability, and the panel shows those.
- **Proof:** `partyinvitelive.test.ts` (the 1101 test) and the Lua runner, both failing before. In a browser: s2081, passed on `65b8c54f`, 24 December.
- **Ships with:** the server image and an engine rebake.
