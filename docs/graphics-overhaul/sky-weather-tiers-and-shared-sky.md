# Sky and weather: what each tier draws, and what two friends see differently (OT3-1065, pass 253)

**Priority: P2 (LT1 lightning per world clock, SW2 rain density by tier), P3 (the rest).** Notes only.
Builds on, does not repeat: `archive/sky-weather-sunglare-particles.md`, `archive/rain-storm-wet-world-lightning.md`
(R2-R6), `archive/storms-ash-blight-particles-veils.md`, `archive/night-sky-moons-stars.md`,
`sky-time-of-day-colour-curves.md`, `renderer-pair-sky-band-decision.md`. Read on head `7c45b6659`.

## What we have now (code read, no run)

| item | low | mid | high | where |
|---|---|---|---|---|
| Sky meshes (atmosphere, night atmosphere, 2 cloud layers, sun, 2 moons, stars) | vanilla | vanilla | vanilla | `sky.cpp` create(), `sky.frag` passes |
| Cloud change | crossfade of `mCloudMesh`/`mNextCloudMesh` by `mCloudBlendFactor` (alpha blend, both drawn during a transition) | same | same | `sky.cpp:351-361` |
| Cloud scroll | `osg_TextureMatrix0` uniform (GLES has no TexMat, OT3-923) | same | same | `sky.cpp:369` |
| Sky blending into far plane | on, start 0.9 (small sky RTT) | on | on | `play/index.html` ~3728; WebGPU `skyBlending:'1'` |
| Sun flash + glare | on (16 boolean queries, OT3-925), `?sunglare=0` | on | on | `skyutil.cpp` GridQueryGeometry |
| Rain | osgParticle box around the eye, `Max_Raindrops` 450 (Rain) / 650 (Thunderstorm) x20 per s / entrance speed, quads 5-15 units, **same on every tier** | same | same | `sky.cpp:402-470`, `openmw.cfg:374,411` |
| Snow/ash/blight/blizzard | NIF particle meshes; soft + near-eye fade over 450 units (OT3-1260, `weather particle eye fade`, `?eyefade=`) | same | same | `sky.cpp:760-790` |
| Precipitation occlusion (rain under roofs) | **off** (page does not set it; engine default false; OT3-1148 Backlog) | off | off | `precipitationocclusion.cpp` |
| Rain rings on water | `rain ripple detail = 2` | 2 | 2 | page ~3669 |
| Lightning | flash added to fog, ambient and **sun** colour (R6 note) | same | same | `weather.cpp:1263-1267` |
| Weather light split (hotfix 13) | `weather light` default on, `?wxlight=` | on | on | page ~3813 |

Nothing in sky or weather is tiered today. The only tiered pieces near it are the water RTT size (512/1024/1024)
and the ripple map (OT3-1174).

## Multiplayer: what is shared and what is not

- **Shared:** the region's current/next weather and the transition ratio (`world.lua` tickWeather, `WorldWeather`
  every 2 s poll, re-said every 60 s; per-character quest skies OT3-278/OT3-1021). The clock is server-owned.
- **Not shared, by construction:**
  1. **Lightning.** `Weather::calculateThunder` rolls `Misc::Rng::rollProbability(world prng)` on each client every
     frame. Two friends in one Thunderstorm see and hear different strikes (A's flash, B's silence). Morrowind never
     had to agree on this. Severity: cosmetic, but it is the most visible "you are not in the same world" moment in
     weather, and it reads as a bug when friends voice-chat ("did you see that?").
  2. **Transition phase.** Each engine runs its own transition after the holder's word arrives; the 2 s poll plus
     network latency leaves clouds/fog up to a few seconds apart. Harmless (transitions are ~10-20 game-minutes long).
  3. **Particles** (rain drop positions, ash puffs): local and random, which is correct; nobody can compare them.
  4. **Sun glare** depends on each client's occlusion; correct per view.

## Cheapest visible wins

- **LT1, written 24 December 2026 (ot3-january, not played yet), not as the draft below:** the die comes from the *server's* clock
  (`mwmp/sharedlightning.hpp`), not the game's. Two players' game clocks may lie 2.4 real seconds either side of the server's before
  anything corrects them, so the draft's strikes would still have come seconds apart.
