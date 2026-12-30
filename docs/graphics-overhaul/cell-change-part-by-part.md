# A border crossed: what the frame does, part by part (OT3-3248, OT3-3249)

> **Rebuild: rows 1 and 2 are its subject (merging goes away with step 2). The other rows are not touched by it.**

23 December 2026. Why: in the live numbers the cell change itself, without waiting for files, stood still for 81 s in all
([`perf-main-thread-measured-shares.md`](perf-main-thread-measured-shares.md), row 5). Read at `6171c05aa`; it adds to
[`cell-crossing-hitches.md`](cell-crossing-hitches.md) and corrects one point there.

**Nobody has measured a border crossed on foot yet**, on any tier. The one crossing with parts in a log is a jump.

"The border" is where the engine changes its nine cells: 1,024 units *past* the line on the map (`Scene::getNewGridCenter`), so that
walking along the line does not load again and again.

## In short

1. **On foot there are two stops, not one.** The ground and the merged statics of the next grid are made about a second
   *before* the border, all in one frame, where the timer of the crossing does not look. Mended for the final build: a few pieces
   a frame (OT3-3248). `cell-crossing-hitches.md` says nothing is loaded ahead: true for cells, not for the ground.
2. **74 to 131 ms of every grid load had no name**, also in a jump that loads and unloads nothing. The next build's log line
   says which of four parts it is (OT3-3249).
3. Everything else of a crossing is one call on the main thread, `Scene::changeCellGrid`: nothing of it is spread.

## The parts

Laptop, WebGL 2, a jump to -3,-9 with all files there: **579 ms** (`rc-1152f3dc/e2c.log`, scenario s1481; tier not noted).

| | part | ms | in one piece? | on foot |
|---|---|---|---|---|
| 1 | merging statics (`pageMs`) | 233 | yes | a second before the border; **spread with OT3-3248** |
| 2 | ground (`landMs`) | 51 | yes | the same |
| 3 | **no name** | about 125 | yes | at the border; named with OT3-3249 |
| 4 | parsing models (`nifMs`) | 63 | yes | at the border, 3 new cells (5 at a corner) |
| 5 | collision shapes (`physMs`) | 56 | yes | the same |
| 6 | people put in (`actMs`) | 18 | yes | the same |
| 7 | the cells left (`outMs`) | 18 | yes | 3 cells (5) |
| 8 | things put in (`objMs`) | 14 | yes | the same |
| 9 | textures (`texMs`) | 1 | yes | small when the files are there |

Seven jumps to -2,-9 within the loaded grid took 74 to 131 ms with every named part at 0 (`rc-60271e3a`, `rc-1152f3dc`).

**Not in the table, read from the code:**
- Path mesh: the browser builds none outside character creation, so `navMs` should be near 0.
- Scripts: `objectAddedToScene` only queues; Lua's `onActive` and `stageanims.lua` run in the next Lua update, once per thing.
  Its cost at a border is not measured.
- The server's state of the new cells comes a round trip later and is applied in one frame: 9 to 47 ms, counted earlier.

## What the part without a name is not

Timed on the host, single functions, real game files. The browser is slower; by how much is not measured here.

| suspect | host | verdict |
|---|---|---|
| finding the file names of models (`nameModels`), high tier | 2.3 to 3.3 ms | too small |
| the land records of 81 cells, whole | 3.5 ms | too small, unless the file has to be waited for |
| reading each cell's references once per chunk instead of once | 1.3 to 1.7 ms low, 2.7 to 3.3 high; 0.6 to 1.1 with one reading | too small, and in `pageMs` |

Left: walking the references of every cell in view and handing the list to the page (`nameMs`), the merged statics' list (`refMs`),
the map (`mapMs`), and the engine's loading screen switched on and off (in none of the four: what still has no name then).

## After Christmas, by what it saves of the frame at the border

1. **The part without a name**, once the log says which. If it is `nameMs`: on foot the page has been told most of these files on
   the way (finding 1662), so the list at the border can leave out the cells already told.
2. **One new cell a frame** (OT3-3253) instead of three (five): parts 4 to 6 and 8, about 150 ms in the jump, would fall into three frames.
   The new cells begin 7,168 units from the player. The simulator does it already for its players (OT3-123, `mSimAnchorQueue`).
   Risk: whatever expects all nine cells at once: Lua, the map, fast movers, a jump. A jump must stay in one piece.
   Built in the January session, off, unmeasured: `?gridsteps=1` (`Scene::arriveInParts`). The new cells come in while the old
   grid stands, nearest first, each whole; the grid itself (unloading, map, far land) changes in the frame after the last. All at
   once as before: doors, jumps, and whenever a missing cell is less than half a cell away. For those few frames three to five
   cells more are held.
3. **Models and shapes parsed ahead**, a few a frame (X4, OT3-1679): the same two parts, in the seconds before. More memory.
   Built in the January session, off, unmeasured: `?preparse=1`.
4. One reading of a cell's references for all its chunks: about 1 ms on the host. Only together with something else there.

## Proof still owed

**s2227** (at most 10 minutes, command in `docs/MEASUREMENTS.md`): the same border on foot, low tier, processor slowed 4 times, as
shipped and with `?terrainsteps=0` (`?gridsteps=1` for the cells one by one: `S2227_PASSES='|gridsteps=1'`): the longest frame in the six seconds before the border and at it, and the log line's thirteen
parts. s1549 cannot show it: it takes the line on the map for the border and starts its clock after it.
