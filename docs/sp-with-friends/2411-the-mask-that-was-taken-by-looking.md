# 2411: the ash mask of Gnisis gave its blessing once and was gone

- **Where:** `server/src/core/worldstate.ts` (`take`), `server/tools/scan-quests.mjs` (`keptClicks`), `content-table.ts`.
- **What:** a click on a loose thing asks the server first, and the server writes down that this character has taken it. The scripts of six
  placed things take the click and never pick the thing up. Nothing went into the pack, a second click was answered "Someone got there first",
  and at the next visit the thing was missing for that character.
- **Which:** the mask in the temple of Gnisis (`misc_vivec_ashmask_01`: the blessing, and Healing Touch the first time), its false
  twin, the coherer in the Power Box of Bamz-Amschend, and three small rings in Nchurdamz that make Larienna Macrina speak.
- **How to reproduce:** click the mask, close the message, click it again; go out, wait a little, come back.
- **Who:** every pilgrim, each for themselves. **Severity:** low (the pilgrimage is counted by the shrine, not by the mask).
- **Live:** yes, in 8093645c, by reading its code.
- **The Bitter Cup** asks "drink from it, or pick it up" before it does either. The server wrote it down as taken at the click. A page closed on the
  open question lost the cup for that character: at once in 8093645c (by reading), after ten seconds in the code to be released.
- **Fix (OT3-3350, on top of 2412):** the scan lists these seven by their place too (`kept-clicks.json`). A click on one of the six is answered and nothing
  is written down; what was written down before is dropped when somebody next enters the place. A pickup past the script (a window open) is
  refused, and the page takes the copy out of the pack again. The cup's take stays open until it is in the pack, or until the stage that
  drinking writes. If it leaves the pack before the page has reported it, it counts as taken.
- **Not covered:** who has that stage already by a friend's credit has the ten seconds of finding 915, no more: after them an open question counts as taken,
  and within them nobody can tell a page closed on the question from one closed after drinking. A cup lost on the old build cannot be told from
  one that was sold, and is not given back.
  What waits is not on disk: a server killed in the seconds after somebody drank puts the cup back at the next login, one too many, never one too few.
- **Proof:** `server/test/keptclicks2411.test.ts` on the real server with a model page: the mask and the cup, each part red without its line. No game ran.
- **Needs:** server image with its tables rebuilt (the normal build does both).