- **LT1 (P2, all tiers, CPU only): lightning from a shared seed.** Derive the strike roll from
  `hash(region, floor(serverGameSeconds x 4))` instead of the world prng, so every client in the region rolls the
  same strike at the same quarter-second (distance/thunder sound pick from the same hash). No new message: the clock
  and region are already shared. Combine with R6 (flash lights sky and fog, not the sun). Cost: nil. Risk: the
  peer also rolls lightning; it must use the same function (or ignore it: the peer draws nothing). Touches
  `weather.cpp` only, plus an rng-source hook; engine rebake (client) and peer rebuild.
  **Pass 254: filed OT3-1693, draft `~/opentes3-work/gfx-diffs-combined/sw1-lightning.diff`** (8023e3058637): clock =
  `getSkyTimeStamp` (world.lua keeps it on the server's clock; OT3-1096 keeps a rester's sky on the world's) / game
  timescale, 0.25 s buckets; splitmix64(bucket, region, weather) gives roll and distance; one roll per new bucket at
  thunderChance(0.25 s), so the rate is vanilla; a clock jump rolls only the last bucket. Proof s1605 (to write).
- **SW2 (P2, CPU): rain density by tier.** Rain is a CPU osgParticle system with a per-frame vertex upload of up
  to ~650 live quads (Thunderstorm, lifetime 1 s) and it is a transparent bin draw over the whole screen. Low tier
  could take 0.6x `Max_Raindrops` with 1.3x drop size (same look of "heavy rain", fewer quads, less overdraw);
  mid/high unchanged. A page setting (`[Weather] web rain density = 0.6`) read in `SkyManager::setWeather` where
  `mRainMaxRaindrops` is set. Measure first: low-tier frame in a Thunderstorm at Seyda Neen, `?raindens=1` vs 0.6
  (1 lane). Expected 0.1-0.4 ms CPU and some fill on iGPUs; skip if under 0.1 ms.
- **SW3 (P3): dithered cloud crossfade.** During a transition both cloud layers draw blended; at the 0.5 point the
  sky looks washed (two half-alpha layers over the atmosphere). An ordered-dither/`smoothstep` crossfade in
  `sky.frag` PASS_CLOUDS (weight `opacity` through a curve, not linear) keeps contrast. ~2 ALU per sky pixel, all
  tiers, both renderers (WebGPU permutation regenerate). Look call (it changes vanilla's linear fade).
- **SW4 (P3, high only): sun disc into HDR.** With OT3-1110 HDR (off by default) the sun pass can write >1.0 so the
  tone curve, not a clamp, shapes the disc and glare; ties to that look call, nothing to do before it.
- **Already noted elsewhere, still the bigger realism items:** OT3-1148 precipitation occlusion (rain through
  roofs is the most-seen weather bug), R3 rain splashes, R2 lamp-lit rain.

## Cost per tier

LT1: zero GPU, a hash per frame. SW2: saves on low only. SW3: ~2 ALU x sky pixels (sky is behind everything, so
only the visible sky fraction), negligible on every tier. SW4: inside HDR's existing cost.

## Browser / multiplayer risk

LT1 removes a desync, adds none; the peer must not diverge in any authority-relevant way (lightning has no gameplay
effect in Morrowind). SW2 means a low-tier friend sees fewer drops than a high-tier friend: acceptable (particles
already differ). SW3/SW4 are look-only.

## Rebake, assets, licences

LT1, SW2, SW3: engine rebake (client); LT1 also peer rebuild. No new assets, no licence questions (vanilla
textures, our GPL code). SW3 needs the WebGPU permutations regenerated.

## Proof

LT1: two harness clients in one region forced into a Thunderstorm with the `weather:N` test command (`player.lua:2060`), log the
strike times on both; they must match within one frame. **Written as s1611-shared-lightning.mjs** (OT3-1693, pass 255; unrun): it reads the `[sky] sw1 strike bucket=<n> dist=<d> region=<seed>` line the diff now logs (30aca1dda1ab), matches every strike within one 0.25 s bucket with the same distance, holds each client to 1..12 strikes/min, and fails 'LT1 not in this build' when neither client logs a strike. SW2: frame time A/B as above. SW3: s989 transition stills.
