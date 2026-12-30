# Graphics after Christmas: a roadmap in twelve steps (pass 324)

> **Rebuild (pass 328): partly overruled.** Skinning people on the GPU is ordered now (step 3), and OpenMW's water without its extra picture (!5501) is not needed (step 2). Steps 1 to 3 of this roadmap do not depend on the rebuild and should not wait for it.

OT3-1065, 2026-12-22, for the maintainer. Everything here comes after the release of 25 December. **Days** are working days of one agent with tests, without the bake and the proof runs.
**Rebake** means a new engine build; "page" means only the web page changes. Nothing here needs bought assets, and nothing adds to the HUD.

**Ordered by the maintainer on 2026-12-22.** The steps have agents of their own, and everything lands behind a switch. Step 3 still waits for the legal answer (row 66). What could come after the twelve steps is in [`pictures-2026-12-22.md`](pictures-2026-12-22.md), section 5.

**The idea behind the order:** first look at what we ship, then remove the waiting, then polish what everyone sees, and only then add new looks. Live numbers say why: three quarters of
the long freezes (a frame of 0.2 s or more) happen while the game waits for a file, and 6% when a new shader is made ([`hitches-streamed-reads-live.md`](hitches-streamed-reads-live.md)).

| step | what players get | days | risk | needs |
|---|---|---|---|---|
| **1. Look at what we shipped** | nothing new; we learn what each look costs on real laptops and see it in pictures | 2, mostly waiting | none | one week of live numbers with graphics time; the picture scenarios s2005 and s2009; your answers to rows 60-63 and 65 |
| **2. Files in small bites** | shorter freezes when something new comes into view: half of them fall from 0.44 s to 0.07 s on a test bench | done as a draft, 1 to land | middle: every file goes through it | page; `sfs-bytes-first.diff`; a week with an off switch |
| **3. Files in play order** | a new player's first loads in a quarter of the time (test bench) | 1, plus one recording | middle: 0.5 GB of archives and our own pack are swapped | **built 2026-12-22, off** ([`../PLAY-ORDER.md`](../PLAY-ORDER.md)); your yes to row 66 (`docs/LEGAL.md`), one recording, one run in the game; page and server, no engine build |
| **4. Small things everyone sees** | smoke that is dark at night, a doll without stairs, sharp letters on 4K | 2 | low | rebake; two drafts are ready, the third needs a rebase |
| **5. Smoother towns** | less work per frame for scripts and physics, most with friends around | 3 | middle: physics and scripts are the heart of the game | rebake of engine and sim peer; **built 2026-12-22 on three branches, not baked** ([`scripts-and-physics-cost.md`](scripts-and-physics-cost.md)); GPL code from OpenMW, as ours |
| **6. Surfaces with grain** | wood, stone and ground stay sharp at arm's length | done as a draft, 1 to land and tune | low, it is a matter of taste | rebake and shader bake; your yes after the pictures (row 67) |
| **7. Clean ghosts** | friends at another stage of a quest look like one clear shape, in their own colours | built (OT3-2475), to be seen in s2140 | low | rebake and shader bake |
| **8. Low laptops** | haze, stars, a shore and grain, still at 30 frames | 2 | middle: only real small laptops can judge it | in code since 2026-12-22, all off ([`low-tier-looks.md`](low-tier-looks.md)); left: a shader bake, s2097 on a small laptop, rows 71 and 72 |
| **9. Smooth edges on high** | hair, fences and roofs without stairs (SMAA, approved) | **code done 2026-12-22 (OT3-2069), not yet seen in the game** | low | rebake and shader bake; the method is under the MIT licence and named in the licence file (no tables are shipped); pictures from s2009 (`smaa`) and s1068 |
| **10. Weather you can feel** | smoke bends with the wind and spreads, puddles after rain | 4-5 | middle: puddles touch the ground shader | rebake and shader bake; puddles are a question of taste |
| **11. Light through windows** | soft beams by day in rooms with windows | 5-10 | high: a list of windows made by hand, a new shader | rebake; replaces the withdrawn draft of row 47 |
| **12. Sharper textures made on the player's own device** | the largest step in sharpness that is allowed: nothing is hosted | 10-15, with training | high: time and memory on small machines | only if step 6 leaves people wanting; a small network trained on CC0 photographs; high tier only |

## What decides whether to go on

- **After step 1:** any look that costs more than its budget on a real laptop goes off there first, by the switch in the live config, without a new build.
- **After step 3:** if waiting still leads the list of freezes, stay with loading. Looks can wait.
- **Before steps 10 to 12:** ask whether players notice. None of the three repairs a fault.

## Left out on purpose

- **Hosted texture and model packs.** Their licences do not allow it; `docs/LEGAL.md` keeps them with the player.
- **Skinning people on the graphics card, one draw per body.** Measured: little is left to gain ([`characters-up-close.md`](characters-up-close.md) section 7).
- **Upstream's new water without its extra picture (!5501).** A large merge into a file we changed a lot, for one saved pass. Look at it again when the graphics time of the water is known.
- **Temporal smoothing, ray tracing, frame generation.** Not in keeping with the look, or not possible in a browser today.
