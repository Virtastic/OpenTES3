# 172: an activator's mid-MessageBox local was filed: after a relog the activator is dead

- **Ticket:** OT3-1646 (child of OT3-1063). **Severity:** medium (the wolf door seals Hrothmund's
  Barrow, BM_Airship_a; the Bamz-Amschend cave-in needs its satchel charge).
- **Where:** `openmw/files/data/scripts/mp/quests.lua` `tickMemberVars` (own-cell watches, OT3-153;
  the server files a character's client-class object locals and replays them at cell entry).
- **What:** an asking activator sets its "asked" local before the answer: `WolfDoorScript`
  controlvar 1, `cavein_script` state 1, `passageScript`/`icewallScript`/`powerboxScript` messageOn 1.
  The 1 s watch filed it while the box was up. A relog, tab close or drop before answering replayed
  it with no box on screen: GetButtonPressed reads -1 for good. The wolf door only asks at 0 and
  opens at >1, so it never asks again; the cave-in only asks at state 0. (The messageOn scripts
  re-ask on every activation and recover.) Vanilla cannot save over such a box.
- **Reproduce (before):** activate the wolf door, wait 2 s, close the tab, log in again, activate:
  nothing.
- **Fix:** no local is filed while `mp.messageBox()` reports a box waiting for its answer; the
  finite watches are kept alive, and the answered state goes out on the next poll.
- **Proof:** Lua runner "finding 172" (the first check fails without the fix), RUNNER COMPLETE.
  Engine rebake (client Lua in openmw.data).
- **Not covered:** a character already filed with a mid-box value (no data repair); a box closed by
  something other than an answer still files the stale value (none known online).
- Scan: 94 retail scripts use GetButtonPressed; shrines were not reviewed (finding 171's agent).
