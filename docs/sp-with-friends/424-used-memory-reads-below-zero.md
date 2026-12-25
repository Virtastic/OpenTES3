# 424: the page's used-memory reading wraps below zero, so the memory watch cries critical and goes blind

- **Where:** `play/index.html` `omwUsedHeapTelemetry` and MEMWATCH; `server/src/net/http.ts`
  `observeClientMemory`.
- **What:** `usedMb` is mimalloc's `current_commit`. On the web that count drifts below zero within
  minutes, and the page read it unsigned.
- **Live:** `usedMb=17592186044376` or the like on 11025 of 11664 telemetry lines in nine days. Every
  one of the 133 sessions with a `[mem]` line had a false `critical`. The watch says each level once,
  so it could not report a real one afterwards; the server filed each value as 65536 MB.
- **What the player sees:** nothing: usage levels are log lines only. A growth that really fails still
  shows its panel.
- **Who:** whoever reads the memory numbers. Budgets tuned on them (OT3-1655) stand on the few minutes
  before the count goes negative. **Severity:** low.
- **Fix:** read signed; below zero there is no "now", only the peak if that is above zero. The watch
  then judges the heap's size, still without a note on screen. The server ignores a value past the
  16 GiB ceiling.
- **Still open:** the count itself. A positive reading late in a session is too low by the same drift,
  and so is the peak. The true high-water mark is the heap's break (`sbrk`), which the engine does not
  export: a link change, not made here.
- **Proof:** `clientusedheap.test.ts` and `clientmemory.test.ts`, 3 new tests, all failed first. Page
  and server only: no engine rebake. OT3-1831.
