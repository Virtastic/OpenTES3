# 1678: without WebGPU there was no world in the rain: no ground, no houses, no people, only sky and rain

- **Where:** `openmw/components/sceneutil/mwshadowtechnique.cpp` (`createShaders`, `cull`), through the sun gate of OT3-1187
  (`shadow.cpp` `setSunDirectness`, 02728dfef).
- **What:** on WebGL2, outdoors, everything that takes shadows is missing while the sky has no sun: overcast, rain, thunder, ash,
  blight, snow, blizzard; on new builds also at night without a moon (OT3-1331). Sky, rain, the map and the HUD are drawn. Indoors is right, WebGPU is right.
- **How to reproduce:** `?renderer=webgl2`, stand outdoors, wait for rain. Seen on 1152f3dc in s1481, pictures 20 to 25 (thunder).
- **Who:** every player whose browser gets WebGL2, with shadows on, about a third of the weather. **Severity:** high.
- **Live:** yes, by reading: 8093645c (9 December) is the first release with the gate, and has the same texture. 16cdd7c51 has not.
  It was in our own logs before the release: the WebGL2 proof of 8093645c on 4 December has 256 refused draws (the browser's
  limit), "Mismatch between texture format and sampler type", in s1546 with rain over Seyda Neen, and again in s1581 at 23:00,
  where what turned the sun off is not known. Both had failed for other reasons, and nobody read the line.
  Live it is worse: a room entered from such weather keeps the shadow pass off (OT3-2469, mended since), so it is empty too.
  `?wxlight=0` or `?noshadow=1` avoids it, but only in single player: the way in by /play drops the query.
- **Root cause:** while the shadow pass is off, the shadow samplers get a stand-in. That was a 1x1 RGBA8 picture. WebGL refuses a draw
  whose `sampler2DShadow` meets a colour texture (`INVALID_OPERATION`, "Mismatch between texture format and sampler type"), and
  drops it. Before the gate, only an interior with indoor shadows switched off met it, and no player had that by default.
- **Fix (OT3-2909, engine):** the stand-in is `createLitShadowMap()`, the 1x1 depth map that water, sky and the local map use.
- **Proof:** the refusal measured in Chromium 159 and Firefox 161: RGBA8 `0x502` and nothing drawn, with and without the comparison; DEPTH_COMPONENT32F
  no error, reads as lit. `server/test/shadowsamplerdepth1678.test.ts` fails on the old source. The file passes the syntax check.
  **The fault in the game:** s2205 on 60271e3a, without the fix, clear and rain: 1,797 of 2,112 draws refused in rain on low, 1,381 of
  1,500 on high, all with 0x502, none in clear weather.
  **The fix in the game:** s2205 on 65b8c54f, which has it, WebGL2, script classes on; both runs are red as a whole, for reasons that are not this fault:
  - 23 December, 18:22 UTC (`rc-65b8c54f/weather2.out`): clear, rain, thunder, ash, blizzard, clear, on low and high: 0 draws refused in all twelve looks,
    and land, houses, trees and water are in every picture. Red: high's four pictures in bad weather, by a measure that compared brightness; since 30f693524
    it compares what stands there, and by that the same pictures are right.
  - 24 December, 08:47 UTC (`rc-65b8c54f/n0rain.out`): clear, then stormy sea, under water, inventory, map, an evening without a moon, moonlight, a lamp-lit room:
    15 of 16 looks right, 0 draws refused in each. Not judged: high at the stormy sea, where the camera stood 14 units off its mark.
  - High's page has the same message four times in each run, outside the looks: finding 1682, the first frames after a start; its mend is not in 65b8c54f.
  - Not played: overcast, blight and snow. They leave the shadow pass off in the same way (read). The release head: ____.
- **Left:** a frame in which no shadow map could be made while shadows are on (a view that is not a number, finding 1398) binds no
  stand-in; WebGL draws it, in shade.
