# 687: two friends who each fought the same NPC and then met lost one of the two fights

- **Where:** `server/src/phase/fork.ts` (`gather`, new `mergeMet` and `merge`),
  `openmw/files/data/scripts/mp/variants.lua` (`rehome`).
- **What:** a private fight belongs to a world, and a world has room for one fight. Two players who strike the same
  quest NPC while each stands in a world of their own (they are no party yet, or the leader is away and their stories
  differ, finding 684) have a copy of him each. When they then come to share a world (they form a party, or the leader
  walks in), only one fight could stay in it.
  - The other lost its people, and the 2 s sweep dropped it as abandoned. Which one stayed was chance: if the copy with
    15 health left was dropped, the opponent stood there with the 80 of the other one.
  - A second opponent of the dropped fight stood whole again in the world, no longer fighting anybody.
- **Live:** not looked for.
- **Reproduce:** `server/test/groupmeet687.test.ts` (two and three friends).
- **Who:** friends who party up in the middle of a fight, parties of three or more that split. **Severity:** medium.
- **Fix:** two fights whose people stand in one world become one. Every opponent comes along with his wounds, and everybody
  who stands there is in all of it, as a friend who walks in is (finding 682). One that both were fighting is there once,
  as the copy with less health left, so no blow of the one who was further is lost. If he fell in one of the two, he
  is dead for who was there and for nobody else (finding 693).
  - The sim peer gets the order to move a copy before the cell state that leaves the other one out. The copy that stood
    in that place stayed standing there, and nothing could end it. The one that moves in now replaces it.
- **The rule chosen:** the copy with less health left stays. The other choices were worse: two copies of one man in one
  room cannot be told apart by a client, and the older or the leader's copy can be the whole one. It fits DECISIONS-V2
  (OT3-644: a private fight belongs to the attacker and the party members who share it), so no new decision is needed.
- **Not covered:** blows are not added up (80 of 100 and 15 of 100 left gives 15, not dead). The opponent goes on with
  the player he was fighting; he turns to the other one when they strike him. A story difference between friends who
  stay apart from their leader is still 684 (OT3-2032, a decision).
- **Proof:** five tests on the running server and two checks in the Lua runner, seen failing before. Server rebuild and
  peer rebuild (the peer's Lua). Not played in a browser. OT3-2189.
