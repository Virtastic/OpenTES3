# 2200: the quest moved while the friend's page was still loading the room, and it passed them by for good

- **Where:** `creditParty` in `server/src/core/quests.ts`.
- **What the players notice.** Two friends do a quest together. The leader goes through the door, walks up to the giver and hands it in. The friend clicked the same door a second later, and their computer loads the room for
  ten seconds. When they come out inside, their journal does not have the step. The next steps do not come either: "you are behind in this quest".
- **Why.** A step goes to whoever stands beside the writer in the second it is written. Until the page has loaded, the friend stands in the street for the server. By the rule "adjacent" (the default) whoever lacks one step is
  refused all that follow. Finding [1560](1560-the-friend-whose-page-reloads.md) mended the same for a page that reloads or loses its line; a page that loads a room stayed in the world and was not covered.
- **Who:** every party with one slow computer or line, at every door with somebody to talk to behind it. **Severity:** high for the evening: nothing is destroyed (the friend can take the step alone in their own
  world), but from then on the two are not in the same quest.
- **Fix (OT3-3317, server):** a page says when it goes through a door (`UiBusy` "loading", since OT3-278). A step taken while a friend is on the threshold waits, and is theirs when they come out where it was
  taken (the same cell, or an outdoor neighbour), in order, with all that the line gives, by the machinery of 1560. All refusals of [party-credit-rules](party-credit-rules.md) hold as before.
- **At the end of a walk** somebody who fell behind keeps the NPC (finding [1600](1600-the-friend-who-fell-behind-on-the-walk.md)). If the kept step ends the quest for them as they come in, the NPC no longer waits for them.
- **At most 60 seconds from the step.** That covers a second door behind the first. The next steps of the same quest wait behind it, also one the leader takes in the street again; other quests do not. If the page closes meanwhile, what was taken
  at the friend's side is theirs when they are back (1560), what was taken behind the door is not.
- **Not for:** somebody who comes out elsewhere, who had not gone through a door yet, or who had left the keyboard for five minutes. They get the line about being behind, as before.
- **Not at Almalexia:** her script shows her only to a journal below TR_SothaSil 70, and her death writes 100. Whoever was away for both, at the door or with a page that reloads (1560 had this too), would have had the end without
  ever seeing her, and her body has the only way out of the city. They get neither. As long as the leader is in the city she is dead for both; once the leader has gone she comes for them, with a body of their own (`almalexia2200.test.ts`, to the band in the pack).
- **Left:** a page that crashes in the door comes back in front of it: nothing waits then. Recall, a strider and "Follow" send no such word. The death itself is not shared (as in 1560 and
  [693](693-away-member-loses-boss.md)): they have the step, and in their own world the enemy still stands.
- **For the maintainer, January: should the kill itself come with it?** Since 693 a death belongs to who was in the room, so that somebody who had fallen and woke elsewhere does not lose the boss. A friend whose page loads the
  room at that second is treated the same: they get the step, but not the kill, the body or its loot, and the enemy stands there for them alone. The server can now tell the two apart, because the friend at the door has said so.
  Recommendation: yes, for a friend who clicked the door before the enemy fell and comes out in that room within 60 seconds, and whose own quest stands at the same step; they then have the kill and a body of their own, as if they had been
  in the room. Not for anybody else, and not before a test with each kind of boss (a private fight, one that a door counts, one that a quest brings in). Until then nothing is lost: they can still fight the enemy themselves.
- **Proof:** `server/test/slowdoor2200.test.ts`, six tests on a real server with model pages; the three that credit failed before. `reloading1560.test.ts` and `comeandgo1560.test.ts` unchanged and green. Not played in a browser.
- **Needs:** a server rebuild only.
