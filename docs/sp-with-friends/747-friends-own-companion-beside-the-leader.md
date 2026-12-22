# 747: a friend's own companion was gone, or left behind, beside the party leader

- **Where:** `server/src/phase/escort.ts` (`start`, `resumeWaits`, `onCellChange`, `hosts`, `bring`, `lend`).
- **What:** a party stands in its leader's world, and a companion or an escorted NPC is the walker's own copy. Two cases were open:
  1. Brannoc logs in (or comes back after a dropped connection) with the leader beside him, and the leader has nothing to do with
     the NPC: it did not follow him again, and nobody saw it, for as long as the two played together.
  2. The leader has a story of their own about the same NPC (hired the same mercenary, or saw him die long ago): there is one NPC
     per world, so Brannoc's is not on the screen beside the leader. It was also dropped at the first cell border they crossed,
     and stood there, without a word, until he happened to walk past that border alone.
     [683](683-walked-npc-lost-near-the-leader.md) named this as not covered.
- **How to reproduce:** (1) hire Calvus Horatius, log out, and log in again beside your party leader. (2) Both hire him, form a
  party, walk through two cells and part.
- **Who:** parties in which somebody other than the leader has a companion or an escort. **Severity:** medium: the NPC and what it
  carries are not lost, but the player does not know where they are.
- **Root cause:** (1) a walk is started again only where the leader's world has the NPC standing just as the player's own does.
  683 lends the leader's world to a walk that is running, not to one that starts. (2) No room in the leader's world was treated
  like no room on the simulator: the walk ended at the border.
- **Fix:** (1) a leader's world with nothing to say about the NPC is lent the walk at its start too, and is out of it when they
  part. (2) A walk the leader's world has no place for is noted as with its player, out of sight (`aside` in the wait). It stands
  beside them, with its things and its wounds, as soon as the world they stand in has room for it, also after a relog.
- **Limits:** beside such a leader the friend's own companion still does not show and does not fight. One that stayed in the cell
  where the party was formed, because its player left by Recall or Intervention, waits there as before.
- **Proof:** `server/test/twincopies747.test.ts`, three tests on a real server, all fail before. The sim peer is played by the
  test; not run with an engine. That a copy follows its player across a border while the player stands in another world was
  only read (`AiFollow` does not ask for the phase). Server rebuild. OT3-2319.
- **In a browser:** `s1981` (two strangers hire Calvus Horatius) plays this with real clients and the real sim peer. Written, not run yet.
