# 1679: "max lights" from 48 up in Options leaves no lit thing on a card with the least WebGL2 allows

- **Where:** Options, Video, Lighting, "max lights" (8 to 64); `openmw/components/sceneutil/lightmanager.cpp` `setMaxLights`;
  `files/shaders/lib/light/bindings-legacy.glsl` (`uniform mat4 LightBuffer[@maxLights]`).
- **What:** a light takes four uniform vectors. 64 lights are 256, and WebGL2 promises only 224 for a fragment shader. The shaders
  need up to 57 more. From 48 lights the programs of houses, people, ground and grass do not link, so they are not drawn. The
  choice is saved, so the next visit has the same.
- **Who:** WebGL2 players only, who raised the setting, on a card that offers no more than 224 (some phone chips). Desktop cards
  offer 1,024 as a rule. On WebGPU the setting is fixed at 32. **Severity:** low: no such session is known. A program that does
  not link writes "glLinkProgram ... FAILED", which the live page sends to the server; 13 days of that log have none.
- **How to reproduce:** not possible on our card. In Chromium on it (limit 1,024) the same programs were built with more and more
  lights: they link up to 244 and are refused at 245, "FRAGMENT shader uniforms count exceeds MAX_FRAGMENT_UNIFORM_VECTORS".
- **Not affected:** the page's 32 lights. All 1,428 shaders of the release were counted against the WebGL2 minimums and fit:
  `docs/webgpu-engine/limits.md`.
- **Fix (OT3-2963, engine):** the engine reads both limits at the start and keeps the lights to what fits (40 on the least card, 64
  from 320 vectors up). The menu still shows the number chosen.
- **Proof:** `server/test/lightsthatfit1679.test.ts` runs the engine's own function on the least card's numbers; both files pass the
  syntax check. **Not run** on a card with 224.
