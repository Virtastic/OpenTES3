# 2809: "Your journal has been updated" at every login

- **Where:** `Journal::addEntryStamped` (`openmw/apps/openmw/mwdialogue/journalimp.cpp`), `MP_JournalSync` (`quests.lua`).
- **What the player notices:** at a login the message stands there three times, one above the other, and nothing in the journal is new. How much of it is seen depends on how long the page is still loading.
- **Who:** everybody with a quest, alone or with friends. **Severity:** low.
- **Root cause:** a login rebuilds the journal from the server's record, and each entry makes its message as if it had just been earned. Only three stand at a time; every one of
  the others is built and thrown away in the same frame. With the 600 entries of a long game that is 600 small windows. What they cost was not measured.
- **Fix (OT3-3775):** the journal a login brings back says nothing, as in the original when a save game is loaded. A step a friend made while the line was gone is still said after the reconnect.
- **Proof:** Lua runner "finding 2809" (three checks), run green on 27 December; C++ syntax-checked, not built, not played. **Needs:** an engine rebake (C++ and client Lua). Live has the fault. No switch.
