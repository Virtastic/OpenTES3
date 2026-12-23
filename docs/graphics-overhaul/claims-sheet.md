# What we may claim about the picture (pass 348)

OT3-1065, notes only, 2026-12-23, 15:10 UTC. For the maintainer's comparison with the original. **It rests on builds up to `1152f3dc` (22 and 23 December). The release build has not been photographed yet**; its first pictures come about 18:00 UTC, and rows marked * must be looked at again there.

**In short**

- **Eight things may be claimed** (table 1): each has a picture I looked at, or a measured number. Three of them can be seen on the low setting.
- **Costs of single looks are all estimates.** Measured are only whole frames, the effects after the scene, and friends far away.
- **The original still looks better in four points** (section 3). Better to know them before somebody else finds them. What each would cost: [`original-still-better.md`](original-still-better.md).
- **About fifteen more changes are in the build without a picture** (section 4). Say nothing about them until there is one.

"The original" in our pictures is **our engine imitating it**, not the original program: 7,168 units of view, plain water, no shadows. Only the comparison on the maintainer's own screen settles anything.

## 1. May be claimed

"Card" = only with a separate graphics card (Apple computers count as one). "All mid and high" includes graphics built into the processor.

| # | what | who has it | picture or number | cost a frame | in words for players |
|---|---|---|---|---|---|
| 1 | **Leaves, people and clothes in the shade are no longer black** | everybody | seen: s2205, s2003 and s2189 on `60271e3a`, low and high | 0, estimated | "Trees have green leaves again." |
| 2 | **The view reaches farther** | high, card | seen: Balmora and the pier, s2145. On high there are hills behind the town and trees across the bay; the imitation has only sky there. Mid shows part of them | 1 to 2 ms, estimated | "On a fast graphics card you see the hills behind Balmora and the trees across the bay." |
| 3 | **Haze instead of a white wall** | all mid and high | seen: s2145, `town` and `water`. Measured: the slope behind the first house 82, 84, 83 of 255; imitation 139, 151, 164 | 0.05 to 0.1 ms, estimated | "The land fades into haze, bit by bit." |
| 4 | **Metal shines in lamplight** | mid and high, card | seen: the cup and the jug on Arrille's counter, s2145 `room`: clear lights on them on mid and high, dull on low and in the imitation | 1 to 2 ms for all materials, estimated | "Cups and jugs catch the candlelight." |
| 5 | **Candles have a soft glow** * | mid and high, card; WebGPU only | seen, same picture. Measured beside the candles: 37 to 41 of 255, low 16 to 25, imitation 11 to 20 | about half of the effects after the scene before its mend (by count of reads), 0.4 to 0.7 ms less now; estimated | "A candle has a soft glow around it." |
| 6 | **Moonlight that casts shadows, even dark without a moon** | all mid and high | seen: s2005, `docks-moon` and `balmora-moonless`, before and after | none or less, estimated | "By night, shadows fall away from the moon." |
| 7 | **The sea follows the wind** | everybody; small on low | seen on high only: s2009, ash storm (clearly bigger waves) and thunderstorm (a little) | about 0, estimated | "In an ash storm the sea gets rough." |
| 8 | **Friends far away can be seen on low** | low: 8 of them (mid 24, high 256) | measured: s2189 at 4,600 units, 80 picture points change with the friend and 5 without | **measured: 4.8 ms for eight** (34.5 to 39.3, one run each, busy machine) | "Also on a weak computer you see your friends across the bay." |

**True, but only with a number, and hard to show:** in dark halls the picture gets brighter after a moment, as eyes do (mid and high, card, WebGPU). Measured in Vivec's Arena, 1.32 to 1.36 times as bright as on WebGL2, which lacks it.

