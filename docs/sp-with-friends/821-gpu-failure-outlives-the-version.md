# 821: a browser marked "WebGPU failed here" stayed on WebGL2 through the update that fixed it

- **Where:** `play/index.html` (`omwGpuFailRemembered`, `omwWebGpuFail`, `omwSelectRenderer`).
- **What:** a hang is remembered for 14 days (`localStorage opentes3.gpuFailed`), so the next tab does not hang the
  same way. The record did not say which version of the game had failed. After an update the browser was still sent
  to WebGL2 without a question, and a tab that had failed stayed there through the reload that brought the update.
- **Who:** live 2026-12-10 to 12-22, two players with one hang each: 27 later sessions started on WebGL2 for
  `failed-this-browser:device-lost`. Since OT3-1823 a first hang reloads into WebGPU with lighter graphics, but these
  players, marked by the older version, would not have got that before the 14 days were over.
- **Severity:** high for them, nobody else.
- **Root cause:** the record outlives the code it judges.
- **Fix (OT3-2079, page only):** the record, the strike and the tab's mark carry the engine version and count for it
  only. Records without a version (written before this) count for none. Inside one version nothing changes.
- **Proof:** `server/test/webgpu-start.test.ts` ("a GPU remembered as failing is tried again by a new version of the
  game"), which failed first.
- **Cost:** a machine whose GPU really cannot run WebGPU hangs up to twice after each update (once with the usual
  graphics, once with lighter ones) before it is on WebGL2 again.
