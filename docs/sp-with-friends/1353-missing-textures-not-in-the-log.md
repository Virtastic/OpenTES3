# 1353: the live log could not say whether textures and meshes were missing

- **Where:** `play/index.html`.
- **What:** only WebGPU counted draws without their texture or shader, and only a player who is online sends
  `[telemetry]`: 68 of 1,033 live sessions. A session with every texture black on WebGL2 (finding 663) left no sign of it.
- **What the player sees:** nothing; players' reports could not be checked against the log.
- **Severity:** medium (for us).
- **Fix:** the page counts, on both renderers, online and in single player:
  - `tex`: texture files the engine wrote it could not use;
  - `mesh`: the same for models and body parts;
  - `gpu`: the 5 s windows in which something was drawn without its texture or its shader. On WebGPU from the engine's own
    counts, on WebGL2 a compressed upload in a format the browser refuses or a program that did not link.
  It is on `[telemetry]` as `miss=tex/mesh/gpu`, and in at most six `[miss]` lines a session: after 1, 10 and 60 minutes,
  also when all is well, and when one of the three is no longer 0. Each number stops at 999. No names.
- **Not covered:** a texture that loads and looks wrong, and on WebGL2 a texture nobody bound.
- **Proof:** `missline.test.ts` failed first; it runs the page's block on stand-ins. Not run in a browser. Page only.
  OT3-2616. How to read it: `docs/graphics-overhaul/missing-textures-checklist.md`.
