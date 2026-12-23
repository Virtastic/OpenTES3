# The pictures of the early build `1152f3dc` (pass 342)

OT3-1065, notes only, 2026-12-23. The build of the night of 23 December. The only pictures it had made by 05:00 UTC are those of s1481 (a fight, a leave, a return): Addamasartus, Seyda Neen outside, the lighthouse. They are small, 640x273, so fine edges cannot be judged. Folder: `.claude/worktrees/rc-early/wasm-build/harness-out/s1481/`.

**In short:** nothing black, pink or missing. No WebGPU error, no missing shader and no fallback in any log so far. One look question, below. No picture shows a town by day at full size, rain, snow, a night sky or the low tier: this build says nothing about those.

## 1. What was looked at

| run | renderer | verdict | pictures |
|---|---|---|---|
| first (`e2a-on`) | WebGPU | PASS, 1,727 s | pass 341 |
| second (`e2b`) | WebGPU | PASS, 1,697 s | all 38 seen |
| third (`e2c`) | WebGL2 | see section 3 | |

## 2. Findings on WebGPU

| what | file | how sure | verdict |
|---|---|---|---|
| **The tops of dark mossy boulders are pale grey against a low sun** | `23-webgpu-inv-a-v5b_spawn_pulled.png`, `24-webgpu-inv-a-v5b_spawn_quick_return.png`, weaker in 20 and 21 | seen; cause read and computed | look question, **OT3-2885**, low priority |
| Twigs and leaves break into dots | all outside pictures | seen | known, OT3-1126; worse than in the game because the picture is small |
| A wide brown blur at the edge | 05, 32, 33 | seen | a post right in front of the camera. The grain (OT3-2213) is made for this and is on for mid and high |
| The far end of the tunnel is one flat colour | the Addamasartus pictures | seen | looks like OT3-2729 (merged); not checked further |
| The hair tuft of a figure is not visible in 26 and stands apart in 27 | 26, 27 | a guess | the angle, I think; look again if a larger picture shows it |

**The pale tops.** The face of the boulder is about (30, 33, 22), its top up to (138, 127, 109). At a flat angle the sun's highlight (`pbrSpecular`, `lib/light/pbrlite_brdf.glsl`) rises towards full reflection however rough the stone is. Computed for stone, sun 15 to 40 degrees up: 0.2 to 0.46 of the sun's light on a nearly flat top, against 0.02 to 0.07 of the stone's own colour. The original draws no highlight on rock, and low has none. A low sun does glance off real rock, so this is not a fault of the formula. **If it is found chalky:** let the reflection stop at 1 minus the roughness; about a third is left. **Decide with** one pair at sunset, today against `?pbr=0`. That the pictures were made on high is concluded from the machine, not read in the log.
