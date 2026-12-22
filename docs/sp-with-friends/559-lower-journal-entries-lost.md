# 559: a journal entry written below the quest's current stage was gone after a relog

- **Where:** `openmw/files/data/scripts/mp/quests.lua`, `server/src/core/quests.ts`.
- **What:** many quests number their entries by subject, not in the order they are earned. Nibani Maesa's six answers
  about the prophecies (A2_1_MeetSulMatuul 51 to 56) can be asked in any order; so can the three people who may own a
  copy of "Antecedents of Dwemer Law" (HT_DwemerLaw 30 to 32). Ask about "the seven visions" (55) first and "the
  Stranger" (54) after it: both texts are in the journal that evening, and after the next login the second is gone.
- **How to reproduce:** as above, then reload the page and read the journal.
- **Who:** everyone, alone or with friends. **Severity:** medium (no stage is lost and no quest breaks; what is lost is
  text the player was told once, in the main quest too).
- **Root cause:** the engine reports a journal write to Lua only when it raises the quest's stage
  (`mwdialogue/quest.cpp`, `Quest::addEntry`). The text was added, nothing was reported, and the server's dated log,
  from which every login rebuilds the journal, never held it. A lower entry that also closes or reopens the quest lost
  that mark the same way.
- **Fix (OT3-2153):** once a second the client looks at the entries the journal gained. One that was neither reported
  by the engine nor applied from the network goes to the server as `JournalWritten` with its speaker, through the
  outbox. The server files it in the log after the entries before it and changes nothing else: the stage stays, no
  party credit runs, no stage effect runs. The login already replays the log in order and never lowers a stage.
- **Existing characters:** an entry lost before this fix does not come back by itself; asking the person again adds it.
- **Party credit is unchanged:** a friend is credited for stages that rise, so they do not get a lower entry's text.
- **Proof:** `journalwritten.test.ts` (filed once, in order, with the speaker; never raises a stage; a lagging client's
  `JournalEntry` is still blocked and not filed) and Lua runner "finding 559" (8 checks: restored and credited entries
  are not sent back, two stages in one frame are said once, one written while the link was dead is told after the
  reconnect); both failed before. **Not proved:** no engine was built and no browser run.
- **Needs:** an engine rebake (the Lua is in `openmw.data`) and a server rebuild.