**Costs that were measured** (Arc A750, 1920x1080, WebGPU, before the glow's mend): a whole frame on high 4.2 to 7.6 ms, of it 1.9 to 2.1 ms effects after the scene; on low 0.12 ms for those. Mid was never measured. Do not promise a frame rate.

## 2. True against the original, but not new

Already live, so no Christmas news, though it is what one sees first beside the original: shadows of the sun, water with waves, and brighter rooms (wares on Arrille's shelves are about twice as bright: 40, 26, 9 against 21, 12, 3). All seen and measured in s2145.

## 3. Where the original still looks better

| what | who sees it | known since |
|---|---|---|
| **Paler colours.** The ground's colour is 0.44 strong in the original, 0.37 in ours; the sky 0.40 against 0.35 | everybody | measured, 22 December; `?daycolour=1` is built and off, the maintainer decides |
| **Leaves like punched sheet metal**, with hard edges. The original has soft, fine twigs | everybody, near trees | seen; a soft rim comes after Christmas |
| **Candle flames pinkish white instead of yellow** *: 254, 222, 206 against 255, 255, 99. On low they are right (255, 252, 114) | mid and high, card | **new, measured today** on the picture of 22 December. The mend for pink lamplight (OT3-2898) is on the same curve and came later. By my calculation with its formula they become yellow again, about 254, 221, 110 to 160, if the flame has as much blue as on low; the new pictures must show it. Way back without a build: `[fx] off = ["hdr"]`, which also takes the glow and the eyes that adapt |
| **The shadow under the bridge of Seyda Neen looks very dark** beside the sunny bank | mid, high | seen. Corrected in pass 349: 24, 24, 21 on `60271e3a`, about as bright as that ground in the original (23, 21, 10); it was darker only in the build of 22 December |

Two traps in the comparison itself. **Water:** the creek changed twice since these pictures, so do not judge its colour from them. **Rain on WebGL2:** a build up to `60271e3a` shows no land at all (OT3-2909, mended since).

## 4. Not to be claimed yet

| what | what would carry it |
|---|---|
| Colour of the creek and harbour | the new pictures, step `snow` |
| Larger moons; more and smaller stars | a clear night with a moon in view; the stars are in the pictures, but nobody has set them beside the old sky |
| Light on the bottom, foam in a storm, the view under water | light on the bottom was seen once (s2003 `webgpu-world`, `60271e3a`), in the turquoise creek that has since become murky again: a new picture of a shore in sun; then one in a storm and one from below |
| Soft shade in corners, shadows at feet and posts | a pair with and without, dry ground |
| Smoother edges, fine grain up close, calmer relief | step `light` |
| Sun rays, wet ground in rain | a pose against the low sun; a street in rain |
| People who stretch, look around and dance | s2571, not passed so far |
| Chimney smoke, grey snow clouds, clearer clouds at the horizon | step `outdoor`, step `snow` |
| Clean ghosts, archers, the figure in the inventory window on WebGPU | s2187, s1011 |

**Seen, but leave it out:** warmer faces and lamps that warm what faces away. Both are in the pictures and nobody will notice them.

**Never say:** anything that is off (`daycolour`, `wind`, `lowfog`, grass, mirrored ships, lit windows, the list in [`release-look.md`](release-look.md) section 3), or that we mended faults which no player ever had.

**The release notes** ([`../RELEASE-NOTES-2026-12-25.md`](../RELEASE-NOTES-2026-12-25.md)) go beyond this in the section "Looks": "twice the view" is half as far again (16,384 to 24,576 units); "light on the bottom, foam at the shore", "sun rays, smooth edges" and "wood, plaster and stone that stay sharp" have no picture; leaves, moonlight and the glow are missing.

## 5. Five places that show it best

The spots of s2145, noon, clear weather, on high. The pictures are in `~/opentes3-work/pictures-for-you/retail-vs-ours/` (`pair-*.png`, `retail-*`, `high-*`, `mid-*`, `low-*`), not in the repository.

1. **Balmora, down the street** from Caius Cosades' door: the hills behind the town (rows 2, 3).
2. **The pier of Seyda Neen**, looking along the ship: the trees across the bay (rows 2, 3).
3. **Arrille's counter:** cup, jug, candles (rows 4, 5; and the pinkish flames).
4. **The pier again at night**, with a moon and then without one (row 6).
5. **A tree of the Bitter Coast from 28 m** (row 1): here the original's leaves are softer than ours.
