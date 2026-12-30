# 2550: an enemy I could not see, after the party

- **Where:** the tag a script's own spawn stands under on the simulator (`ownKey`, `reconcileOwnTags`, `notePrivateAsk` in `server/src/core/worldstate.ts`); an edge of findings [120](120-private-spawn-met-unseen.md) and
  [2170](2170-he-came-for-both-and-left-with-the-first.md).
- **What the player sees:** after I have left a party, something nobody can see hits me, or stands in my way. It is an enemy a script has sent to my former leader.
- **How to reproduce:** two friends' scripts ask for the same person (the sleeper's assassin) and one comes for both. The party parts while the assassin stands. A script of the leader then places somebody else near them both.
- **Root cause:** the simulator lets a player and a private spawn meet by a tag, one for each world: `own:<leader>`. Since finding 2170 the assassin stays with both, so the friend goes on carrying the leader's tag; since finding 774 the same
  holds for one who came for the friend alone while they stood in the leader's world. Whatever the leader's scripts place later stands under that tag too, and meets the friend, though the server shows it to the leader only.
- **Who:** friends who part while such a person stands, and stay near each other. **Severity:** low to medium, rare.
- **Fix (OT3-3423):** while somebody outside the leader's world carries the leader's tag, the next one placed there gets a tag of its own, and so do those after it, and whatever they conjure up. The tag is kept with the row, so it is the same after
  a restart. The one who came for both keeps the tag he was made with. While a party holds, and for whoever plays alone, nothing changes.
- **The rest (January, OT3-3423):** one who was placed for the leader *before* the party parted stood under the old tag and could still meet the friend. Whenever two private spawns of one world stand under one tag and are not seen by the same
  worlds any more, the one that fewer see now gets another, and the simulator is told to change it on the standing body (`SpawnOwn`). An older simulator ignores that and stays as it was.
  The simulator is told after it knows the body's name, and also when the row is on disk only, because nobody stands in that cell.
- **Left:** a creature conjured in the very moment of the change may still be named by the old tag. What a pet conjures has the pet's tag
  only until the next change; it lives for a short time.
- **Proof:** `server/test/parttag2550.test.ts` on the real server, with a scripted simulator; its last three tests and the Lua runner's "finding 2550" were run on 27 December: red without the rest, green with it. `questmpmix.test.ts` with its stricter check is green, and was green without the rest too. Not played.
- **Needs:** peer image (server, and the simulator's Lua for the rest).
