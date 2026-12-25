# 2283: a friend who drowned in the Puzzle Canal before the leader did still saw the way shut

- **Where:** Vivec, Puzzle Canal, Center (the Temple's pilgrimage), in a party. Not changed; see below.
- **What the player sees:** two friends stand at the water. The one who follows lets themselves drown first. They are healed, as they should be, but the force
  field stays and no bridge comes. To them the riddle looks broken. When the leader has drowned too, both see the way open.
- **Cause:** a friend beside the leader sees the leader's world ([812](812-leaders-houses-flickered-for-a-friend.md)). The way that the friend has opened is
  kept for the friend, but not shown while they follow. Most things that a player opens in the world belong to a quest's stage, and a friend at the same
  stage gets them as well. The canal has no stage for the drowning. Of the machines without a stage it is the only one that closes a way (*by reading*).
- **What helps:** the leader drowns too, the leader takes over the friend's world (Sync Up), or the friend leaves the party for a moment (*by the rule in the code, not played*). The friend's own
  way is open then, also after a login.
- **The other way round:** when the leader has opened the way, a friend walks through without drowning. The shrine still counts for each on their own click.
- **Severity:** low. **Who:** a party in which somebody other than the leader tries it first. The same on the live build (by reading).
- **A mend, not made:** show a way that a character has opened (`analysis.wayOpened`, finding [886](886-puzzle-canal-closed-after-login.md)) to that character
  also while they follow. It touches the rule of whose world is seen, so not two days before a release.
- **Evidence:** played with two model pages on the real server and the retail script: all five things were sent back to the friend. What the page
  then draws is read from its code. Not seen in the game. Plane OT3-3406.
