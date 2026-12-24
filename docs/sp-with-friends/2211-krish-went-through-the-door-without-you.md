# 2211: Krish went through the castle's door with one friend, and the other stood before a dead door

- **Where:** `server/src/phase/escort.ts` (`letsIn`, `partWays`, `resumeWaits`), `server/src/server.ts`. Bloodmoon's main quest, `BM_FrostGiant1` 80, Castle Karstaag.
- **What:** the door from the caverns up into the castle opens only while Krish stands within 512 units of you. Otherwise a click does nothing and says
  nothing. Friends share him on the walk. He goes through with the first of them, and the second cannot follow. And whoever leaves the castle again
  (a death, a Recall, an Intervention), alone too, finds the door shut for good, because Krish waits behind it.
- **In the original** he walks through the door beside the only player there is, and whoever dies loads a saved game.
- **How to reproduce:** kill the trolls, walk up with Krish, let one friend go through; or go through and use Almsivi Intervention.
- **Who:** the slower one of every party, and everybody who dies in the castle. **Severity:** high: the front door opens only for a werewolf, so the main quest
  of Bloodmoon ends there.
- **Fix:** whoever has the quest and still stands before the door gets Krish back beside them after three seconds and goes through with him. That goes for the whole cavern: a friend still fighting
  at its entrance has him back where they last stood beside him, and walks up with him. Whoever is out
  again finds him where he was at first, in the caverns, and walks up with him once more.
- **Proof:** `server/test/krishdoor2211.test.ts` on the real server, both orders, with another escort as the control (red before). The mend is not seen in a browser yet: on the release head 36aaf16f6 (24 December, 16:22 UTC) s2235 did not judge it, because the scenario went ahead before Krish's order to follow took effect.
- **Seen without the mend (s2235 on `65b8c54f`, 24 December, 10:49 UTC, WebGPU, script classes on):** two friends walked up with Krish and went through. The first left the hall by the scroll and came back to the caverns: no Krish
  for 60 s. He stood in the hall, still ordered to follow the one who had left, and after 11 s the server gave him to the friend up there. The slower friend was **not** shut out in this run: they were in the hall
  right behind the first. So s2235 can prove the second half on the final build; for the first half the server test stays the proof.
- **Seen with the mend (s2235 on the release head `36aaf16f6`, 24 December, 21:55 UTC, WebGPU, script classes on): red, by the game.** The first left the hall by the scroll and was back in the caverns 5 s later. The server gave
  Krish back to them after another 5 s, and he stood there and followed them until the end. Their page never showed him, for 60 s. Cause, by the server's log and the code: when a quest takes back a move to
  another cell, `pushFactDelta` (`server/src/core/worldstate.ts` 2331) only writes `world.fact_delta_unrestorable` and tells nobody; the page keeps its own Krish in the hall. The message that brings him home exists
  (`ObjectRelocate` with `home`, finding 773), but is sent only when the world somebody sees changes. **By reading only:** the slower friend before the door takes the same path, so they are likely shut out as well;
  leaving the caverns and coming back, or a new login, should bring him. Neither is played. The server test asks the server, not the page.
- **Together with [2450](2450-a-friend-killed-the-one-you-must-talk-to.md) and strangers:** two parties at the door in the same moment each keep their own; a friend who kills
  the one at the door takes nothing from whoever is upstairs; a stranger who kills the one everybody shares takes nothing from either.
- **If Krish is killed:** [2212](2212-krish-is-killed-and-the-castle-stays-shut.md).
- **Ships with:** a server rebuild only. **Ticket:** OT3-3374.
