# 598: a dropped connection put back the gear, spell, keys, notes and effects of some seconds ago

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (applyRecord, applyPhase2, equipRetryTick). The part finding
  556 left open.
- **What:** a link that dies silently is noticed after 12 seconds, and the player plays on. At the reconnect the page
  keeps its own pack and, since 556, its own skills, level and spells. The rest still came from the server's older
  record:
  - the sword drawn or the armour put on went back to what was worn before, the readied spell and the raised hands too;
  - quick keys and map notes made in those seconds were gone. They were put back three seconds after the reconnect, so
    one made right after it was undone as well;
  - a potion just drunk stopped, and one that had just ended ran again;
  - a daily power could be used a second time, and a skill book just read taught its skill again;
  - the stolen mark on something just taken was wiped, and the corprus count went back.
- **How to reproduce:** pull the network cable, draw another weapon, set a quick key, drink a potion, plug it in again.
- **Who:** anyone whose link dies silently while they play. **Severity:** medium.
- **Root cause:** the restore rebuilds the character (the engine's `buildPlayer` takes everything off and forgets
  spells, used powers and effects) and then writes the record, which is right for a new page and old for this one.
- **Fix (OT3-2170):** a page that already held this character reads all of that before the rebuild, puts it back
  instead of the record's copy, at once and not after three seconds, and declares it again. Skill books are the union
  of both. Map notes are not touched by the rebuild, so the engine's stay. A conjured (bound) item is left to its
  spell. A restore that was cut off before it was finished is not taken for the character's own. A fresh page, a corpse
  and a werewolf still take the record.
- **Proof:** Lua runner, "a reconnect in the same page keeps gear, selection, keys, notes, effects, powers and books":
  9 checks failed first (the quick key and the note fail too once three seconds have passed). In a browser: s2018, passed on `65b8c54f`, 24 December, 11:01 UTC
  (gear, potion, key, note). **Not played:** a daily power, a skill book.
- **Needs:** an engine rebake (client Lua).
