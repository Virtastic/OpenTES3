# 2033: the simulator told the server where every player stands in every frame, and the server threw it away

- **Where:** `scripts/mp/avatars.lua` (`avatarStreamTick`), `scripts/mp/avatar.lua` (`mpAvatarApplied`); dropped in `server/src/net/connection.ts`
  (`handleAvatarMoveBatch`).
- **What:** when a player's own game decides where they stand (`[limits] clientAuthority`, on by default), the simulator puts their body where the server says, and
  the server drops the simulator's word about it whole. The simulator went on making it: for every player in every frame an event from the body to the global
  script, and two entries with place, view, speed and stance.
- **Who:** the simulator, for each player, so everybody in a full world. **Severity:** the same for every player:
  one or two players cost 0.05 to 0.09 ms a frame (`av.avatarStreamTick`, build
  65b8c54f, s1011, without the mend), so 100 players 3 to 9 ms of 50 if it grows with their number (not measured). The live build 8093645c has it (read).
- **Fix (OT3-3245):** where the owners place their bodies neither is made any more. With `clientAuthority = false` all is as before.
- **Left:** the checks for drowning, falling through a floor and the owner's water still run in the same step. The stand-in simulator of `server/bots/swarm.ts` still sends the
  stream; the server drops it there as well.
- **Proof:** the Lua runner with the real scripts: 100 inputs to a placed body were 100 events, now none; ten frames were ten entries, now none; both unchanged
  where the simulator moves the bodies. That the server drops the stream: `server/test/wowmovement.test.ts`. Peer image rebuild (its Lua). Not run in a
  simulator: `[mp] sim lua` of the noon build of 23 December (finding 2032, without this mend) names `av.avatarStreamTick` and `mpAvatarApplied` if they are among the
  dearest sixteen; the final build should not.
