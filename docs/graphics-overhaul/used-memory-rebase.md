# What falls with the wrong `usedMb` (pass 321)

OT3-1065, notes only. Finding 424 (`6c1074fcc`, OT3-1831) and OT3-1819 (`3e22decaf`) found the live `usedMb` wrong. This note
lists which of our conclusions rested on it, and how to measure again.

## The fault, in our data

`usedMb` read mimalloc's committed counter. On emscripten a decommit is a no-op that still lowers the counter, so it only
drifts down. Live, 2026-12-13..22: 11025 of 11664 readings are below zero (printed as huge numbers); the drift is -54 to
-1165 MB a minute (p10-p90); zero is passed within about a minute of the first line. `peakUsedMb` wraps too. Every reading
is too low, the plausible ones included.

**What is still known:** `heapMb` stayed at 1536 in every load but one (1757, a request of about 1661 MB). So real use
is somewhere between about 0.5 and 1.5 GB for nearly everyone. **We do not know it better than that.** `jsMb` does not
use the counter and stands: p10/p50/p90/max 367/414/452/932 MB; low tier at most 378.

## Falls

| conclusion | where | now |
|---|---|---|
| wasm use is 456-651 MB, and its breakdown | `memory-budget.md` | unknown, 0.5-1.5 GB; the breakdown's shares are estimates without a total |
| "low is already near the line on a 4 GB machine" as a sum | `memory-budget.md` | may be true or worse; the sum has no basis |
| `USED_BUDGET_MB` 1100 / 1600 / 2200 (OT3-1655) | page, MEMWATCH | no measured basis. High's 2200 cannot be passed before the heap grows (1536 + 452). Low's 1100 may fire all the time once `usedMb` is right: log lines only |
| typical `usedMb` per tier, and K1 as "18-22%" of it | `webgpu-cpu-memory.md` | drop the column and the percentages |
| "`heapMb` far above `usedMb` means fragmentation" | `live-telemetry-2026-12-04.md` | no |
| a smaller start heap saves ~0, P3 (K7, M2, W15) | `memory-budget.md`, `perf-memory-loading-caches.md`, plan | **wrong.** Every live out-of-memory line since 12-10 is the 1.5 GiB request at boot. Done by OT3-1820 (`a4473377b`) |
| verdict bars "`usedMb` max drops >= 60 MB" (batch items 39, 44) | `SESSION-LOG.md`, `DECISIONS-PENDING.md` rows 8, 9, `APPROVE-PATCHES.md` | unusable, see below |
| route low-tier WebGPU to WebGL2 if OOM lines cluster (W13) | plan | answered: they are boot allocations, not WebGPU. No routing |

## Stands

- K1 (free the CPU copy of a texture after upload): 80-200 MB comes from texture sizes, not from `usedMb`. Still an estimate.
- All GPU figures and the whole step-down ladder in `webgpu-rt-oom-stepdown.md`: formulas over target sizes.
- K34's composite-map saving (GPU formula) and the sound-cache doubling (`audio-web.md`).

## The new number means something else

OT3-1819 reports `sbrk(0)`, the allocator's high-water mark. It **never falls** within a page load. So "`usedMb` drops after
the cache expires" cannot be seen any more, whatever K1 frees. Compare the end mark of two boots over the same route.

## Measure again (after a bake with OT3-1819, 1820 and 1653)

1. **Per tier**, one boot each with `?tier=low`, `mid`, `high`: Seyda Neen dock, Balmora, a Vivec canton inside, back. Read
   `usedMb`, `jsMb`, `heapMb` at each stop. `?startmem=512` makes `heapMb` follow use in steps of at most 96 MB, a second
   reading that does not depend on `usedMb`.
2. **K1:** two boots, `?wgunref=0` and `1`, same route: end-of-route `usedMb`, plus `unrefMb=` (OT3-1653), which counts the
   freed bytes directly. Pass: `unrefMb` >= 60 on low and no missing texture.
3. **K34:** two boots, `?lowcache=0` against default, same way. `jsMb` for the sound part.
4. **Budgets:** after a week live, per tier the p95 of each load's last `usedMb + jsMb`, times 1.25. Until then treat
   `[mem] critical` as noise.

## For the coordinator: two fixes of one line

OT3-1831 (read signed, server drops > 16 GiB) and OT3-1819 (`sbrk(0)`, needs a relink) both rewrite
`omwUsedHeapTelemetry` and will conflict. Keep 1819's reading and 1831's server guard. 1831's MEMWATCH test uses
`_mi_process_info`, which 1819 no longer exports.
