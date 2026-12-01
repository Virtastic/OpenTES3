# Order of work: the top 10 and the realism track, as bakes

Area: planning (all graphics tickets under OT3-1065). Priority: **P1** (it decides what the next three bakes carry).
Researched 2026-12-01 (sixteenth standing agent, pass 19): the Plane state of all 69 children of OT3-1065, the
`OpenTES3` log against the release 4 bake (`7cff872cd`, baked 12:13 UTC), each top-10 row's note, the archived
realism note's order, and `budget-realism-per-tier-combined.md` (the tier and CPU rules). The rule it follows is
CLAUDE.md's "fix everything first, then test once": items are grouped so each engine bake carries everything that
one harness run can judge.

## Where the top 10 stand (Plane, 2026-12-01)

| # | item | tickets | state | what is actually true |
|---|---|---|---|---|
| 1 | post-process AA | OT3-1068 | Shipped | landed and on, but **never ran**: the lexer fix `e0a2ba654` is not on `OpenTES3` yet (not in release 4); release 5 |
| 2 | "dark to light" detectors and stats hooks | OT3-1106 (P0), OT3-1105 | Backlog | measurement work; no change yet |
| 3 | texture atlas | OT3-1069 | In Progress | on by default and live, **builds nothing** (`atlasMeshes=0` in every live telemetry line); the 8 px chain fix and the rejection reasons are committed on branch `ot3-fan-atlasfix` (`135a77ea1`), not yet on `OpenTES3` |
| 4 | night posterization | OT3-1104, OT3-1110 | Backlog | nothing yet |
| 5 | demo out of openmw.data | OT3-1072 | Shipped | done |
| 6 | actor draws | OT3-1108, OT3-1114 | Backlog | nothing yet |
| 7 | mipmaps for world textures | OT3-1070 | Shipped | in release 4 (`ddefbcb03`); s1281 is the proof run |
| 8 | stable light cut | OT3-1071, OT3-1049 | Shipped | in; overflow 0 in the release 2c walk |
| 9 | two shadow cascades | OT3-1048 | Shipped | in (mid 2 x 2048, high 2 x 4096: 58 m / 44 m) |
| 10 | CPU/GPU telemetry, GPU-aware tier | OT3-1074, OT3-1134 | Shipped, Backlog | `gpuMs` is live (and misleads on Apple, see the budget note); the GPU name is not joined; the tier still ignores the GPU |

So five of the ten are done, two are done but unproven (1, 3), and three have not started (2, 4, 6). The realism
track has not started at all, and by the budget note it must not reach the GPU-heavy items before #10's second half.

## The order

Each row is one engine bake (plus the peer image where marked) and one harness run that judges all of it.

