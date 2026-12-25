# 1311: one pipeline that could not be built sent the player to WebGL2, for 14 days

- **Where:** `play/index.html` (`omwWebGpuError`, `gpuBroken`).
- **What:** a refused shader or pipeline (`gpu-errors-pipeline`) and a burst of 30 errors in 10 s (`gpu-errors`)
  went to WebGL2 at once. The first was also remembered for 14 days. A lost device gets a second start on
  WebGPU; these did not, although a compiler that could not be loaded or a frame refused after another
  fault can be a moment's.
- **Who:** anybody who meets one such error. **Severity:** medium.
- **Fix (OT3-2438, page only):** the first one starts WebGPU anew. Only a second fault within 30 minutes goes on
  with WebGL2, and only then is a pipeline remembered. A machine that can never build it pays one more reload.
- **The way down now, in order.** Each step writes a `[renderer]` or `[gpu]` line with the reason:

| fault | first | again within 30 min |
|---|---|---|
| device lost | WebGPU again; lighter (R2, R4) after a hang, an early loss or a full card | WebGPU again, lighter, if that was not tried yet (finding 1515); then WebGL2 for this visit; 14 days if a hang is named, or if it is the second such visit |
| texture or buffer did not fit | WebGPU again, lighter | WebGL2 for this visit |
| render target did not fit | the next lighter step in place | the step after it; after the last one, WebGL2 for this visit |
| pipeline refused, error burst | WebGPU again | WebGL2 for this visit; 14 days for a pipeline |
| start refused | the engine asks 4 times in 3.5 s | WebGL2 for this visit |
| no answer | 15 s (page) or 30 s (engine), then WebGL2 | the same |
| hang without a reported loss (finding 1319) | after 20 s, WebGPU again, lighter | WebGL2 for this visit |
| two starts that killed the tab | the second start is lighter | WebGL2 for this visit |

  "This visit" ends 30 minutes later at the next page load (finding 1312). The 14 days end with the next engine
  version (finding 821). No page reloads itself more than four times in ten minutes (finding 1313).
- **Proof:** `server/test/gpuladder.test.ts`, `renderer-select.test.ts` (failed first).
