# To build: row 5 of the January plan, the land ahead stays as it is (pass 358)

OT3-1065, notes only, 2026-12-23. Read on `7b60cefda`. Taken because rows 1 and 3 have nothing left to build ([`build-looks-that-are-finished.md`](build-looks-that-are-finished.md)). The counting is in [`paging-what-pops-at-the-cell-edge.md`](paging-what-pops-at-the-cell-edge.md) and [`distant-land-and-horizon.md`](distant-land-and-horizon.md).

**In short: ship the first part alone.** One page value on mid takes the ways into a cell where something small jumps into view from 21.7% to 0.4% (counted). Go straight to 0.003; the step over 0.005 is not needed.

## 1. Part A, the small things: ship this alone

- **Place:** `play/index.html`, table `TIERS` (about line 6103), `mid: minSize '0.01'` becomes `'0.003'`. High has 0.003 already through `distland`. Low stays at 0.02: nothing of a cell is drawn there before it becomes live, so no value helps.
- **Switch:** `?minsize=N` is **not on the tip**. It is in `0d2b8453e` (branch `ot3-fan-b6-farshape`, OT3-2607), which sets 0.005. Take that commit and change its value (OT3-2632). Also change `TIERS.mid` in `server/tools/far-shape.mjs`, and keep its line in `wasm-build/webgpu/keycheck.json`.
- **The server cannot switch it off**: it is a tier value, no look. If that is wanted, make it a look `nearthings` with `tiers: 'mid'`; not needed for so small a cost.
- **Shaders, bake, data:** none.
- **Red before:** `server/test/outdoorlooks.test.ts`, test `distland`: `?stream&tier=mid` must give `'0.003'` (today `'0.01'`), `?minsize=0.01` must give `'0.01'`. (`gpu-class.test.ts` has the old number as an example of its own and stays green; bring it along.)

**What it costs.** Counted this pass with the rebuild's tool (`scene-count.mjs`, retail meshes, mid, all round the player); a part is what becomes a draw at most:

| far pieces on mid | Balmora | Vivec | Seyda Neen | near pieces, unchanged |
|---|---|---|---|---|
| 0.01, today | 86 parts, 439 things | 160, 408 | 86, 303 | 868, 997, 1,056 parts |
| 0.005 | 102, 480 | 208, 578 | 127, 403 | same |
| **0.003** | **118, 514** | **221, 615** | **136, 474** | same |

- That is 32 to 61 parts more all round. About a quarter is in view, so 8 to 15 draws: **card 0.02 to 0.05 ms** at 2.9 µs a draw (the rebuild's figure on the test card), **main thread 0.1 to 0.3 ms** (computed), memory 1.8 MB (computed).
- Between 0.005 and 0.003 lie 9 to 16 parts. That is why the middle step is not worth a round of its own.
- **What goes out for it:** nothing is needed if mid stays under its limit of 1.0 ms. If the evening of measuring says that mid is over, take `contact` off mid.

## 2. The run that decides part A

- **No scenario does this walk yet; ask for a number.** Take s992 (a border on foot, frame times) as the pattern: mid, clear noon, on foot north into cell -1,-8, once with `?minsize=0.01`, once plain.
- **The two pictures:** both just after the crossing, one from each run, with the picture just before beside them. In the plain run nothing small may be new. Look at the same time for things that float on the coarser far ground: that is the one new fault this can bring.
- **To beat:** 44 things appear at that border today (computed, the worst place on mid). Median frame within 0.3 ms of today, and the longest frame at the crossing no longer than today.
- **Must not change:** low and high write the same settings as before (`outdoorlooks.test.ts` holds them); houses and trees far away stand where they stood.

## 3. Parts B, C and D: each by itself, afterwards

| part | change | where | cost | decides |
|---|---|---|---|---|
| **B. hills keep their shape** | `farhills: tiers: 'mid'`, then `'mid high'` | `omwOutdoorLooks()`; writes `vertex lod mod = 0`; test table row `farhills` | no draws; far ground 21,000 to 83,000 triangles on mid, 70,000 to 282,000 on high (counted). **Time, memory and building time not measured** | s2009 `OUTDOOR_LOOKS=farhills OUTDOOR_TIERS=mid,high`, scene `hills-jump`: 22 pixels in one frame today. Yes if the median is within 0.3 ms |
| **C. lamp posts from afar** | `farlamps: tiers: 'mid high'` | writes `object paging lamps = true`; row `farlamps` | 1 to 3 merged draws per piece with a town (read) | s2009 `OUTDOOR_LOOKS=farlamps`, scenes `lamps-balmora`, `lamps-balmora-night`. No if they look dead at night: they give no light until near |
| **D. ground sharp to the next cell** | write `composite map level = 1` for mid | page, about line 6288; today only `?complevel=1`. Make it a look so that the server can switch it | saves about 17 MB, card 0.1 to 0.3 ms more (estimate) | the same walk as part A with `?complevel=1`; the ground one cell away must not be blurred. More passes on the ground: watch the median |

Integrated cards: `farhills` is off there already (`igpu: false`); keep it so. Order: A, then C, B, D. **Do not put them into one run of pictures:** when one is refused nobody would know which.

## 4. The WebGPU rebuild: a correction

The plan said that step 2 makes all four pointless. **The rebuild's lead does not promise that** (by reading, `3140684c5`):
- B and D are about the ground, and belong to step 2. If step 2 is near, leave them to it.
- A and C decide **what a far piece holds at all**, and there is no plan to drop that. They stay useful, and the new path takes them over with no limit in the way (its buffers start at 8,192 and double).

So A and C may go first, in any order with step 1. `scene-count.mjs` has mid at 0.01 in its own table; whoever ships part A changes that number too, or the rebuild's gate is counted against the wrong scene.