| bake | carries | why now | judged by |
|---|---|---|---|
| **A** (release 5, the next bake) | `e0a2ba654` (AA actually runs), OT3-1069 A1 (atlas accepts 8 px chains) + A2 (rejection counters) | both are "landed but doing nothing" fixes; every later frame comparison assumes them | s1068 on/off pairs per tier (and no `Failed parsing technique`); s1283 with A3 (meshes > 0, boot spread); s1281 (OT3-1070) |
| **B** measure first | the budget note's step 1 (`gpu=`, `px=`, `ss=`, `bound=` in telemetry), OT3-1134 (GPU-aware tier), OT3-1105 (light and shadow stats hooks), OT3-1108 (actor draw count), the quality preset Q1 + Q2 (`options-quality-preset-vanilla.md`), interior fog F1 (two settings lines) | cheap, mostly page and counters; afterwards every verdict says CPU or GPU and on which class, and slow machines get a lower tier and a way to choose one | `webgfxsettings.test.ts`, `clientdraws.test.ts`, `glperf.test.ts` (unit); s1280 night runs (OT3-1106's detectors on the new hooks); the preset scenario; a week of live `bound=` data |
| **C** CPU back | OT3-1114 (one draw per NPC body), OT3-1125 (instanced statics), OT3-1127 (dynamic resolution, after B's `bound=`); WebGPU round 11 rides its own track | the frame is main-thread bound outdoors on every machine measured (rule R-3): this buys the CPU the realism track's CPU items will spend | s989 both renderers (draws, frame p50) at Seyda Neen, Balmora, Vivec; s1280 (no pop); OT3-1108's counter before/after |
| **D** the tone base | OT3-1104 (dither), OT3-1110 (RGBA16F on mid/high + the curve with the E4 rule: PBR Neutral without its toe), F2 (interior fog colour by the brightness floor), NH1 (moonlit night haze), SN1 (snow shoulder) | every look item after it is judged through this curve; posterization is a live complaint | s990 look A/B (night, interiors, Solstheim, ashstorm), s1280 night (banding finding gone), s989 cost on the Arc times the class factors |
| **E** free realism, every tier | E1 height haze (OT3-1119), S1-S3 sky (OT3-1141), N1-N3 moons and stars (OT3-1142), clouds C1, water A1/A2/A4 (OT3-1147), foliage V1/V3a, windows W1/W4, lava L1 + L2, effects S2/S3 | under 1 ms together on the reference iGPU, shader-only, one WG5 regeneration; the biggest visible change per millisecond | s990 TICKETS per item (one run, many variants); s989 parity both renderers (ssim >= 0.80); s992 for the band |
| **F** mid | OT3-1133 half-res SSAO, OT3-1145 soft PCF, OT3-1157 generated normal maps (maintainer look call on stills first), PBR-lite + glass/metal classes, OT3-1152 triplanar, skin K1, sway | 3-5 ms on the reference iGPU: only after B gives integrated GPUs the low column and C/D are in | s990 mid variants; s989 `gpuMs` deltas; s742 mid memory |
| **G** high | GTAO, OT3-1115 god rays, OT3-1107 bloom, OT3-1109 eye adaptation, OT3-1153 SSR, hair K2/K3, clouds C2/C3, F4, OT3-1129 groundcover (licence first), OT3-1158 upscaled textures (`docs/LEGAL.md` first) | discrete and M4-class GPUs only; each needs its prerequisites (D for HDR, a licence or legal call) | s990 high variants; s989 at 2560x1600; s742 high memory |

Items that wait on someone other than an agent: OT3-1131 (MOP through the operator-mod route: a maintainer
decision), OT3-1129 (a groundcover licence or a procedural generator), OT3-1158 (the legal call), OT3-1157's look call.

## Critical path

`A` (release 5) -> `B` (telemetry, tier, preset) -> `D` (tone base) -> `E` -> `F` -> `G`, with `C` parallel to `D`
and `E` (it touches meshes and draws, not shaders, so the two bakes' changes do not collide; the coordinator may
fold C into D's bake if both are ready). The one hard ordering: **nothing GPU-heavy (F, G) before B**, because
today's tier puts an Intel UHD 630 on high.

Rough effort by the notes' own estimates: B 4-6 agent-days (most of it OT3-1134 and the preset), C 2-3 weeks
(OT3-1114 is the largest), D 1-1.5 weeks, E 1.5-2 weeks (many small shader items), F 3-4 weeks, G 4+ weeks plus
the decisions.

## How-to (for the coordinator, per bake)

1. **Pick the bake's tickets** from its row; fan out one agent per subsystem cluster (page and server; engine
   C++; shaders and omwfx; meshes and loader), each in its own worktree from `OpenTES3`.
2. **Each agent** follows its ticket's how-to (the ticket descriptions carry them in full) and, for a shader item,
   also: adds its define to `wasm-build/webgpu/permutations.mjs`, puts any new `.omwfx` through
   `server/test/fxlexer.test.ts` (it arrives with `e0a2ba654`) and `server/test/omwfxreserved.test.ts`, and adds its switch to
   `wasm-build/look-ab.mjs` `SETTING_OF` with a `server/test/lookab.test.ts` case.
3. **Integrate** by cherry-pick, run the full `npm test` and the Lua runner once on a pinned snapshot, then **one**
   engine + peer bake.
4. **Judge** with the row's runs only (a few scenarios, `HARNESS_LANES=2` at most), read the frames, and for each
   item record the Arc `gpuMs` delta and the class-scaled cost in `budget-realism-per-tier-combined.md`'s table.
5. **Move the tickets**: Awaiting Bake/Sweep at commit, Merged with the run's evidence, Shipped at the release.
   Any item whose scaled cost breaks the budget rule for its tier moves up a tier in the TIER table and the preset
   table (`options-quality-preset-vanilla.md` step 2) before release.

**Cost per tier:** this note adds nothing at run time; each row's cost is its tickets' (summed in the budget note:
low under 1 ms, mid 3.4-5.7 ms, high 6.7-12.5 ms on the reference iGPU at 1080p, before the class factors).
**Needs:** nothing of its own; each bake needs the engine rebake and, for B, the peer image (server metrics).
