# 2202: the word came late, and the friend was out of the door by then

- **Where:** `creditParty` in `server/src/core/quests.ts`.
- **What the players notice.** One of two friends plays on a line that is seconds late. They say the word that moves the quest: "done, come on!", and the other one, who stood beside them, runs out of the door. The step is
  missing in the journal of the one who ran, and every later step of that quest passes them by.
- **Why.** The server hears of the door first and of the word after it, and asks who stands beside the speaker *now*. It is the other half of [2200](2200-the-word-was-said-while-they-loaded-the-room.md).
- **Who:** a party in which one has a slow line; the *fast* one pays for it. **Severity:** medium: rarer than 2200, the same loss.
- **Fix (OT3-3333, server):** who left the place in the last five seconds counts as there, as for what they still report of it (finding 1501). All refusals of [party-credit-rules](party-credit-rules.md) hold.
  The same the other way round: the *click* of the slow one on the door is late as well, so the server hears the word of the fast one before it knows that anybody is on the way. Whoever stands where the speaker came from has five
  seconds to say so; then the step waits for them as in 2200.
- **The price:** somebody who left up to five seconds *before* the word, or clicked the door up to five seconds *after* it, is credited too. A step that waits in those five seconds holds back the next one of the same friend.
- **Left:** a line that stands still for longer than five seconds.
- **Proof:** `server/test/heardlate2202.test.ts` on a real server: 300 ms, 1 s and 3 s late (failed before), the late click, who left long before, who never followed.
  `slowevening2202.test.ts`: three friends, five rooms, ten steps, one on a slow line, one on a slow computer, in a random order: nobody lacks a step and nobody has one twice. Not played in a browser. **Needs:** a server rebuild only.
