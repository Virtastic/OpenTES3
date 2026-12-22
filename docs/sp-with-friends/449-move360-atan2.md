# 449: "Move 360" in third person threw an error on every frame in the browser

**Where:** `openmw/files/data/scripts/omw/camera/move360.lua` (OpenMW's own camera script).

**What:** with the third-person setting "move 360" on, the character did not turn to the way the
player walked, and the camera script failed on every frame.

**Evidence:** live log 2026-12-17 12:53: 401 copies of `attempt to call a nil value (field 'atan2')`
from one browser in one minute.

**Root cause:** the script called `math.atan2`. The desktop engine runs LuaJIT, which has it. The
browser engine runs Lua 5.4, which removed it; there `math.atan` takes the two arguments.

**Fix (OT3-1850):** `local atan2 = math.atan2 or math.atan`.

**Proof:** Lua runner block "finding 449", run with `math.atan2` removed: it failed before the fix and
passes after. Not seen in a running browser.

**Severity:** low (an opt-in setting). **Who:** any browser player who turns it on, alone or with friends.
**Ships with:** an engine rebake.
