# Why our noon is paler than the original's (OT3-2522, OT3-2529, 2026-12-22)

s2145, build fa9f1157, noon, Clear. The high pictures were taken apart on the CPU (curve, exposure and lift undone, bloom subtracted with a sky mask guessed from colour), so the last three columns are computed, not photographed. RGB of 255; in brackets the strength of the colour, 1 - min/max.

| Where | Retail column | High now | Bloom fixed | and `?daycolour=1` |
|---|---|---|---|---|
| Sky overhead, Bitter Coast | 126,168,232 (46%) | 130,165,216 (40%) | 127,161,211 (40%) | 123,164,227 (46%) |
| Sky overhead, Balmora | 134,171,229 (41%) | 137,168,214 (36%) | 134,164,209 (36%) | 131,168,225 (41%) |
| Mossy ground, Balmora | 49,43,24 (51%) | 77,70,45 (41%) | 77,70,45 (41%) | 83,73,44 (47%) |
| Trunk before the sky | 22,21,14 (39%) | 48,49,50 (5%) | 39,38,34 (12%) | 41,41,35 (14%) |

- **The brightness of 1.2, every tier:** each channel is lifted by itself, which pulls the three together. Low is exactly this and nothing else: 126,168,232 becomes 142,180,236.
- **The light's exposure, mid and high with the float scene:** the whole frame is dimmed to about 0.88 at a clear noon. That makes room for sunlit surfaces above 1; the sky is never lit above 1 and only gets greyer. At 0 instead of 0.3 the sky would be the original's, but snow at 1.1 and 1.3 would lie 3.5 levels apart instead of 6.5; 0.1 leaves 4.3.
- **Bloom:** it veiled what is dark in front of the sky (fixed), and added about 3 to 5 levels to the sky itself.
- **Not causes:** the haze takes the weather table's own fog colour (about a fifth of the way at Balmora's far roofs, where the original is hazier still); eye adaptation does not show in the sky's numbers.
- **Flat, sunlit surfaces** are 1.5 to 1.8 times as bright as in the retail column (pier planks 49,49,42 against 88,87,77, low, measured), more than the lift explains. Read, not tested: noon light falls from the true height of the sun (`match sunlight to sun`), and sun plus ambient may exceed full light (`clamp lighting = false`; `?suncap=1`, OT3-2456). Walls are nearly equal. Pass 337.
- **What stays after both:** shade is lighter than the original's (the lift itself, 1.2), so the contrast of a whole picture stays lower: a spread of 63 against 75 at the Bitter Coast trees.
