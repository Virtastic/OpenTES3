# Sharper surfaces up close, from the player's own textures (pass 323)

OT3-1065, notes only; step 1 landed as OT3-2213. **Priority P2** (a look). Covers OT3-1158 (sharper textures) and replaces the hand-made detail texture of OT3-1143. Nothing here is
hosted, so no licence question for steps 1 and 2.

## How coarse the textures are (computed from the retail files)

A point (texel) of the texture covers this much of the surface, weighed by area; the last two columns use the default 60 degree view:

| where | half of the surface | the coarsest tenth | blurred closer than, at 1080p | at 2160p |
|---|---|---|---|---|
| Balmora | 1.16 units | 1.89 | 1,080 units (15 m) | 2,170 |
| Vivec | 1.11 | 2.22 | 1,040 | 2,080 |
| Seyda Neen | 1.02 | 2.00 | 950 | 1,910 |
| all rooms | 0.91 | 1.33 | 850 | 1,700 |
| the ground | 2.0 with a 256-point texture | | 1,870 | 3,740 |
| faces | 0.14 | | 130 | 260 |

So **every wall of a room and every piece of ground near the player is stretched**, 2 to 10 times at arm's length. Faces are the sharpest thing in the game;
at talking distance (100 units) they are stretched about 1.3 times.

Textures are small in memory: 714 files and 15.5 MB for all of Balmora with its view, 16.2 MB for Vivec, 1.4 MB for a typical room (computed, retail
files as stored, without generated maps). Memory does not forbid sharper ones.

## 1. The texture's own grain (recommended)

