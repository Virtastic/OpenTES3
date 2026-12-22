# Night light from Masser: the best look per millisecond left (pass 322)

OT3-1065, notes only. Tickets OT3-1142 (light) and OT3-1331 (sea). Every tier, low included. Draft for review:
`~/opentes3-work/gfx-diffs-combined/r7-moon-light.diff` (last in the order of [`hotfix16-plan.md`](hotfix16-plan.md) section 8). Design:
[`archive/night-sky-moons-stars.md`](archive/night-sky-moons-stars.md) N1 and N2, with the corrections below.

## What is wrong today

By night the world is lit by a second, unseen sun that ignores the moons (`weather.cpp`). Computed from the game's own moon tables over
48 nights, 20:00 to 06:00:

| | today | with the draft |
|---|---|---|
| shadows against the moon in the sky | a median **51 degrees** off Masser (10th-90th percentile 18-91) | point away from Masser |
| light under 15 degrees above the land (long smeared shadows) | **22%** of the night | never: Masser is up only above 40 degrees |
| no moon up (46% of the night), or a new moon | hard shadows from nowhere | soft sky light, **no shadow pass at all** |
| moon path on the sea | none | under Masser, as strong as he is full |

## What the draft does

- `mwworld/nightlight.hpp`: the light stands where the moon's disc is drawn, as direct as the moon is full. It fades out for half
  an hour each side of nightfall and sunrise, so its change of place is not seen (today it jumps).
- With no direct light, the existing sun gate (OT3-1187) turns the shadow pass off, as it does in rain.
- The colour of the night does not change. Flat ground gets 0.75 of it without a moon, against a median 0.68 today
  (computed). OT3-1142's darker moonless nights are left out: that is a separate look call.
- Secunda alone (3% of the night) counts as no moon.
- **On for mid and high since 2026-12-22** (the maintainer, after the Balmora pair of s2005); low keeps the old night. `[Shaders] web moon light`
  is off in native builds and on the peer; `?moonlight=0`, `[fx] off moonlight`.
- **Open ground is never darker than it was** (`keepGround`): round midnight the unseen sun stood almost overhead, and the ground would have
  lost up to 24% of the night's light (0.98 to 0.75 with no moon). The light is turned up by just that. What does get darker is what now lies
  in the moon's shade: houses, rocks and trees throw it to another side than before.

## Corrections to older notes

- N2 and OT3-1331 say the sea always glints at night. It never does: the glint's strength is multiplied by `glareFade`, which is 0 from
  nightfall to sunrise. Moving the light alone would have shown no path. It also needs **no new uniform and no new WGSL**: the strength is the
  alpha of the sun's specular colour, which only `water.frag` reads.
- `looks-gap-vs-modded.md` gap 6 says moonlight casts no shadow and proposes to keep the shadow map on at night. It is on already, from
  the wrong light.

## Cost

| | |
|---|---|
| Masser up | 0 ms: the same light and the same pass, from another place |
| no direct moon light (Masser down or new: about half of the night) | **saves the outdoor shadow pass**; not measured, and it depends on OT3-1874 to keep draws while shadows are off |
| shaders, memory, download | 0 new WebGPU shaders (key checker), 0 MB; one engine rebake |

Risk: a look call (shadows are gone on moonless nights). Moonlit water also gets faint caustics and scattering, which nobody has seen
yet. Multiplayer: none; every client reads its own character's clock.

## Proof

1. s1280, WebGPU, high and low, `DRAWUP_PLACES=seyda-docks,vivec-canton,balmora-street DRAWUP_HOURS=nightfall,night,late`, once as is
   and once with `DRAWUP_QUERY=&moonlight=0`. On a character's first night (DaysPassed 1) Masser is full and up from 23:00 (47 degrees) to sunrise,
   and down at 20:00, so one night shows both states. At `nightfall` the light is in its fade.
2. Pass: at 23:00 and 01:00 shadows fall away from Masser and the sea has a path below him; at 20:00 no shadow and no path; no pop flagged in
   `still`; `moonlight` in the `fx=` telemetry; `__omwShadowStats.elev` never under 40 with shadows on.
3. With `g1-gpu-time.diff` on the same bake: `gpuParts` shadow is 0 at 20:00 and unchanged at 23:00.

**Checked:** host test and source tests (6 of 6 mutants caught), key checker. **Not run in a browser.**
