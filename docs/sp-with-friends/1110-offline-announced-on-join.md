# 1110: a player set to Offline was announced to their friends as online when they joined

- **Where:** `server/src/core/social.ts` (`onJoin`, `notifyFriends`).
- **What:** the Offline setting hides a player from their friends: the friend list, the changes sent every ten seconds
  and the guild list all say offline. The one message sent at the moment of joining did not ask for the setting. A
  friend's row turned to online, with the id that whisper and trade need, until the next full list (at most ten seconds)
  turned it back.
- **How to reproduce:** B sets Offline, leaves for more than the reconnect grace, joins again: A's row for B says online.
- **Who:** friends of anybody whose stored setting is Offline. The panel has no button for it any more; the client's
  `avail:offline` command and accounts that set it earlier have it. **Severity:** medium: short, but a privacy setting.
- **"Visible to: Nobody" is not affected:** it hides the place and refuses invites; that the player is online is shown on
  purpose, and the text beside the setting says what it hides. The message carries no place. The test holds that.
- **Root cause:** `notifyFriends` was told "online" by the join and passed it on; `presenceView`, which every other surface
  uses, asks `isAvailable`.
- **Fix (OT3-2274):** `notifyFriends` says nothing about an arrival that is hidden. Choosing Online again is still said.
- **Proof:** `socialux.test.ts` (the 1110 test, failing before).
- **Ships with:** the server image. No engine rebake.
