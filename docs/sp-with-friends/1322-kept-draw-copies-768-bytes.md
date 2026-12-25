# 1322. A draw that had not changed still wrote 768 bytes into its record, every frame

- **Where:** `wasm-build/webgpu/wg_keep.hpp`, `check()`.
- **Who is affected:** everyone on WebGPU, by the number of draws on screen. Only frame time.
- **Severity:** low.
- **Ticket:** OT3-2471.

## Cause

Before a kept draw is used again, `check()` compares the StateSets above it, level by level, with those in its
record. When that was done it copied the three arrays of 32 levels into the record, although most draws had no level
that differed, and the few that did had one or two. Each draw of a frame has a record of its own, so the writes also
pushed the next records out of the cache.

## Fix

Only the levels that differed are written.

## Proof

`wg_keep_test.cpp`: levels that are not the chain's stay as they were (failed before), and in every other check of
that file a record that is kept ends at the levels of the chain, and one that is refused stays as it was.

`tools/keep-check/bench.cpp`, the check alone, on the host, the least of 12 interleaved runs of each version on a
loaded machine:

| draws | levels that move in a frame | time after / before |
|---|---|---|
| 400 | 0 | 0.26 |
| 400 | 2 | 0.44 |
| 1700 | 0 | 0.10 |
| 1700 | 2 | 0.35 |

The check is one part of a kept draw, so a frame gains far less than that. Not measured in a browser; no counter
shows it by itself.

Needs an engine rebake.
