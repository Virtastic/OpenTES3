# 1460: A quest companion vanished when you came back to where you hired him before he did

**Where:** the home cell of any NPC a quest makes follow you as your own copy. Seen with Botrir (MV_RecoverWidowmaker) in 13,9.

**What the player sees:** you walk, ride or teleport back to the place where he joined you. You arrive first, as a leader always
does. He never appears again. On the server he stands beside you. The quest stops (Botrir at 50, his talk after the fight).

**How to reproduce:** `s2169`: hire Botrir, go to Seyda Neen with him, go back.

**Root cause:** the page has one object for him, and that object walks with you. While he is away, the state of his home cell
lists him as hidden there. The page applied that to the object wherever it stood. His own move home was then ignored, because a
move may not show a hidden body (OT3-1165). Nothing showed him afterwards: the server had written "at home again" without a word
to the page. The same happened beside you: with his home cell coming back into sight while he walked with you in the next one.

A second way in: a friend, or your own new login, that stands at his home while he is away has his object hidden there, and his
walk home was ignored in the same way.

**Who:** every player with such a companion, script classes on or off. Not touched: a hired follower that is no quest's copy, a pet
or a recruited guar (the shared world files those as `away`, not as hidden), a summoned creature (no object of the game files), and
an NPC that a quest set down elsewhere (the page keeps a list of those, OT3-271).

**Severity:** high: the quest cannot be finished in that session.

**Fix:** the state of the home cell now says where he is (`elsewhere`), and the page leaves the body that stands in that cell. The
crossing of a private copy, which only its own world is told of, shows a body that was hidden at home. If the story hides him
or he died, the state names no other place, and he is hidden as before.

Also: the sim peer's line "follow re-issue ... (package never activated)" is not printed any more for one who stands within 256
units of a leader who stands still. That is a follower at rest.

**Proof:** `server/test/companionhome1460.test.ts` (over a border, by a jump, through a door, he first, a friend at his home, a login
there, two strangers with the same man, dead, hidden by the story, told to wait, set down by a quest); it fails without the server's half.
Lua runner "finding 1460"; `server/test/s2169plan.test.ts`. `s2169` in the browser: unrun.

**Needs:** engine rebake (page Lua) and server rebuild.

**Plane:** OT3-2661
