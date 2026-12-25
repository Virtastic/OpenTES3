# 419: every granted item took a slot in the script-note queue

- **Where:** `openmw/files/data/scripts/mp/objects.lua` `claimEnableNote`.
- **What:** an item given from Lua (`createObject` + `moveInto`: a login's pack, an avatar's, a container rewrite, a
  reward) ends with the engine removing the loose copy it moved from. That goes through `World::disable`, which records an
  "enable" note: off, outside any script, for an object with no address. The note waited its turn in the 20-a-second queue
  and was then dropped as unaddressable.
- **Who:** everyone, for a few seconds: a login with 60 items held every story note back about 3 s. The sim peer pays it for
  each avatar it fills. **Severity:** low alone; it turned finding 417 into minutes of delay.
- **The 2026-12-21 delays (finding 435's open question):** the session whose Dark Brotherhood attack was refused had opened
  the looping chest of finding 417 at 18:50:00 UTC, and did not log in again until 19:25. A dialogue result it made at
  18:59:14 reached the server at 19:05:52. Counted from the chest, that is a queue filled at about 34 notes a second and
  emptied at 20. This fits; it was not reproduced in a running client.
- **Fix (OT3-1885):** such a note is dropped when it is taken, before the queue. A script's disable (it names its script) and
  a content reference's are kept.
- **Proof:** Lua runner, three "finding 419" checks (the first failed before). Needs an engine rebake; the peer uses the same
  file, so its image too.
