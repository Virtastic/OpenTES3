# 151: a party follow accepted after the leader moved on landed the member wherever the leader went next

- **Ticket:** OT3-1622 (child of OT3-1063). **Severity:** medium. **Status:** fixed, unbaked (server).
- **Where:** `server/src/core/social.ts`, `offerFollow` / `partyFollow` (group travel, OT3-79).
- **What:** after the leader takes a silt strider, boat or guild guide, each party member in the departure cell is offered to follow for the leader's fare, and the offer lasts 60 s (`FOLLOW_TTL_MS`). A yes sent the member to the leader's spot at the moment of the yes. A leader who had gone on in the meantime pulled the member along: through a door into a house or dungeon that is still locked in the member's world, onto a second strider or guide trip, or to a Recall mark. The member paid only the first trip's fare.
- **Reproduce:** A (leader) and B in a party at Seyda Neen. A takes the strider to Balmora, then at once the Guild of Mages guide to Ald-ruhn. B clicks "follow" within the minute: B lands in Ald-ruhn's guild, having paid the strider fare only.
- **Who is affected:** any party that travels together. In the single-player game a ticket takes you to where the strider goes, and nowhere else.
- **Root cause:** the offer stored no destination. `partyFollow` read the leader's live cell and position.
- **Fix:** `offerFollow` records where the trip set the leader down (the accepted cell change's `lastDeclared`). On a yes, while the leader is still in that cell, the member lands beside them where they stand now (as before). Once the leader has left that cell, the member lands where the trip ended. The leader's combat state then no longer blocks the follow, and the deny-cell rule is checked against the landing cell.
- **Proof:** `server/test/partytravel-honest.test.ts` 10/0. The new "leader has gone on" test fails on the old code. social, socialux, socialconcurrent and followerreach pass 29/0, and tsc is clean.
