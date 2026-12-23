# 2334: one pixel that is no number became a black band across the picture

- **Where:** `godrays.omwfx` (`mask`), `bloomlinear.omwfx` (`nomipmap`), `eyeadapt.omwfx` (`lumgrid`).
- **What happened:** Seyda Neen at noon, WebGPU, high: a black, blocky, jagged band ran from the hand of a walking townsman to the right edge of the picture, in front of a guard and
  the houses, thicker toward the edge. One of 82 pictures of 23 December; 1,941 other pictures of that evening have none.
- **Cause of the band:** a few pixels at the hand held no number (NaN; where they come from: finding 2335, OT3-3422). Only the sky throws god
  rays, and the pass that picks it multiplied everything else by 0. NaN times 0 is still NaN. The next pass takes 24 samples from every pixel toward the light, so every pixel whose
  samples meet the bad one turned bad too. With the sun behind the camera nothing is added, but by a factor of 0 again, and the samples run toward the middle of the screen. The band runs
  exactly away from there, and its notches lie where the 24 steps put them.
- **The same in two other passes:** bloom (medium and high) lost its glow in a patch of 40 pixels round such a pixel, and an infinite one made the patch black. Eye adaptation measures the
  whole picture by 4,096 samples: an infinite pixel under one of them darkened everything by a stop, and it takes seconds to come back.
- **Not affected, by reading:** haze and fog (each pixel for itself), contact shadows and ambient shade (they read the depth only and multiply the pixel itself), SMAA and the edge
  smoothing (they mix direct neighbours: a pixel or two wider).
- **Who:** high (god rays), medium and high (bloom, eye adaptation), both renderers. The live build 8093645c has the same line in the god rays. **Severity:** low by how often, high by looks.
- **Fix (OT3-3421):** each of the three leaves such a pixel out, by the bits of its exponent: a compiler may take it for granted that no NaN occurs (WGSL says so) and drop an `isnan`,
  an `x != x` or a comparison. The god rays choose by the depth instead of multiplying. The pixel itself stays black; only its neighbours are safe.
- **Proof:** `wasm-build/webgpu/nanpixel-check.mjs` runs the real passes in Chrome on a made-up picture (480 x 248, one bad spot of 3 x 3), WebGL2 and WebGPU, on the Arc A750. God rays:
  about 1,600 pixels spoiled up to 146 away with the guard taken out, none with it; bloom 1,300 off or 5,600 spoiled, none with it; eye adaptation the whole picture off, none with it. A
  picture without a bad pixel comes out bit for bit the same. `server/test/nanpixel.test.ts` checks the shader lines without a browser. Not seen in the game yet.
- **To look at on the final build:** `find-black-bands.py` over all pictures, and s2230 as shipped, must find none.
- **Ships with:** an engine rebake with its shader bake (three post-processing modules get a new name: `godrays:mask`,
  `bloomlinear:nomipmap`, `eyeadapt:lumgrid`; no other pass and no object, terrain or water shader).
