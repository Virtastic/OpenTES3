# 2069: a party ended beside the quest person they led, and for all but one he was nowhere

- **Where:** `server/src/phase/escort.ts` (`partWays`).
- **What the player sees:** two friends lead a pilgrim. One of them has once killed somebody in this place. One leaves the party, and the pilgrim is gone from the other's screen, or from their own: he is not beside them
  and not at home. It stays so for as long as both stay there. Once they walk away and come back he is there again; nothing is lost.
- **Root cause:** a party sees one world. When it ends, each sees their own again, and these differ here. The walk's copy of the pilgrim stands in one of them. The rule for friends who part on the way
  ([1186](1186-leaving-the-party-in-the-middle-of-a-walk.md)) waited until one of them was away from him, because "beside him nothing changes on anybody's screen". That holds only where the worlds are the same.
- **Who:** friends whose worlds differ in the cell (somebody dead, hidden or moved for one of them), who leave the party beside an NPC they lead. **Severity:** low to medium: it looks as if the quest person were lost.
- **Fix (OT3-3416; written on 23 December as b1b0c75cd, taken over):** whoever stands beside him, does not see the copy and is in no party with anybody who does, parts from the walk at once. If it is their quest as
  well, he follows them in a copy of their own from where he stood. If they only came along, he is at his place again in their world.
- **Proof:** `server/test/partedworlds2069.test.ts` (who has killed: the leader or the friend; who leaves: either; at home and in a room on the way; a friend who only came along; who stayed in the party goes on).
  `server/test/escortmix.test.ts` with `ESCMIX_WORLDS=1` found it. Not played.
- **Needs:** peer image (server).
