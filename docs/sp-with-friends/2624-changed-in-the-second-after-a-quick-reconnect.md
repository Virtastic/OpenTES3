# 2624: a story global that changed in the second after a quick reconnect was never told to the server

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`reset`, `MP_GlobalVarSync`, `onGlobalWritten`, `diffGlobals`).
- **What:** once a second the page looks at the script globals and tells the server what changed. After a reconnect the
  first look only learns what is there and tells nothing. It waited for the beat of the session before, and what changed
  between the server's values and that look counted as known: it was never sent.
- **When:** only if the page is back within 1 s of its last look before the drop; the gap is what is left of that second.
  The first redial comes after a random 0 to 1 s, so a short drop is enough. From 1.0 s away on nothing was lost, and
  what changed before the server's values came is kept (finding 1158). On a fresh page the first look comes in the first
  frame, before the scripts run (by reading).
- **What the player notices:** nothing at once: the page plays on with the right value. The old one is back later:

| What happens next | Is the value the server's too? |
|---|---|
| The same global changes again | yes (tested) |
| A journal stage in the same moment | no (tested) |
| A second reconnect on the same page | no, and the game gets the old value back (tested) |
| Another cell, a clean logout, the next login | no (by reading) |

- **Severity:** medium, very rare: a global that changes once has to do so in that part of a second. It is lost for good
  then. Not seen with a script of the original game.
- **Live:** `8093645c` has it too, and loses more: without finding 1158 a change during the whole outage is overwritten.
- **Found by:** s2191 on `98b03052f`, 25 December (its check of finding 1502 was not judged). The scenario set a global
  through its test hook, by the server's log about 0.2 s after the join. The log cannot show that it was not sent.
- **Fix:** not in the Christmas release, planned for the first update after it. 69e597fff takes the server's values as the
  baseline, so a write after them is news. Engine rebake. A character whose record holds no global yet was
  sent no values at all and kept the gap: finding 2597.
- **Proof:** Lua runner, "s2191": red before, green after. With times away of 0.1 to 12 s and changes 0 to 0.95 s after
  the server's values, 12 of 48 cases were lost before, none after. No run in a browser yet. OT3-3547.
- **The same loss by another way (added 25 December):** the page has written a global (5), the server has not confirmed it
  and holds no value for it, the line drops, and a script moves it on (6) before the page is back. The 5 is sent again; the
  6 was never told, because a global with an unconfirmed write was left out when the page looks for what moved meanwhile
  (finding 1158). The next reconnect or login put 5 back. Mended in `MP_GlobalVarSync`: such a global is compared with the
  value that is sent again, and told if it moved on. Where the server holds a value already, the look a second later found
  it before as well. Found by reading, read against the code; Lua runner "OT3-3547" written, not run yet; engine rebake.
