# 1114: what a player said while muted by staff was handed to everybody who joined after the mute

- **Where:** `server/src/server.ts` (`chatCtx.history`, `replayChat`).
- **What:** a moderator mutes a player for ten minutes for insults. Nobody hears them. When the mute runs out or is lifted,
  everybody who logs in or reloads the page gets those insults in the last lines of Global and World, with the name.
- **How to reproduce:** mute an account, let it write on Global, lift the mute, join with another account.
- **Who:** everybody who joins until 200 newer lines have pushed them out (60 are shown). The guild and fellowship channels too.
  **Severity:** medium: the mute undoes itself, for exactly the lines it was given for. **Live:** not looked for.
- **Root cause:** every line was kept for the replay. The replay leaves out whoever is muted *at that moment*, which is
  right for a player's own mute list and wrong for a mute that ends.
- **Fix (OT3-2318):** a line said under a staff mute is not kept. The moderation trail is written before and still has it.
- **Not changed:** lines of somebody you had muted or blocked yourself can appear at a later login once you lift that.
- **Proof:** `chathistory.test.ts` ("... muted by staff ...", failing before; a line said after the mute is still replayed).
- **Ships with:** the server image. No engine rebake.

## Reports, mutes and blocks: what happens now

The party, open trade, chat, whisper, duel, trade, friend request and report lines below were seen on a real server with two
clients in a party (a probe that is not kept); the rest is read.

**A block does not end anything two players already share.** Whether it should is a product decision.

| Shared at the moment of the block | Now |
|---|---|
| Friends, friend requests, "come to me" invites | ended, both ways |
| The same party | stays. They do not hear each other in party chat, but each still sees the other's bars and place in the party frame, on the map and compass, shares quest credit, and gets the leader's Follow card |
| The same fellowship or guild | stays; neither hears the other there |
| An open trade | stays open and can be completed |
| A trade question that waits for an answer | gone; it could still be answered before [1115](1115-blocked-player-opens-the-trade.md) |
| A running duel | goes on to its end |
| A waiting party or fellowship invite | the card stays until it is used; it then answers "no such invite" |
| Letters already in the mailbox | stay |

**After a block**, new contact is refused either way and never says that a block is the reason: friend request and trade
"nobody by that name", party and fellowship invite "not online", duel "nobody by that name here", letter "no character by that name". A whisper looks sent and is
not delivered. Say, World, Global, guild and Novice lines are not heard, live or in the replay.
One exception: asking a blocked party member to come to you answers "blocked"; that feature is off (`[social] summonFriend`).

**A mute** by a player lasts until they lift it and covers chat only; a letter from them is refused too. A staff mute says how long and
why, ends by itself to the second, and the player is not told when it ends.

**A report** can name somebody who is offline, by account or character name; it needs a reason, an invented name is refused, and
it can be sent about somebody you have blocked. The same name again within 30 s, or a sixth report in ten minutes, answers "too soon".
