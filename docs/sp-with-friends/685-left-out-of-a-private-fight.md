# 685: a friend who left the party in the middle of a private fight lost the opponent from their world

- **Where:** `server/src/phase/fork.ts` (`dropApart`, `leave`, `request`), `server/src/phase/escort.ts` (`start`).
- **What:** a private fight's copies stand in one world, the one its people share. A member can end up in another world
  while the fight runs: kicked, gone from the party, or left behind when the leader whose world they shared disconnects
  or walks off, if their own story of the cell differs.
  - Their `forked` fact stayed. It hides the opponent in their own world, where no copy stands: he was gone from their
    screen until the others had finished (and before finding 693 he was then dead for them too).
  - A friend who came to help in a running fight (finding 682), helped kill the first of two opponents and left before
    the second fell got the first one back alive, with their kill count saying he was killed. That was a fault of 682's
    fix.
  - A leader who was away from the keyboard (or had just walked off) when a friend struck first only lends the fight
    their world. They stayed in it after they left, with the opponent missing from their own world until it was over. The
    same for a quest NPC a friend started to walk (finding 683): the leader's own giver was missing.
- **Live:** not looked for.
- **Reproduce:** `server/test/groupleave685.test.ts` (three friends).
- **Who:** parties of three or more, and two when the party ends mid-fight. **Severity:** medium.
- **Fix:** a member who stands near the fight in a world without its copies for two passes of the 2 s sweep, while others
  still fight in it, is out of it. What fell while they were there is dead for them (finding 693's rule); every other opponent stands in their
  own world again, with the wounds he had if they strike him within five minutes.
  Whoever only lent their world is out when they leave.
- **Not covered:** they do not keep fighting the same copy as their friends. That needs friends without the leader to
  share a world (684, OT3-2032, a decision).
- **Proof:** four tests here and one in `groupescort683.test.ts`, all fail before. Server rebuild only. Not played in a browser. OT3-2046.
