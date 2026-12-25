# Ghosts, atronachs, netches and see-through things indoors

2026-12-23, for OT3-1065. The question: is anything too bright, invisible, drawn in the wrong order, cut off at walls or water, or casting a shadow it should not?
**No fault that a player would see. Nothing to mend before Christmas.**

How far this is proven: the shape flags, materials and places are counted in the retail files; lanterns, Dwemer tubes, ghosts, netches and cobwebs were drawn by the host tool with the shaders' sums (WebGL2 and WebGPU have the same source; high is with the filmic curve and gold lamplight, low without). Particles were read and counted, **not drawn**. Nothing was seen in the game.

## Creatures

| what | verdict | why |
|---|---|---|
| Flames, frost and sparks of the atronachs; wisps of ancestor ghosts, bonelords, bonewalkers, Sleepers, specters; Dagoth Ur's aura | in order; brighter than the original on purpose | OT3-1312 draws them at 70 to 100% of their texture; the original lit them like the wall, 4 to 22% in their tombs. None has colour keys that this would wash out. They only add light, so their order cannot be wrong |
| Bodies of ancestor ghosts and specters in a tomb | in order | faint but visible (alpha .45 and .90); in the original almost black. The ancestor ghost casts no shadow, the specter (.90) does |
| Seams inside a ghost's body | as in the original | each part writes depth. Clean bodies exist for people at another stage of a quest (OT3-2475), not for these |
| Netches from below, noon and night | in order | the same light as the original within 5% at noon, somewhat darker at night; the betty's own glow shows |
| Glow of the ash creatures | nothing to see | no ash slave, zombie or ghoul has a glow, a see-through part or particles in its files. Only the Ascended Sleeper has wisps, above |
| Cut at walls and water | in order | particles fade over a third of their size. Water writes depth before the copy they fade against, on every tier, so they fade at its surface too |

## Things in rooms

1,546 blended shapes in 414 models are placed indoors.

| what | verdict | why |
|---|---|---|
| Bottles, glass armour, glass weapons | in order | not see-through in the files at all: 0 of 16 potions, no glass piece among 237 armours and 205 weapons |
| Windows | in order | no blended window indoors; the only panes are in two lanterns (154 placed) |
| Paper and glass lanterns, about 2,000 | **a matter of taste** | the original shows a lit lantern at exactly its texture; ours adds the room's light: 1.5 to 2.3 times. The paper is paler and the pattern a little weaker, still readable. Same on low and high |
| Dwemer tubes, 605 | **a matter of taste** | 1.4 to 1.5 times; orange turns a little yellower, most on low |
| Kwama eggs, 1,555 | **a matter of taste** | the glow in the egg is about 1.4 times the original's (counted). Seen from below, the shell can hide the glow; the original sorts the same two shapes the same way |
| Cobwebs, 156 | in order | the clear part of the card writes depth, so the shade in corners (SSAO) is worked out for the card, not the wall behind it. Computed in a tomb: a tenth of the card differs, by 6%. Not visible |
| Tapestries, rugs, banners | in order | about 9% soft edge, sorted |
| See-through things under water | in order | only 7 of 193 rooms with water have any: Dwemer tubes and crystals |
| Light shafts | in order | the only ones are the beams of one ice wall in Bloodmoon |
| Fog | in order | blended shapes take the fog's colour, added light fades to nothing |
| Shadows indoors | in order | only people and creatures cast there; no window, web, banner or bottle can |

## After Christmas, if wanted

One rule would settle the three matters of taste (OT3-1065, agreed for after Christmas):

1. **What:** in `objects.frag`, after `clampLighting(lighting)`: `float own = max of getEmissionColor().rgb * emissiveMult; if (own > 0.55) lighting = min(lighting, vec3(max(own, 1.0)));`, on both paths (PBR and plain), and the same in `objects.vert` for vertex lighting.
2. **Whom:** lanterns, Dwemer tubes, kwama eggs, lava, Sixth House jewels, paper lamps in the street. Not particles (they have their own stop) and nothing with emission of 0.5 or less, so mushrooms and plain walls stay as they are.
3. **Cost and proof:** no new shader key, a WGSL bake and an engine rebake; off behind a switch until a picture of a paper lantern, a Dwemer tube and an egg beside today's has been seen.

On mid and high the corner shade is also laid over flames that stand in front of a dark corner. Read, not measured.
