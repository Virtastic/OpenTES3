# The pictures of the early build `1152f3dc` (pass 342)

OT3-1065, notes only, 2026-12-23. The build of the night of 23 December. The only pictures it had made by 05:00 UTC are those of s1481 (a fight, a leave, a return): Addamasartus, Seyda Neen outside, the lighthouse. They are small, 640x273, so fine edges cannot be judged. Folder: `.claude/worktrees/rc-early/wasm-build/harness-out/s1481/`.

**In short:** two faults, both with a mend. **On WebGL2 there was no world outdoors in a thunderstorm** (OT3-2909, finding 1678; the live build has the same code). **On WebGPU wood beside a torch is pink** (OT3-2898). One look question, the pale rock tops. No WebGPU error and no fallback in any log so far. No picture shows a town by day at full size, snow, a night sky or the low tier: this build says nothing about those.

## 1. What was looked at

| run | renderer | verdict | pictures |
|---|---|---|---|
| first (`e2a-on`) | WebGPU | PASS, 1,727 s | pass 341 |
| second (`e2b`) | WebGPU | PASS, 1,697 s | all 38 seen |
| third (`e2c`) | WebGL2 | FAIL, stopped by its limit of 30 minutes, not by a picture | 01 to 35, all seen |

## 2. Findings on WebGPU

| what | file | how sure | verdict |
|---|---|---|---|
| **The tops of dark mossy boulders are pale grey against a low sun** | `23-webgpu-inv-a-v5b_spawn_pulled.png`, `24-webgpu-inv-a-v5b_spawn_quick_return.png`, weaker in 20 and 21 | seen; cause read and computed | look question, **OT3-2885**, low priority |
| **Wood and walls beside a torch are salmon pink** | `11-webgpu-inv-a-v1c_chase_alone_quick_return_A_.png`, weaker in 02, 13, 14 | seen; cause read and computed | fault, **OT3-2898**, section 4 |
| Twigs and leaves break into dots | all outside pictures | seen | known, OT3-1126; worse than in the game because the picture is small |
| A wide brown blur at the edge | 05, 32, 33 | seen | a post right in front of the camera. The grain (OT3-2213) is made for this and is on for mid and high |
| The far end of the tunnel is one flat colour | the Addamasartus pictures | seen | looks like OT3-2729 (merged); not checked further |
| The hair tuft of a figure is not visible in 26 | 26, 27 | a guess | **Corrected in pass 345, enlarged:** in 27 it hangs on the head by a thin dark stalk. In 26 the figure stands right under the stair, so the tuft is probably inside the stone. No fault |

**The pale tops.** The face of the boulder is about (30, 33, 22), its top up to (138, 127, 109). At a flat angle the sun's highlight (`pbrSpecular`, `lib/light/pbrlite_brdf.glsl`) rises towards full reflection however rough the stone is. Computed for stone, sun 15 to 40 degrees up: 0.2 to 0.46 of the sun's light on a nearly flat top, against 0.02 to 0.07 of the stone's own colour. The original draws no highlight on rock, and low has none. A low sun does glance off real rock, so this is not a fault of the formula. **If it is found chalky:** let the reflection stop at 1 minus the roughness; about a third is left. **Decide with** one pair at sunset, today against `?pbr=0`. That the pictures were made on high is concluded from the machine, not read in the log.

## 3. Findings on WebGL2

**No world outdoors in a thunderstorm (OT3-2909, finding 1678).** Seen: `20-webgl2-…` to `25-webgl2-…`, Seyda Neen and the Bitter Coast. Sky and rain only: no land, no house, no tree, no player, not even an outline with the contrast stretched. The display and the corner map are right, and the game goes on. Indoors, 01 to 19 and 26 to 35 are right and as bright as on WebGPU.

- **Cause** (found by the coordinator and the shader side; the refusal of the draw is measured in Chromium): in weather without sun the shadow pass is off (OT3-1187, `02728dfef`), and the shadow samplers got a colour texture in its place. WebGL refuses such a draw. WebGPU binds its own depth texture.
- **When it began** (read in old logs): s1000 drew the world on WebGL2 in rain, thunder and ash on 3 December (`91d737a5`, `bada13b8`; 193 to 205 colours in the street), before that commit. Between it and this run no WebGL2 run in sunless weather was found. **So nobody had looked.**
- **Who:** overcast, rain, thunder, ash, blight, snow, blizzard and moonless nights, on WebGL2, every tier. The live build `8093645c` has the same code (read, not seen).
- **Mend:** the lit depth map that water and sky already use. Committed for the next bake; s2205 looks at five weathers on both renderers.

**For every later build:** one picture run on WebGL2 has to be in weather without sun. s2205 (new) does it; s1000 (rain, thunder, ash) and the storm scenes of s2009 can too, when they are run on WebGL2.

## 4. The pink lamps (OT3-2898)

The filmic curve (WebGPU, graphics card with its own memory) faded what is over full brightness straight to white, the same amount in green and blue, so orange went through pink. Computed for lit wood at 2.5 times full brightness: today (252, 196, 150), mended (252, 196, 111), WebGL2 (255, 255, 143).

- **Mend:** `04db200e2` on `ot3-fan-gfx1065-lampcolour`: fade to what the original's clipping leaves of the colour. Setting `web lamp colour`, on wherever the curve is on; `?lampcolour=0` gives the old curve. Tested on the real shader, **no picture yet**. Merging it is the coordinator's decision.
- **Look at:** s1481, picture 11, wood gold and not pink; both "before" pictures exist.
- **Blue light** (computed): today it goes pale; mended it is a little stronger than on WebGL2, at 2 times 0.71 against 0.66 for a blue paper lantern. Counted: 122 of 676 lights are blue, 4,377 placed, many of them the light on water. Places: Vivec's Mages Guild, the Telvanni and Hlaalu Waistworks, Molag Mar's Canalworks, the blue mushrooms of the Bitter Coast. They are mostly Dunmer lanterns, not Daedric or Dwemer lamps.
