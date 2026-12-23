# 1560: a friend whose page reloaded as the leader took a quest step missed it, and every later step of that quest

- **Where:** `server/src/core/quests.ts`, `creditParty`.
- **What the players notice.** Two friends do a quest together. One reloads the page, or it crashes, or their line drops for a minute. Meanwhile the other takes the next step: the enemy falls, the giver has
  heard enough. The friend comes back beside them, and the journal does not have the step. The next steps do not come either: "you are behind in this quest".
- **Why.** The step was handed to whoever was in the world at that second. By the rule "adjacent" (the default) a friend who lacks one step is refused all that follow, because they would skip something. That is
  right for somebody who was not there, and wrong for somebody who was.
- **Who:** every party, at every quest, main quests included. **Severity:** high for the evening it hits: nothing is destroyed (in their own world the friend can still take the step alone), but from then on the two
  are not in the same quest.
- **Fix (OT3-3057, server):** whoever leaves is remembered with the place they stood in. A step taken meanwhile waits for them if they would have been credited standing still: beside the leader, at the keyboard
  within the last five minutes. It comes 8 seconds after they are back, in order, with everything the line gives. The menu the step opened and the locals its line set are
  kept with it: by then the leader is long past both. Whom the line sent away or took elsewhere is so in their world too (as in 1556). All the refusals of [party-credit-rules](party-credit-rules.md) hold as before, judged when it comes: who took the step alone meanwhile is not moved back and is
  given nothing twice.
- **It counts for:** a reload, a crash, a lost line, Exit and Play again; also when the leader has left by then.
- **The first seconds back** count the same: until the page has said its cell the server knew nobody near, and until the first key nobody at the keyboard. The place and the hour from before the reload stand in for
  both.
- **What their own page still has to say comes first.** A step they took too, on a line that was dead already, waits in their page with its reward. So a step the party takes in those 8 seconds waits as well: handed out at once,
  the step before it came with a second ring.
- **Not for:** somebody who was elsewhere or had left the keyboard, the account's other character, or who is back only after 30 minutes. A look in with the other character drops what waits. The list is in memory only: a restart of the server in those minutes loses it.
- **Left:** the death itself is not shared with somebody who was away as the enemy fell: they have the step, and in their own world the enemy stands there still and can be killed once more.
- **Who is behind already** (live build 8093645c) is not moved: their record does not say whether they were there or somewhere else, and the rule "adjacent" refuses the second on purpose. They take the steps they
  lack in their own world, where whoever has to be met or killed still stands, and are credited again from there.
- **Proof:** `server/test/reloading1560.test.ts` (a real server: the page closes, two steps, a new page, with the ring and the reputation of the lines; Exit and Play with the leader going straight on; somebody behind
  already) and `questcredit.test.ts` ("finding 1560", two tests: two minutes, twenty minutes, twice, a step while they land and one before their first key, the leader gone, the step taken alone; the menu and the local). Not played.
- **Needs:** server rebuild only. In the live build 8093645c: yes.
