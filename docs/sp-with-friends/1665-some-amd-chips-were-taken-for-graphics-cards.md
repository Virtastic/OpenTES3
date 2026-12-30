# 1665: some AMD chips were taken for graphics cards and would have got the whole high tier

- **Where:** `play/index.html`, `omwGpuClass`. Page only. **Ticket:** OT3-2925.
- **What:** a chip inside the processor (integrated GPU) gets smaller shadows, a shorter view and none of the costly looks. The page
  knows an AMD chip by its name, by WebGPU's description or by its device number. Three things slipped through:
  - Chrome writes one chip as `AMD Radeon (TM) Graphics (0x000015E7)`, with a space the test did not allow, and that number was not in the list;
  - `AMD Radeon(TM) 660M`, `740M` and `610M` have no "Graphics" in the name;
  - WebGPU gave none of these pages a description or a device number, so only the WebGL name could tell, and its number was not read.
- **Who:** live, 13 to 22 December: 14 pages with the first chip (3 of them played the real game) and 4 with the others, of 654 pages that
  sent both names. The first is **the slowest machine anybody played on for long**: 36 fps median, a quarter of its time under 30, and
  its main thread is the limit, not the GPU.
- **Severity:** high for them. The live build has no such rule at all (every 8 GB machine is "high" with a view of 16,384). The Christmas build
  makes high much heavier (view 24,576, ambient occlusion, HDR, generated maps, bloom) and shields integrated chips from it: this one
  would have got all of it. The view distance control may only halve the tier's distance, so it would have stopped at 12,288 units;
  today it holds this machine at 8,192. With the cap it can go to 6,144.
- **Fix:** the name may have the space, 3 or 4 digits with M or S, or R2 to R7; the number in the WebGL name is looked up in the list;
  0x15E7, 0x1900 and 0x1901 are added. Cards keep what they had, `Radeon (TM) RX 480 Graphics` included.
- **Proof:** `server/test/gpu-class.test.ts`, "finding 1665": ten chips and ten cards by their live names, each with and without
  WebGPU. It failed on the first chip before. Not run on such a machine.
- **Left:** Firefox gives a rough name ("Radeon R9 200 Series, or similar") that says nothing about chip or card; such a machine stays on its memory's tier.
- **More names (OT3-3530, January, page only, not run):** on Linux a chip has often neither "Graphics" nor a number in its name, and
  `RX Vega 10` and `RX Vega 11` are chips although the cards RX Vega 56 and 64 are not. Now known: those two, `Radeon 780M` and its kin
  without "Graphics", the Steam Deck, `Intel(R) Xe Graphics`, and every AMD chip by the short name Mesa puts in brackets (`raven`, `phoenix`,
  `vangogh` ...). The other way round `navi`, `polaris` and `vega10` in the brackets are always a card, also when Mesa has no name for it yet,
  and so are Intel's `DG2` and `BMG`. Such a chip gets the limits for built-in graphics, not the low quality. Of these names only the shape
  `(radeonsi raven ACO)` was seen live (a Vega 8, which was known already); the others are written from memory, and the test says which.
  Look for `gpu=dgpu` beside such a name in the `[tier]` lines after the update.
