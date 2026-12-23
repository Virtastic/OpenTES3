# 1879: whoever runs or fights has the whole character sent to the simulator every second

- **Where:** `server/src/core/playerstate.ts` (after `PlayerLevel`), `openmw/files/data/scripts/mp/identity.lua` (the page says it).
- **What:** the page looks once a second how far each skill is on its way to the next point and says so when it moved: at every
  second of a run (Athletics) or a fight. The server then sent the simulator the whole character, with every stack of the pack
  and every spell, and the simulator went through all of it again for that body. No body fights with that figure.
- **How much:** a sheet with 300 kinds of things, 110 spells and wear on some of them is about 18 KB on the wire (`bots/simstart.ts`).
  A hundred such players on the run are, by calculation, 1.8 MB and a hundred whole characters every second. What the
  simulator needs to go through one has not been measured.
- **Seen:** on the live log of 2026-12-01, two players: 471 of 2,798 lines of the simulator were this ("once a second while the owner
  runs", the note at `avatar equip push` in `avatar.lua`). Only the line was silenced then, not its cause.
- **Who:** everybody in a full world, through a simulator that has less time for NPCs and fights. **Severity:** high with many players.
- **Fix (OT3-3137):** `PlayerLevel` is passed on when the level or the reputation has changed. The progress is stored as before; skill
  points, attributes, spells and the pack go on as before. Server rebuild only.
- **Proof:** `server/test/progressnosheet1879.test.ts`: ten steps sent ten whole sheets before, none now; the figure is on record, and a new
  level, a reputation and a skill point still arrive. No running game yet.
- **Left:** every change of the pack (an arrow shot, a coin found) still sends the whole sheet, at most once per message of the page.
  Sending only the difference needs simulator Lua as well.
