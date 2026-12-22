# 1305: two guards at one wanted player took turns at the arrest window

- **Where:** `scripts/mp/player.lua` `MP_OpenDialogue` (new: `dialogueGuard`), `core/quests.ts` `noteArrest`,
  `core/worldstate.ts` (the talker's combat claim).
- **What the player sees:** two guards are after you: they saw the same crime, or you are worth 1000 gold or more
  and walk through a town. You read the first one's lines, and the second arrives: his window replaces the first,
  and the answer you were about to give is gone. With 1000 gold or more they take turns about every 8 seconds.
  And if you then resisted the first one, only a private copy of him fought you: nobody beside you saw the fight.
- **Who:** a wanted player with two guards near. **Severity:** medium.
- **Root cause:** the original stops the game in a window, so a second guard never arrives. Finding 563 stopped the
  same guard from starting again and let any other through. On the server the last guard who arrived was the
  arresting one, so the one whose window was open counted as an ordinary talker, whose fight is private (OT3-795).
- **Fix:** a conversation with a guard is not taken over by another guard. He makes his arrest once it is closed, if
  he still wants to. The server keeps every guard who arrived in the same two minutes as an arresting one.
- **What stays:** a guard still interrupts a talk or a trade with anybody else (563). A second guard after a small
  crime who has already reached you does not join when you resist the first; one still on his way does. The original
  would have him join; it costs the player nothing.
- **Proof:** Lua runner, the `finding 1305` checks (3 failed first); `worldstate.test.ts` "finding 1305" (failed first:
  the peer never heard of the fight). `s2133` plays it (two
  guards, a party friend beside; unrun). Needs an engine rebake and a server rebuild. Plane OT3-2472.