> **Landed 2026-12-22 (row 67 decided yes: on for mid and high, off on low and on integrated graphics; `?grain=0|1`). Not baked and not seen in the game yet.** What is in the code, where it differs from the text below:
> - **The list (`materials.yaml` `grain:`) is 164 whole names, not a rule by word.** Every name of the draft's 184 was drawn with the shader's own formula from the retail file at 3 to 4 times size and looked at. 23 went out:
>   letters, carved lines, rivets, barnacles, cracked mud and seams showed small copies of themselves, and on snow it adds nothing. Three came in: the timber of the Seyda Neen docks, houses and ship (`tx_wood_wethered`,
>   `tx_wood_brown_posts_02`, `tx_wood_brown_shelf`), without which no post changed. Brick, tile and jointed walls stay as they are. The shares of 60-72% below are too high; they were not worked out again.
> - **Who uses them (all 7,319 retail meshes read):** no creature, body, clothing, weapon or book; signs, tapestries and banners only for their wooden frame. None of them has a moving texture.
> - **The near ground is `terrain_layers.frag`:** up to four layers in one pass, two reads for each layer that lies at that point (none for the others), so 2 reads on most ground and 8 at worst.
> - **It cannot shimmer more than the texture itself:** the finer read never steps over more than one texel per screen pixel (computed and tested by running the shader's function on the host). Exactly 1, with nothing read, under 2 times stretching.
> - The value is given back to 0 for a part with an unlisted texture under a listed one, and the inventory figure has its own 0.
> - Pieces merged into a texture atlas and the far ground have no texture name and get no grain. Textures of a mod under other names get none either.
> - **Integrated graphics: off**, because the cost there is only estimated (0.3-0.5 ms in a room on a UHD 620; the ground can cost more). `?grain=1` still shows it. Read `gpuMs` before it goes on there or on low.
> - Pictures: s2009 (`OUTDOOR_LOOKS=grain`: a wall in Balmora, a post and the planks of the docks, the ground, the street as control) and s2005 (`S2005_LOOKS=grain`: a wall in Arrille's shop, his face as control).
> - Tests: `server/test/selfgrain.test.ts`. No shader key, but `objects.frag`, `terrain.frag` and `terrain_layers.frag` changed: WGSL bake with the engine.

Close up, multiply the surface by the texture's own fine structure at four times the frequency: itself at `uv * 4` divided by its own mip two levels
down, brightness only, limited to 0.7-1.35. It fades in from 2x to 4x stretching, so nothing changes further off.

- **What it looks like.** Tried offline on retail textures at six times size and looked at by eye: wood gets fibres, plaster gets grit, and the colour stays. **On
  pictures and trims it fails**: a carved coat of arms showed small ghosts of itself, a wall texture with a border showed the border again as lines.
- **So only on even materials.** A texture qualifies when its name says wood, stone, plaster, brick, soil, bark, metal and so on, **and** its roughest and its
  smoothest eighth are alike (grain under 2.3, brightness under 1.6). Share of the surface that qualifies: rooms 71%, Ald-ruhn 72%, Sadrith Mora 69%,
  Balmora 65%, Seyda Neen 60%, Vivec 30%. All ground textures tile, so the ground is the best case. The test is not perfect (two imperial stuccos miss it narrowly,
  and 31 banners pass the evenness test, so only the name keeps them out): the list needs one look by eye.
- **How.** The list goes into `openmw/files/data/materials/materials.yaml` (OT3-1199) as `grain: 1`; `ShaderVisitor` sets a uniform `selfGrain` where it sets the material's other
  values, 0 by default at the scene root, as `skinAmount` does. In `compatibility/objects.frag` and `terrain.frag`, after the diffuse read:

```glsl
// scale: how many screen pixels one texel covers (log2); derivatives are taken outside the branch
vec2 px = fwidth(diffuseMapUV) * vec2(textureSize(diffuseMap, 0));
float near = clamp(-log2(max(max(px.x, px.y), 1e-4)) - 1.0, 0.0, 1.0) * selfGrain;
if (near > 0.0) {
    float lod = max(0.0, log2(max(px.x, px.y) * 4.0));
    float hi = dot(textureLod(diffuseMap, diffuseMapUV * 4.0, lod).rgb, vec3(0.3, 0.59, 0.11));
    float lo = dot(textureLod(diffuseMap, diffuseMapUV * 4.0, lod + 2.0).rgb, vec3(0.3, 0.59, 0.11));
    diffuse.rgb *= clamp(1.0 + 0.6 * near * ((hi + 0.05) / (lo + 0.05) - 1.0), 0.7, 1.35);
}
```

  Four is a whole number so that the grain meets itself at tile borders. Merged meshes with a texture atlas (OT3-211) must stay out: `uv * 4` leaves their tile.
- **Cost:** two texture reads on near pixels. Estimated under 0.1 ms on the Arc, 0.3-0.5 ms on a UHD 620 at 1080p in a room. 0 MB, 0 download, **no new WebGPU
  shader key** (a uniform branch). Engine rebake and WGSL bake.
- **Tiers:** mid and high; low after its GPU time is known ([`low-tier-looks.md`](low-tier-looks.md)). Switch `?grain=0|1`, `[fx] off grain`.
- **Risk:** the look (row 67); sparkle under movement if the fade is too early. None for multiplayer.
- **Proof:** s1280 pairs in the Balmora Mages Guild, a Vivec canton, the ground at the Seyda Neen dock; `gpuMs` (OT3-1893).

## 2. A better stretching filter (small, P3)

150 retail textures halved and stretched back, compared with the original (**measured**, offline):

| filter | error, median PSNR | edges kept | reads |
|---|---|---|---|
| bilinear, today | 34.5 dB | 66% | 1 |
| Catmull-Rom, clamped | 35.7 dB | 73% | 9 (5 with a shortcut) |
| edge-directed (the idea of FSR 1) | 35.7 dB | 72% | 12 |

Both beat bilinear on at least 149 of the 150, yet by eye the difference at five times size is slight: diagonals are smoother, nothing is added. Not worth 5 to 12 reads. Do step 1.

## 3. Real upscaling in the browser (later, high only)

`docs/LEGAL.md` keeps upscaled textures bring-your-own for good, author's permission or not. So the **server route of OT3-1158 is closed**, and `archive/realism-track.md` is wrong to
list it. What stays open: the player's browser works out sharper textures from the files it streams, and keeps them on that device.

| | twice the size | note |
|---|---|---|
| GPU memory, Balmora | 15.5 -> 62 MB | if compressed again (BC1/BC3 in a compute shader); uncompressed it is 4 to 8 times that |
| work, a small network of 0.6 M weights | about 40 GFLOP a texture of 180 x 180 | estimate |
| time for Balmora's 714 | 5-10 s on the Arc, 3-5 minutes on a UHD 620, in the background | estimate, 30-40% of peak speed |
| download | 1-2 MB of weights, and our own WGSL instead of a 20 MB runtime | estimate |
| licence | train on CC0 photographs of surfaces (ambientCG, Poly Haven), then nothing is borrowed | public models are often trained on research-only pictures; not looked up one by one |

Effort: 2-3 weeks with training. It competes with step 1, which gives most of the impression for a day of work. **Decide after step 1 has been seen.**

## Ranked

1. Own grain on even materials and the ground: P2, about a day and a half with the list, row 67.
2. Upscaling on the device: P3, only if step 1 leaves people wanting.
3. The filter: no.
