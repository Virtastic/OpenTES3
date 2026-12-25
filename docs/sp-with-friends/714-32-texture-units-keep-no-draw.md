# 714. On a driver with 32 texture units WebGPU built every draw of the scene from nothing in every frame

- **Where:** `openmw/apps/openmw/engine.cpp` (`IdentifyOpenGLOperation`), `wasm-build/webgpu/wg_keep.hpp`
  (`kUnits`).
- **Who is affected:** players whose driver reports 32 texture units (Linux), on WebGPU, single player
  included; and every harness run, which is made on Linux. Only frame time.
- **Severity:** high for them.
- **Ticket:** OT3-2234.

## Cause

WebGPU keeps the draw of something that did not change and draws it again from its record (OT3-1029). A
record follows the first 16 texture units; a draw that reads one past them is refused.

The engine takes the units of the shadow maps, the opaque depth and the sky from the top of what the
driver reports. Most report 16, which gives 12 to 15. Where the driver reports 32 they are 28 to 31. Every
object, chunk of ground and plant reads the shadow maps, so none was kept. The refusal is silent, so the
log showed `keptDraws=0` and nothing else.

## Evidence

Live, 216 hours, engine 541aa95e601e, windows with 300 draws or more:

| unit of the sky texture | sessions | best share of draws kept in a session |
|---|---|---|
| 12 or 13 | 27 | 0.18 to 0.82 |
| 28 | 3 | 0.02 to 0.03 |

Two more sessions kept 0.02 at most; the log does not name their unit. The harness logs name units 28 to 31, and none since
the kept draws were written shows more than 0.07 kept. So **the harness has never measured a frame with
kept draws**, and its frame times and draw counts do not stand for a player on Windows or a Mac.

## Fix

In the browser the engine uses 16 units at most, as it already does for everybody else.

## Proof

`server/test/keptdrawunits.test.ts` failed before the fix (shadow maps on unit 31, 0 to 15 followed). The
gain is not measured. Round 10 of `docs/WEBGPU.md` measured about 4.9 of 8.3 us saved for each kept draw;
s2000 asks for half of the draws kept.

Needs an engine rebake.
