# 2283: a friend who drowned in the Puzzle Canal before the leader did still saw the way shut

- **Where:** Vivec, Puzzle Canal, Center (the Temple's pilgrimage), in a party. Fixed in January, see below.
- **What the player sees:** two friends stand at the water. The one who follows lets themselves drown first. They are healed, as they should be, but the force
  field stays and no bridge comes. To them the riddle looks broken. When the leader has drowned too, both see the way open.
- **Cause:** a friend beside the leader sees the leader's world ([812](812-leaders-houses-flickered-for-a-friend.md)). The way that the friend has opened is
  kept for the friend, but not shown while they follow. Most things that a player opens in the world belong to a quest's stage, and a friend at the same
  stage gets them as well. The canal has no stage for the drowning. Of the machines without a stage it is the only one that closes a way (*by reading*).
- **What helps:** the leader drowns too, the leader takes over the friend's world (Sync Up), or the friend leaves the party for a moment (*by the rule in the code, not played*). The friend's own
  way is open then, also after a login.
- **The other way round:** when the leader has opened the way, a friend walks through without drowning. The shrine still counts for each on their own click.
- **Severity:** low. **Who:** a party in which somebody other than the leader tries it first. The same on the live build (by reading).
- **Fix (OT3-3406):** a way that a character has opened for good (`analysis.wayOpened`, finding [886](886-puzzle-canal-closed-after-login.md)) is shown to that
  character as their own world has it, also while they follow a leader: at the moment they open it, in every picture of the room, and as a party begins or ends. The
  leader's room stays as the leader has it, and nobody is given the way by a friend's drowning. By the retail scripts this is the Puzzle Canal alone.
- **Left:** the simulator still has the friend's body in the leader's room. Nobody fights there, and a player's place comes from their own page (*by reading*).
- **Proof:** `server/test/canalfriend2283.test.ts`: two model pages on the real server. Not played in the game. **Needs:** peer image (server).
- **Evidence before the fix:** played with two model pages on the real server and the retail script: all five things were sent back to the friend. What the page
  then draws is read from its code. Not seen in the game. Plane OT3-3406.
