# 984: a vampire keeps part of the health a sleep gives

| | |
|---|---|
| Area | vampires, rest, bars |
| Severity | low: a rule of the game is lost by chance; for everybody the health bar jumps back for a moment after a sleep |
| Who | every vampire who sleeps wounded |
| Ticket | OT3-2183 |

**Where.** `vampDreamScript` (Morrowind.esm); `openmw/files/data/scripts/mp/identity.lua` (`heldBar`).

**What.** A vampire's sleep does not heal. `vampDreamScript` reads the health when the sleep begins and when it ends,
and takes the difference off again. Here the vampire often woke with some or all of it.

**How to reproduce.** As a vampire at half health sleep eight hours, a few times: the health after waking differs from
one sleep to the next.

**Root cause.** The rest window heals the player's own engine, an hour a frame. The sim peer reports the health four
times a second, and its word is written over the bar. It cannot know the rest before the claim has reached it. A report
during the sleep therefore put the bar back, the script read less gain than there was, and the heal claimed a moment
later stayed.

**Fix.** What a rest healed stays on the bar over such a report for two seconds, the same hold a script's own loss has
had since OT3-1031. A blow the peer reports still shows, the bar is never lifted above what it stood at, and the heal is
claimed once.

**Proof.** Lua runner, block "finding 984": eight hours with a report in the middle and one on the last frame left the bar
at its old 50 before and at 90 after. Not run in a browser.

Needs an engine rebake (client Lua).
