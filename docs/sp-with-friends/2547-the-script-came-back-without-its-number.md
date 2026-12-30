# 2547: the login started the lost script again, and it waited for a number that was lost with it

- **Where:** `server/src/core/stuckrepair.ts` (`LINE_NUMBERS`, `unproved`), the hole in the mend of [1550](1550-the-stage-without-its-script.md).
- **What the player sees:** the journal says the step is done and nothing follows, whatever they do, also after a login that has "repaired" them. Raven Rock never gets its smith or trader and
  Carnius has nothing more to say (CO_4 50, 60, 70). Or the guards are hired and the colony stands still for good (CO_11 60, 70). With either, the East Empire quests end there.
- **Root cause:** one line of dialogue writes the stage, sets a number and starts a script. A page that closed in that second (1156), or a friend credited before 466, lost all but the stage. The login
  started the script and did not write the number. ColonyServTimer looks at its number once, after two days; without it, it runs on and never looks again.
- **Who:** characters who were stuck before the release, alone or with friends. **Severity:** high for each of them, rare. How many is not known.
- **Fix:** where the record proves the number, the login writes it. No journal is changed, and a number that is past the line's own is left alone.

| Quest and stage | Number | What proves it |
|---|---|---|
| CO_4 60 or 70 | `ColonyService` 1 or 2 | the stage |
| CO_4 50 (Falco's side) | `ColonyService` 1 or 2 | the journal's log has 30 or 40 |
| CO_11 60, 70, the colony below 13 | `ColonyState` 13 | every line of these stages sets it. Not from Colony_update 50 on: it has been past 13 then |
| CO_11 60, 70, the guards not there yet | `aferguard`, `gratianguard`, `garnasguard` 1 | the log has 30, 40, 50 |
| MS_MatchMaker 90, 100, 110 | `MatchMakeFons`, `-Sunel`, `-Goval` 4 | the stage. 5 and 6 (a worse or a better answer) are in no journal; 4 is what the line itself sets |

- **Whom the old rule had repaired already:** ColonyServTimer has run past its number. What it remembers is taken away, and it counts its days again.
- **What the record does not tell** is not written. The log names it at each login, `players.stuck_unproved`: the site of the Factor's Estate (see below), CO_4 50 with neither 30 nor 40 in the log, and a colony that has lost its count later on.

## The second part: a step back (decided by the maintainer on 24 December)

`server/src/core/journalback.ts`, `[persist] stuckJournal`: `"report"` (the default) names the characters in the log (`players.stuck_journal`) and writes nothing; `"apply"` changes them at their login; `"off"`.

| Quest and stage | What is done | Only when |
|---|---|---|
| CO_Estate 40 | back to 20, not 30: he follows only from 20 on and asks only beside one of the three torches. Lines and steps up to 40 pay nothing, so nothing is paid twice. The journal gets a new revision (`journalEpoch`), or an open page would send its 40 again | no site is on the record, the colony's count is below 31, and the timer has let its two days go by and waits (`done` 1). Whoever has just said the line is not touched |
| MS_MatchMaker 118 | the suitor's number 3 becomes 4, `MatchMakeSwitch` 3, his script runs again and draws the outcome. The journal stays | the log has exactly one of 90, 100, 110, and neither he nor Marena Gilnith is dead |

- **The list beforehand:** `node dist/tools/stuck-journal.mjs --players <a copy of players.db>` prints the characters by id and what would change. It opens the file read only.
- **Healthy characters:** seventeen kinds are left as they are, a second login does nothing (tests).
- **An image rollback** needs nothing: a character set back stands at an ordinary earlier step, which the older build plays on. It does not go back to 40 by itself. A restore of the data brings the 40 back, and the next login repairs it again.
- **Not covered:** after a bad draw Fons and Goval keep their number (4, 5 or 6), and neither 120 nor 150 comes. The game's own script does that (the `set` stands behind the `else`, where it is not read), so it is so for a player alone as well.
- **Staff** can still do the estate by hand (docs/PLAYTEST-OPS.md).

- **Proof:** `server/test/linenumber2547.test.ts`: each number, a character repaired by the old rule, nineteen healthy ones left as they are, a second login that does nothing. On the retail files: every line that writes the
  stage sets the number, and the two timers of the colony come to their end with it and do not without. Not played.
  The second part: `server/test/journalback2547.test.ts`, with the server, the list and the retail lines. Not played.
- **Needs:** peer image (server). Plane OT3-3468.
