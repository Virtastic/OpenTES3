# 2673: after some weeks without a restart nobody moves any more, on any page

- **Where:** `server/src/proto/envelope.ts` (`nextBroadcastSeq`); `openmw/apps/openmw/mwmp/inbounddecode.cpp` (page and simulator).
- **What the player notices:** all at once everybody else and every creature stands still. Chat, doors and loot go on. Whoever loads the page anew is well again. The simulator hears no poses either.
- **Who is affected:** everybody online at that moment. **Severity:** high, but only a server that has run for weeks gets there. The live build has it.
- **Root cause:** each frame of poses has a number, and a page drops a frame whose number is not higher than the last one it took. The number is one count of 32 bits for the whole server. It was meant
  to last for years, at some 30 a second for a cell. Since then every step told on arrival takes one, every player's own correction, and 30 times a second what each of them presses. Reckoned at
  about 100 a second for each player online:

  | online, round the clock | the count is used up after |
  |---|---|
  | 10 | 7 weeks |
  | 30 | 16 days |
  | 128 | 4 days |

  Then it begins at 0 again, and everything that follows is "old".
- **Fix (OT3-3664):** older is what lies less than half the range behind. And what players press has a count of its own: the simulator does not look at the number of such a frame.
- **Also (second commit):** frames held back for a slow page went out in the order of the plain number; the page's own tally of old frames compared it plainly too; and the server's log says at
  each sixteenth how much of the count is used (`net.pose_count`, a warning from the half on).
- **Old with new:** an old page with a new server, and a new page with an old server, go on as before: the frames look the same, and the number still only grows on every line. What is won needs the new page.
- **Proof:** `server/test/posebacklog1518.test.ts`: the decoder itself, compiled on the host, taken past the end of the count for both kinds of frames. Written, not run. Not played.
- **Needs:** a new engine image and a new simulator image. **Until every page has it: restart the server after 250 days divided by the players online on average**: 8 days at 30, 2 days at 128 (docs/PLAYTEST-OPS.md, "Restart in time"). Every update does.
