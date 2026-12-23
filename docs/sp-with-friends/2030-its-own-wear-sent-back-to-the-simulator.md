# 2030: in a fight the simulator was sent the whole character every two seconds, for wear it had reported itself

- **Where:** `server/src/core/playerstate.ts` (`handleInventory`).
- **What:** the simulator's body strikes, its sword wears, it says so. The page takes the wear over, sees at its next look (every 2 s) that its pack has
  changed and declares it. The server answered every declaration by sending the simulator the whole character: every stack and
  spell, for a figure that came from there. So did a declaration that says nothing new at all.
- **Who:** everybody in a fight, through a simulator with less time for the rest. **Severity:** high with many players. Read in the code and shown
  on the server; how often a real page does it has not been recorded.
- **Fix (OT3-3148):** the sheet goes when the pack differs from the one the simulator was last sent, when a wear, charge or soul changed that
  is not its own report (a repair, a cast from a ring, something out of a chest or a trade), when the
  simulator's own report shows that its body has not taken the page's last change or counts a stack differently, and once a minute all the same (see finding 1879).
  What the server itself put into the record counts as a difference, because the comparison is with what was sent and not with the record.
- **Left:** every real change of the pack (an arrow, a coin) still sends the whole sheet. Sending only the difference needs simulator Lua. An
  enchanted thing that recharges is the page's own change every 2 s until it is full; it still goes.
- **Left, small:** a body that is made anew takes wear and charge from the last sheet, now up to a minute old instead of two seconds; a thing the
  body lacks altogether is not seen as "counts differently" and waits for the next change or the minute; a faction's reputation without a
  new rank used to ride along with the pack and now comes with the next sheet; with more than one simulator (not in use) the note of what
  was sent last would have to be kept for each.
- **Proof:** `server/test/packechoes2030.test.ts`: ten blows sent ten whole sheets before, none now; a potion drunk, a thing the server added, a cast told
  together with wear, a body that has not taken it, a body with another number of shields and the minute still send one. Server rebuild
  only. No running game yet.
