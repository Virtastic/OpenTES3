# 1108: an invite that came in a dialogue, a menu or a load was gone before anybody could read it

- **Where:** the chat feed in `play/index.html` (`noticeSweep`, `appendFeed`).
- **What:** "Ann invited you to their party (O)" is a notice: it stands in the closed chat for ten seconds from when it
  came. The closed chat is hidden while the game shows a window (dialogue, barter, inventory, journal, rest), is
  covered by the loading screen, and is not seen in a background tab. The ten seconds ran on there. A player who was
  talking to somebody when the invite came saw nothing when they were done, and the invite ran out two minutes later. An
  invite sent while the friend was reloading came with their join, before the chat was there, and was counted as old at once.
- **How to reproduce:** B talks to an NPC for fifteen seconds; A invites B in that time; B says goodbye: the chat is empty.
- **Who:** everybody; Morrowind is mostly windows. **Severity:** high: it is how two people start to play together.
- **Root cause:** the time of a notice was counted from its arrival, not from when it could be seen.
- **Fix (OT3-2227):** the ten seconds stand still while the feed is off screen (a game window over the closed chat, the
  loading screen, another tab), and what came with the join starts its time when the chat appears. A notice that was
  read already does not come back. Nothing was added to the HUD: the same lines, on screen for the time they were meant to be.
- **Proof:** `noticehold.test.ts` (4 tests, all failing before; one runs the page's feed code). In a browser:
  s2081 (behind an open window), passed on `65b8c54f`, 24 December.
- **Ships with:** the page only.
