# 2678: Corprus went on worsening while the player was signed out

- **Where:** `server/src/core/corpruswait.ts`, `server/src/core/m7.ts` (`corprusAtLogin`, `noteCorprusSeen`), `server/src/net/connection.ts`. Ticket OT3-3682.
- **What the original does:** Corprus worsens once in 24 hours of the game: six attributes change by a point. With the game off, no hour passes. Even days in
  prison do not count for it. Divayth Fyr's cure does not take back all of it (finding 1782).
- **What the player notices:** somebody on the main quest signs out for the night between Dagoth Gares and the cure. At the login the disease worsens ten to fourteen times
  within a second, a message for each; after a weekend some sixty times, after a week two hundred. After two days away Speed and Intelligence, Willpower and Personality are at 0
  until the cure.
- **Who:** everybody who does the main quest and stops playing on that stretch. The longer the break, the more. **Severity:** high (changes a character for good). Nobody is stuck by it.
- **Root cause:** the world's clock runs on while a player is signed out, thirty days in a real one, and the next worsening is stored as a time on that clock. Finding 748 had it in its
  table and took it for harmless, because of the cure.
- **Fix:** the server files where the character's own clock stands at the goodbye, and every minute in between for a server that is killed. At the login the next worsening is put as far ahead
  as it was then. What is played, waited and rested counts as before. It counts on the character's own clock, so a friend's rest is nothing to it, and with `[rules] offlineDays = "own"`
  (off, finding 748) no day is taken off twice.
- **A record from before this** does not say when its player left: a worsening that is overdue comes a day after that login.
- **Not touched:** what a character has now. The record holds the number of worsenings, but not how many of them came at a login, so a repair needs a rule the maintainer decides on.
- **Its neighbours on the same clock, read in the original's scripts:**

| What | What it goes by | Signed out |
|---|---|---|
| Porphyric Hemophilia (`VampireCheck`: three days, then a vampire for ever) | adds one when `Day` is another than at its last look | an absence of any length is one day; it takes three days and then a sleep |
| Sanies Lupinus (`WereCheckScript`: three days, then a werewolf) | the same | the same |
| The nights and the hunger of a werewolf | the hour only | a night that is over at the login is over (findings 1781, 2501) |
| The other diseases, curses | no clock | nothing |
| Potions, spells, enchantments | seconds that are left | they wait |
| Powers once a day | 24 hours since the last use | ready again after a night: nobody loses by it |
| Bounty | no date | it stays. Days in prison leave Corprus alone, as in the original |

- **A page left open while the computer sleeps** (OT3-3689, January): it keeps its own copy of the disease and put it above the server's record when the line was back, so there
  the days still counted. The page now moves its next worsening to the server's at the Welcome, before the world's clock comes in, and never makes it sooner. Lua runner
  "OT3-3689"; not played. Engine image.
- **Proof:** `corpruswait2678.test.ts`: a night, a week, two months; a friend's rest; ten lost lines; a server that stops in between; an old record; a cured one; `offlineDays` switched on
  and off. Written, not run. Not played.
- **Needs:** a server rebuild only.
