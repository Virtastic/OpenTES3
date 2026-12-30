# 2170: he came for both friends, and went when the first one left the game

- **Where:** `server/src/core/worldstate.ts` (`shareSpawn`, `inheritSpawn`; the row's `owner.also`).
- **What the player sees:** two friends are together when a script of the game puts somebody beside them: an assassin in the night, the bears that come for the totem's bearer, Karrod's guard, the fabricants
  of the machine in the Dome of Serlyn. One comes for both. Then the friend for whom he was made first reloads, quits or loses the line, and he is gone in that moment, out of the middle of a fight.
  The other one's script asks only once, so he does not come back. Only somebody a quest needs dead stood up again, whole, within two seconds.
- **Who:** friends in a party, when one of them leaves. **Severity:** medium.
- **How to reproduce:** two friends' scripts ask for the same person within five seconds; the first one closes the page.
- **Root cause:** the one body was the first one's alone. That the other had asked as well was kept only as a note about the kind of person (finding 2119), and nobody read it when the first one left.
- **Fix:** the body keeps, with its row, who else asked for it, and each of them sees it and can fight it, wherever their party stands. When its owner has left it is the next one's, on their screen without a flicker and on
  the simulator under the tag it was made with. If the first one is back before it is over, he is there for both. It also holds when the first one leaves before he stands there. Whoever's script asks in the few
  seconds after the first one has left, and taken him along, gets one of their own; until now they got nobody.
- **Put right with it:** the note of finding 2119 was about the kind of person, for fifteen minutes. So a friend who had shared one assassin counted as asked for the next one too, who had come for the other alone. Now it is about the body.
  And what such a person conjures up belongs to the same player as he does.
- **Proof:** `server/test/leaving2170.test.ts` on the real server, with a scripted simulator. Not played.
- **Needs:** server. **Ticket:** OT3-3319. **Live (8093645c):** by reading, the same.

## Somebody leaves in the middle of something shared: what the next one finds

Tried on the real server with a scripted simulator, except where it says "read". "At once" is after a page that was closed or loaded anew. When the line only goes silent, the server keeps the player
in the game until the connection is given up (55 seconds in the one run that measured it), and everything below comes that much later.

| The one who left | For the next one | Stays with the next one |
|---|---|---|
| was talking to the quest's speaker | nobody is ever refused a talk, not even while the other one talks; the speaker is let go in less than half a second. Only a walk that another player orders for the same person waits for the end of that talk, two minutes at most (read) | nothing: disposition and anger are the leaver's own |
| led the party, while a friend talked to somebody who is only in the leader's world | the person is taken off the friend's page as their own world comes back (known, finding 2098); what the friend is then still told, journal, topic and disposition, counts all the same | nothing |
| stood in the only doorway | players do not block each other (findings 688, 1232, 1233; not tried again) | nothing |
| led an escort of the same quest | everybody has a copy of their own; the leaver's goes, the other's stays | nothing |
| led one of the few companions there is only one of (finding [2171](2171-fifteen-minutes-from-the-last-door.md)) | free after fifteen minutes; until then the game says that they are travelling with someone else (decided, OT3-118) | nothing |
| fought the same quest enemy | the next one gets a copy of their own at once | nothing |
| shared one body with a friend, made by a script | was taken from the friend; now it stays | the body, as it was |
| had the last of the sixteen private places of a cell | free after 1.0 to 1.3 seconds | nothing |
| had a chest open | the next one's request is answered at once | what was taken out is gone, as for everybody |
| had opened a lock | locks are each player's own; a door that stands open stays open, as in the original | nothing |
| had pulled a lever | it hears the next one | where it stands |

Whoever plays alone and reloads after the thief's ambush has begun, but before the thief has spoken, did not meet that thief again (MV_ThiefTrader): mended in January, finding [2546](2546-the-thief-who-had-not-spoken.md).
