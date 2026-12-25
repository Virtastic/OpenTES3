# 1879: whoever runs or fights has the whole character sent to the simulator every second

- **Where:** `server/src/core/playerstate.ts` (after `PlayerLevel`), `openmw/files/data/scripts/mp/identity.lua` (the page says it).
- **What:** the page looks once a second how far each skill is on its way to the next point and says so when the third decimal moved: in
  a fight with every blow that lands or is taken; on a run every second for a new character, less often later (a second gives
  0.02 of the (1 + Athletics) x 1.25 a point needs as a misc skill: every 2 s at Athletics 30, every 5 s at 80; faster for a major
  skill). The server then sent the simulator the whole character, with every stack of the pack
  and every spell, and the simulator went through all of it again for that body. No body fights with that figure.
- **How much:** a sheet with 300 kinds of things, 110 spells and wear on some of them is about 18 KB on the wire (`bots/simstart.ts`).
  A hundred such players who each say it once a second are, by calculation, 1.8 MB and a hundred whole characters a second. What the
  simulator needs to go through one has not been measured.
- **Seen:** on the live log of 2026-12-01, two players: 471 of 2,798 lines of the simulator were this ("once a second while the owner
  runs", the note at `avatar equip push` in `avatar.lua`). Only the line was silenced then, not its cause.
- **Who:** everybody in a full world, through a simulator that has less time for NPCs and fights. **Severity:** high with many players.
- **Fix (OT3-3137):** `PlayerLevel` is passed on when the level or the reputation has changed. The progress is stored as before; skill
  points, attributes, spells and the pack go on as before. Server rebuild only.
- **Proof:** `server/test/progressnosheet1879.test.ts`: ten steps sent ten whole sheets before, none now; the figure is on record, and a new
  level, a reputation and a skill point still arrive. No running game yet.
- **Did it hide losses?** One kind. On the way nothing is lost: the server sheds only poses, never a sheet, and the native client the same. But a
  sheet the simulator cannot apply is tried in three frames and then given up "until the next state" (`avatarDocTick`), and that came with
  the next second of a run. So the sheet still goes once a minute to whoever makes progress or declares a pack: at most a minute
  with an old body instead of until the next real change. Somebody who does neither waits as they did before.
- **What follows:** finding 2030, the same for the pack in a fight.

## Measured: everything between server and simulator (23 December, `server/bots/simstart.ts --bots 100 --steady 60 --cut 0`)

A hundred bots spread over the world, a third of them in three towns, 300 kinds of things and 110 spells each; who runs or fights says its progress every second,
who fights its pack every two seconds (both assumed at the upper end). A minute each, on a busy machine.

| from the server to the simulator | before | with 1879 | with 1879 and 2030 |
|---|---|---|---|
| the whole character (`AvatarState`) | 56.8/s, 1,360 KiB/s | 12.6/s, 302 KiB/s | 2.2/s, 53 KiB/s |
| the players' inputs (0x0102) | 1,987/s, 39 KiB/s | 2,309/s, 45 KiB/s | 2,903/s, 57 KiB/s |
| the players' places (0x0101) | 573/s, 16 KiB/s | 669/s, 19 KiB/s | 833/s, 24 KiB/s |
| the places to simulate (`SimAnchors`) | 2.6/s, 16 KiB/s | 3.1/s, 19 KiB/s | 3.5/s, 21 KiB/s |
| `StoryLicense` | 2.8/s, 5 KiB/s | 3.3/s, 6 KiB/s | 3.7/s, 7 KiB/s |
| all other kinds | 3 KiB/s | 3 KiB/s | 4 KiB/s |
| **all** | **1,440 KiB/s** | **395 KiB/s** | **165 KiB/s** |

(The inputs and places grew because the machine was less behind: more of the same frames got through in the minute.)

| from the simulator to the server (a stand-in, about the same in all three) | |
|---|---|
| the NPCs' places (0x0200) | 11,500/s, 1,280 KiB/s |
| the players' own bodies (0x0105) | 20/s, 51 KiB/s |
| `ActorSnapshot` | 113/s, 44 KiB/s |
| `AvatarStatsBatch` | 4/s, 34 KiB/s |
| `ActorStatsDynamic` | 72/s, 11 KiB/s |
| all other kinds | under 2 KiB/s |

The stand-in moves every NPC twenty times a second and sends neither wear nor effects, so this second table shows proportions and not a real simulator.

**The three largest left to the simulator, and whether they could go on change only:**
1. *Inputs:* no. They are the steering itself, and their arrival is how the server knows that somebody is at the keys. One message for all players per beat
   would save messages, not bytes; it needs the engine.
2. *The whole character:* what is left is mostly real changes of the pack. Only the changed stacks could go; needs simulator Lua (finding 2030).
3. *Places of players:* they are poses, sent as they come. `SimAnchors` close behind already goes on change only, but as the whole list whenever one
   player has moved 512 units; the moved ones alone would do, and need simulator Lua.

None of the three is worth a change before Christmas. The larger sum is the other way: the simulator sends the place of every NPC at every beat,
also of those who stand still (`actors.lua`, read, not measured with a real one).
