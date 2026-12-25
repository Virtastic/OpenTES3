# 2206: the leader waited one room on, and the friend who came found Almalexia dead

- **Where:** server `src/server.ts` (`beyondDoor`), since finding [2380](2380-the-house-was-gone-when-the-owner-had-gone-in.md); never deployed.
- **What the player sees:** the leader has beaten Almalexia, steps back one room and says "your turn". The friend goes in and finds her dead, with nothing to be had from the body, and the journal does not move. It stays so for as long as the leader waits there.
  Played on the real server: 20 seconds with the leader one room on, nothing; when the leader is outdoors she stands there, and the fight, the band and stage 100 are the friend's.
- **Why:** since 2380 the friend goes on seeing the leader's world while the leader is indoors beyond a door of the place, if something in it is built or shut in one of the two worlds only. People are not counted, and she is known as one. But the light she
  comes with (`sotha alma appear effect`) is switched by the same script and is a thing, so her hall counted as built otherwise.
- **Who:** parties where the leader is a step ahead. **Severity:** high: the friend is stuck and cannot know that it is the leader who must move. Nothing is lost.
- **Fix (OT3-3426, server), three parts:**
  1. 2380 holds only for a friend who stands outdoors. There are the houses, the colony and the snow doors it is for. Indoors the switched thing is mostly a notice on the wall, a light or furniture.
  2. Outdoors the friend stays in their own world when a quest of theirs still needs somebody there who is dead in the leader's: for a death, or for a word he has to say now. Also when the friend's own quest has brought or left somebody there to be killed who
     is not there in the leader's world: that is `needsHere` of finding 1802, the same question, asked with the same function.
  3. They then keep their own world until they follow the leader again: after the kill nothing is needed any more, and six seconds later they stood before the leader's body and not their own (played). It holds over a reload of the page, not over a restart of the server.
     So the leader's house, or whatever else 2380 keeps in sight, does not come back at once after the kill or the last word: only when the leader comes out, or the friend has gone out of sight of the place.
- **What the friend sees then:** the place as their own quests have made it, with the person they need alive in it, and without what only the leader's quests have built there.
- **Not the question of finding 2271:** that one says at a death whether it is the friend's too. This one says whose world they look at afterwards. Both read the same two tables (who must die, who has a word to say).
- **Elsewhere in the retail files:** 33 places have a quest's victim beside a switched thing in the same cell. 26 of them are indoors and fall under part 1. Seven are outdoors (2,4; -19,23; -21,23; -22,16; -22,17; -23,23; -25,19) and fall under part 2, which also
  looks at the neighbouring cells. Of the 77 quest steps those deaths write at the 33 places 74 are seen as still needed; the other three are quests that only begin with the death.
- **What part 1 gives up:** where a way in that a quest switches lies indoors, the friend has their own world while the leader is beyond it, as before 2380: Plaza Brindisi Dorom, Thirsk's hall, the Caverns of Karstaag, and Raven Rock's bar, mine entrance and Factor's Estate.
  Nobody is shut out for good: on the plaza the ladder down shows itself with the friend's own quest (TR_Bamz 10 or 15, from Fedris Hler or Tienius Delitian), wherever the leader is. By reading.
- **Left as it is, for January:** outdoors, somebody the friend must talk to who is not dead but only hidden or elsewhere in the leader's world is not to be seen while the leader is indoors there: staff of the strongholds, people of Raven Rock, the ship, Thirsk and Karstaag.
  It ends when the leader comes out or either walks off. Sparing them too would take the house away again, for somebody at Raven Rock nearly always has a next word.
- **Proof:** `almalexia2200.test.ts` ("2206": played to the band, with six seconds and a reload before the body is searched, and her real hall with the tables and doors of the retail files), `ownerwentin2380.test.ts` (a death needed, a word needed, somebody brought there, somebody nobody needs: there the house
  stays, as 2380 wants; and a notice on the wall of an inn). Not played in a browser. **Needs:** a server rebuild only.
