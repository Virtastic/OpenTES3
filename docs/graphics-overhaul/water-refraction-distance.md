# The picture under the water is drawn as far as the eye can see

> **Rebuild: obsolete, step 2** (all of it), and **a reason to widen step 1** ([`webgpu-step1-low-mid.md`](webgpu-step1-low-mid.md)). Until then a small engine change helps high and mid.

OT3-1065, notes only, pass 330, 2026-12-22. Not in the Christmas release: engine changes close on 23 December, 12:00 UTC, and it needs pictures. **Priority P2, effort S.**

## What we have now (read)

To show the bottom through the water, `Refraction` (`openmw/apps/openmw/mwrender/water.cpp:329`) culls and draws the world a second time, into 512 x 512 (low) or 1024 x 1024. Three things bound it:
only what reaches below the surface, nothing smaller than 30 pixels of that small picture, and not at all when no ground in view lies under water (`HeightCullCallback`). **Nothing bounds the distance.** It reaches as far as the tier sees: 24,576 units on high.
Far away the buildings are merged into chunks of up to several cells, and nearly every such chunk near a coast reaches below the surface. So the 30-pixel rule removes none of them.

The mirror beside it does have a limit, 8,192 units (OT3-2417): `ClipCullNode::setMaxDistance` in the same file. The refraction never calls it.

## What it costs (computed)

Merged parts drawn again for the water, median of 24 views from where people stand (part cull's model, boxes, so upper bounds; ground, people and sky come on top):

| | tier | main view | under water, today | only to 8,192 | saved |
|---|---|---|---|---|---|
| Vivec | high | 702 | **304** | 127 | **177** |
| Seyda Neen | high | 639 | 217 | 111 | 106 |
| Balmora | high | 584 | 147 | 72 | 75 |
| Vivec | mid | 322 | 160 | 123 | 37 |
| Seyda Neen | mid | 308 | 130 | 105 | 25 |
| Balmora | mid | 288 | 67 | 52 | 15 |
| all three | low | 225 to 228 | 45 to 115 | the same | 0 (low ends there) |

At 7 to 9 µs a draw: **high 1.2 to 1.6 ms of main thread in Vivec, 0.5 to 1.0 in the other two; mid 0.1 to 0.3 ms.** An integrated GPU on high is held to 12,288 units, so it gains what mid gains. The step `refraction`
of the night plan (s989 `norefr=1`, low) would time the whole pass; it will probably fall off that night.

## What one would see (computed from `water.frag`)

Share of the sea bottom in the final colour at 8,192 units, with water colour 1 (low's formula; mid and high use another one that lets blue and green through further, so it is more there):

| eye above the water | bottom 5 units deep | 20 | 50 | 150 |
|---|---|---|---|---|
| 250 (a quay) | 4% | 1% | 0 | 0 |
| 700 (a roof) | 19% | 7% | 3% | 0 |
| 2,000 (a hill) | 55% | 29% | 14% | 5% |

From the ground it cannot be seen. **From a hill it can:** shallow water far away would turn to the colour of deep water, chunk by chunk. So the limit has to grow with the eye's height: the larger of 8,192 and 16 times the height above the water.

## The change

1. `Refraction::apply`: `mClipCullNode->setMaxDistance(std::max(limit, 16 * height))`, none under water and none indoors. `ClipCullNode` already reads the value in every cull. No shader, so no new bake of them and no new pipeline list.
2. A setting beside `web reflection distance`, a page switch (`?refrdist=0` for today's), a name in `[fx]`.
3. **Pictures decide:** Vivec from a canton's top, the Bitter Coast from a hill, Seyda Neen's shore, each with and without. Fault to look for: a patch of sea that changes colour as one walks.
4. Proof: s989 on high, Vivec, `draws=` and the frame time, both ways, on an idle machine.

**Worth it?** Only if step 2 of the rebuild is more than some weeks away. If step 1 is widened to this pass, do not build it.
