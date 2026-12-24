# 2211: Krish went through the castle's door with one friend, and the other stood before a dead door

- **Where:** `server/src/phase/escort.ts` (`letsIn`, `partWays`, `resumeWaits`), `server/src/server.ts`. Bloodmoon's main quest, `BM_FrostGiant1` 80, Castle Karstaag.
- **What:** the door from the caverns up into the castle opens only while Krish stands within 512 units of you. Otherwise a click does nothing and says
  nothing. Friends share him on the walk. He goes through with the first of them, and the second cannot follow. And whoever leaves the castle again
  (a death, a Recall, an Intervention), alone too, finds the door shut for good, because Krish waits behind it.
- **In the original** he walks through the door beside the only player there is, and whoever dies loads a saved game.
- **How to reproduce:** kill the trolls, walk up with Krish, let one friend go through; or go through and use Almsivi Intervention.
- **Who:** the slower one of every party, and everybody who dies in the castle. **Severity:** high: the front door opens only for a werewolf, so the main quest
  of Bloodmoon ends there.
- **Fix:** whoever has the quest and still stands before the door gets Krish back within about five seconds, where he was when the server last saw him in the caverns with them (it looks every two seconds: beside them, or a little behind on the way up), and goes through with him. That goes for the whole cavern: a friend still fighting
  at its entrance has him back where they last stood beside him, and walks up with him. Whoever is out
  again finds him where he was at first, in the caverns, and walks up with him once more.
- **Proof:** `server/test/krishdoor2211.test.ts` on the real server, both orders, with another escort as the control (red before). The mend is not seen in a browser yet: on the release head 36aaf16f6 (24 December, 16:22 UTC) s2235 did not judge it, because the scenario went ahead before Krish's order to follow took effect.
- **Seen without the mend (s2235 on `65b8c54f`, 24 December, 10:49 UTC, WebGPU, script classes on):** two friends walked up with Krish and went through. The first left the hall by the scroll and came back to the caverns: no Krish
  for 60 s. He stood in the hall, still ordered to follow the one who had left, and after 11 s the server gave him to the friend up there. The slower friend was **not** shut out in this run: they were in the hall
  right behind the first. So s2235 can prove the second half on the final build; for the first half the server test stays the proof.
- **Red on the release head (s2235 on 36aaf16f6, 24 December, 21:54 UTC, script classes on), and why:** the server had Krish back in the caverns five seconds after the player was, and the player's own page did not. A page has one body of
  him. It goes to another room only when it is told to; the poses of his copy move it within the room it stands in, and a cell state leaves alone what walked off with a copy. The server only wrote
  `world.fact_delta_unrestorable` into its log. So he stood in the hall on that page until the page was loaded again, or until his copy next walked through a door with the player. The same goes for the slower friend at the door, for a player alone, and for whoever comes back late: by
  the test all of them had him in the hall. s2235 did not play the friend at the door, because both went through in the same second.
- **Second fix:** the page is told `ObjectRelocate` with `home` (the message of finding 773, which the released pages know), wherever the player is at that moment. This covers every live change from "a quest has it in another cell" to
  "at home": a guest who leaves the party in the middle of a walk (1186), a walk that ends or goes stale away from home, a step that is taken back. Not when the NPC is dead or hidden there.
- **Third fix, a hole of its own, on the release head as well:** when the **leader** is the slower one and comes up with a second Krish, the friend up there loses theirs: they see the leader's world from then on, in which he
  still stands at the door, so their page takes him home, and the leader's crossing was not told to them, because it was judged by how they see the caverns. Now it is judged by the world they see where they stand.
- **Red on 4dbd5fc7 with these two (s2235, 24 December, 22:33 to 22:41 UTC):** the friend at the door had him, 1,490 units behind them on the way up. Whoever left the castle and came back had no Krish: the friend up there had their own by
  then, so nobody was beside this one, and the server keeps such a walk for two minutes (`ESCORT_GRACE_MS`, for a lost connection or a death on the way). The page was loaded again after 80 s, and only that brought him.
- **Fourth fix:** that wait does not hold for who stands before the door that opens only beside him: he is back within about five seconds of their coming into the caverns. It stays as it is for everybody else who follows, for a walk
  that goes on, for a reconnect up in the hall, and for a friend who is still outside.
- **Two things it changes besides (by reading):** a friend without the quest who only stands beside him in the hall loses him after about four seconds, not two minutes, once the one whose quest it is stands at the door again. And when that one
  goes down from the hall and he is more than about four seconds behind, he starts again at his own place by the water.
- **Proof:** `server/test/krishpage2211.test.ts` follows where the page has him by what it is sent: the friend at the door, the leader at the door, back at once, back late, alone, a new login (red before, but for the login, which
  was right already); `wasm-build/lua-tests/run.lua` "Finding 2211" does the page's half in the real scripts. The fourth fix is tested on the real clock: at once, after 15 s, after a death, alone and with the friend up there (all red before). **Seen in a browser (s2235 on 2a19fb31d, 24 December, 23:44 to 23:54 UTC, WebGPU, script classes on, first try):** the friend beside him at the door goes through at the first
  try, 20 s after the other; so does the friend who was a point behind; whoever leaves by the scroll has him there 5 s after coming back at once, and 3 s after coming back late. Not played there: the leader as the slower one, and a death in the hall.
- **Played on 36aaf16f6, without the two mends (s2235 again, 24 December, 22:23 to 22:29 UTC):** the friend who waited 20 s at the door, who left the castle and came back 15 s later, and who came back at once: no Krish and a
  dead door for all three. A reload put him back for the last two and the door opened. The friend at the door got him by going out of the caverns and in again: his copy went out with them and came back, and a crossing is told to the page.
- **He does not walk until you are near him:** in that run he stood still for 55 s with the player 597 units away. That is the game's own rule: a follower sets off once its leader has been within about 500 units and in sight.
- **Together with [2450](2450-a-friend-killed-the-one-you-must-talk-to.md) and strangers:** two parties at the door in the same moment each keep their own; a friend who kills
  the one at the door takes nothing from whoever is upstairs; a stranger who kills the one everybody shares takes nothing from either.
- **If Krish is killed:** [2212](2212-krish-is-killed-and-the-castle-stays-shut.md).
- **Ships with:** a server rebuild only. **Ticket:** OT3-3374.
