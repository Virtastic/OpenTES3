# WebGPU per-cell pipeline prewarm and a shipped baseline list (OT3-1065 pass 315)

> **Rebuild (pass 328): obsolete, step 2.** G1, G2 and G5 were never built and need not be: solid things take about 3 shaders a tier.

**Status 2026-12-22 (OT3-1836):** G3, G4 and the shared limiter (section 6) are built: the list is keyed by
`wgsl/content.hash` (written by `wgsl-bake.mjs`), holds 256 entries with the least recently seen out first, an
entry unused for 8 sessions goes, and lists of other shaders are removed on save. The draws' own async
creations count in the prewarm's limit of 8 but are never queued behind it. Per-cell tags (G1, G2) and the
shipped baseline (G5) are still notes.

The rest of this note is as written at `ce5bbdd94`. Follows `webgpu-pipeline-prewarm-plan.md`
section 5 ("per cell"), which OT3-1789 (`38c892614`) and OT3-1792 (`1cb6e8cc3`) left open.

## 1. What we have now (OT3-1789 + OT3-1792, hotfix 15, unproven: s1714)

- **OT3-1789:** `pipelineFor` creates at most `kSyncPerFrame = 2` pipelines synchronously per frame
  (`scene_logic.hpp:940`); the rest go to `startAsync(...)` (`createRenderPipelineAsync`,
  AllowSpontaneous) and the draw is **skipped** until the pipeline lands. A `nullptr` placeholder in
  `pipelines[h]` marks a key as pending, so a second request does not start it twice. There is **no
  cap on async creations in flight** from this path.
- **OT3-1792:** every created pipeline is recorded as `"<vs>\t<fs>\t<key hex>\n"`
  (`recordPipeline`, `wgpu_scene.cpp:995`) and saved every 2 s or more to
  `localStorage["omw.wgpu.prewarm/" + __ENGINE_VER]`. On the first `beginFrame`, `prewarmTick` parses
  the list (`parsePrewarmList`: decode, re-encode must match, module hashes must match, at most
  `kPrewarmMaxEntries = 192`) and starts async creation, 8 in flight (`kPrewarmInFlight`). The **first
  `loadingOff`** holds the loading screen through `omw_wgpu_prewarm_hold` for up to
  `kPrewarmHoldMs = 3000`.

**Gaps this note covers:**

| # | Gap | Effect |
|---|---|---|
| G1 | The prewarm runs **once per boot**. After `Ready`/`TimedOut`, `holdLoadingScreen` always answers no | Each later cell load (door, travel, Mark/Recall, a crossing with a load bar) shows its burst of skipped draws (1789 pop-in) or up to 2 sync compiles per frame |
| G2 | The list is one **union with no cell information** | Only boot can use it, and boot compiles all of it (Mournhold keys while you stand in Seyda Neen) |
| G3 | The recorded set **freezes at 192**. It is seeded with the old list first, so stale keys never leave and new ones are dropped once it is full | After a tier change (MSAA/HDR change the key's targets) the list fills with dead keys |
| G4 | It is keyed by `__ENGINE_VER` | Every bake, **including C++-only hotfixes that change no WGSL**, starts cold. Old versions' entries are never removed from localStorage (about 30-60 KB each, a leak with no end) |
| G5 | The first boot after a bake, and every new browser, has **no list** | The worst case (first-time player on a weak iGPU) gets no help |
| G6 | 1789's async path has no in-flight limit and no priority | A cell load can start 40+ async compiles at once, and they compete with the prewarm's 8 |

## 2. Learning which keys a destination cell needs

### Option A: per-cell tags in the same localStorage list (recommended, first)

- **The tag.** Interiors: `i:` + the cell id (lowercase name), hashed to 32 bits. Exteriors: `x:` + the
  region id (`Region` of the destination cell), not the grid cell. Region granularity is right: keys
  depend on the content mix (flora, water, statics family), which follows the region. About 20
  exterior tags exist for the whole game.
- **Telling the scene the destination.** Add a weak hook beside `omw_wgpu_prewarm_hold`:
  `extern "C" void omw_wgpu_cell_begin(const char* tag) __attribute__((weak));`, called in
  `MWWorld::Scene::changeToInteriorCell` and `changeCellGrid` **before** their `Loading::ScopedLoad`
  (scene.cpp ~1190/1252/1318), when the destination is known and nothing is loaded yet. WebGL2 and
  native builds link it as null, as for OT3-1792.
- **Record what the cell uses, not only what it creates.** Recording only creations (today) would tag
  a pipeline to the first cell that needed it, and Caldera would never learn that it needs Balmora's
  terrain pipeline. So each pipeline entry gets a `usedEpoch` word. On a map hit in `pipelineFor` (not
  on the last-key memo hit, which costs nothing), `if (entry.usedEpoch != tagEpoch) { mark(tag, idx);
  entry.usedEpoch = tagEpoch; }`, one compare per lookup. `cell_begin` bumps `tagEpoch`. Recording stops
  600 frames after the load (the existing warm-up rule), so walking far from the door does not tag the
  next region's keys to this interior.
- **Format v2** (v1 lines still parse; a v1 line becomes an untagged entry):
  ```
  #v2 <wgslHash> <session counter>
  <vs>\t<fs>\t<key hex>\t<last-seen session>      one per entry, index = line order
  @<tag hex>\t<last-seen session>\t<idx>,<idx>,...  one per tag
  ```
  An entry's key is about 120-160 bytes (300 hex chars). With 256 entries plus 64 tags of about 40
  indices each, that is about 85 KB, far under the 5 MB origin quota.

### Option B: a server-shipped per-cell manifest built in the harness

- A harness tour dumps the same tagged list (see section 5) for every tag it visits. This works before
  any player has visited a cell, but only covers what the tour visits, and only for the tiers it ran.
  It is the **baseline** of section 5, not a replacement for A: a player's own list wins because it
  matches their exact targets and settings (Options pins, OT3-1794).

### Option C: predict from the NIF manifest (later)

- The pass 313 key checker (`webgpu-key-checker.md`) builds a NIF tuple manifest. Joining it with
  the cell's references (ESM) would predict keys per cell with no visit. It is exact only if the
  checker's rules match the engine, and it covers neither post nor sky keys. Park it until the checker
  has shipped and shows 0 missing.

**Recommendation:** A, with B as the baseline. C is not worth it yet.

## 3. Bounding the list

- **Entries:** cap 256 (up from 192), evicted by least-recent `last-seen session`. An entry not seen
  in 8 sessions is dropped at save. When the cap is reached, a new key **evicts the oldest entry
  instead of being dropped** (fixes G3). Tag lines that point at an evicted index lose it.
- **Tags:** cap 64, least recently visited out first. Each tag keeps at most 64 indices, so one tag
  cannot hold the whole list.
- **The storage key.** `omw.wgpu.prewarm/<wgslHash>`, not `__ENGINE_VER` (fixes G4): a key is valid
  as long as the WGSL modules and the `PipelineKey` encoding are unchanged. Exact-match decoding
  (re-encode check plus module hash) already makes a stale entry harmless. `wgslHash` = the sha256
  prefix of the baked `wgsl/` tree plus `kPipelineKeyFormat` (a new constant, bumped whenever
  `encodeInto` changes). It is written into a stamp at bake time (no such hash exists today; add it to
  the WGSL bake step). On save, **remove every other `omw.wgpu.prewarm/*` key** (fixes the leak).
- **Targets.** Keys carry color formats, depth format and sample count. A tier change makes some of
  them unusable on this machine. Filter at prewarm time: start only the entries whose
  `(colorFormats, depthFormat, sampleCount)` tuple has been seen by `pipelineFor` in this session
  (the boot's first frames show the scene pass's targets), and leave the rest stored. They come back
  if the player changes the tier back. Eviction by last seen removes them in time.

## 4. The per-cell prewarm and the hold limit

On `omw_wgpu_cell_begin(tag)`:

1. Look up the tag's index list, keep the entries that are **not already in `pipelines`**, and that
   match the session's targets. If the tag is unknown (first visit), use the union of the tags with
   the same prefix (`i:` or `x:`) that were seen in the last 3 sessions, capped at 32 entries and with
   no hold (step 3).
2. Put them **at the front** of one shared async queue (section 6). Boot leftovers (TimedOut) move
   behind them.
3. **The hold.** Generalize `PrewarmState` to one *generation* per load: `beginLoad(n)` resets
   `total/started/done` for this load, and `holdLoadingScreen(heldMs)` uses a per-load limit:
   - **boot:** 3000 ms (unchanged);
   - **known tag:** `min(1500, 60 ms x missing)`, and no hold at all when `missing <= 2` (the sync
     budget absorbs two pipelines in the first frame);
   - **unknown tag (guessed union):** 0 ms. Compile in the background only;
   - **session budget:** at most 10 s of total hold per session after boot. Then the per-cell holds go
     to 0 and only the background prewarm stays. A player who loads 40 doors is never stuck behind
     40 loading screens of 1.5 s.
   - `loadingOn()` during a hold already ends the held screen first (OT3-1792); keep that behaviour.
   The 60 ms per pipeline figure is the low end of the 50-500 ms per pipeline seen on iGPUs (plan
   note). It is a guess until the s1714/1717 data lands, so make it a constant.
4. **Travel and Mark/Recall** go through `changeToInteriorCell`/`changeToExteriorCell`, so they need
   no extra hook. Silt strider and boat travel show the loading screen longer than a door does anyway,
   so the hold is usually hidden inside the load itself.
5. **Device loss** (OT3-1498 recovery) empties `pipelines`. After recreation, re-run step 1 for the
   current tag with the boot hold rule.

## 5. The shipped baseline list (fixes G5)

- **The tour.** A harness scenario (proposed s1717, one lane on the Arc) with `?wgkeys=dump` walks:
  Seyda Neen census office (interior), Seyda Neen exterior with water, a fight (creature + spell
  VFX: Frost/Lightning shield and an Alteration area, pass 307), Balmora (s992 path), a silt strider
  to Vivec, a Mournhold load and a Solstheim boat, rain and an ash storm (weather particles). At the
  end the probe `omw_wgpu_prewarm_dump()` returns the v2 text, which the scenario writes to its
  artifacts. Run it once per **tier** (low, mid, high: their MSAA and HDR targets differ) and per
  canvas format (bgra8 vs rgba8: Chrome on Windows/Linux vs macOS). That is up to 6 runs of about
  10 min; without a Mac in the harness, the rgba8 set is generated by rewriting the format byte, which
  stays exact because the decode checks the re-encode.
- **The file.** `wgsl/prewarm-baseline.txt` next to the WGSL (it ships with the engine image, Range
  and `.br` like the other WGSL files), with header `#v2 <wgslHash>`. About 6 x 50 KB raw, roughly
  50 KB brotli for all of it. Fetch it only on WebGPU, only when there is no local list for this
  `wgslHash`, in parallel with the device request so it costs no boot time.
- **The stamp is the WGSL hash, not the engine version.** This resolves the chicken-and-egg problem:
  the tour runs on bake N, and its file still matches bake N+1 if the WGSL did not change, which is
  true of most C++ hotfixes. When the WGSL changes, the stale file is parsed and every entry is
  rejected by the module hash check (a cost of a few ms), and the next tour refreshes it.
  `deploy/lib/verify-images.sh` prints a **WARN, not an error**, when the baseline's stamp does not
  match the image's `wgslHash`. A stale baseline must never hold a release (ship-what-is-ready).
- **Merge rule.** Local list first. Baseline entries fill up to the cap, are tagged with the baseline's
  tags, and get `last-seen = 0`, so this player's own keys evict them first.

## 6. Interaction with OT3-1789's async path

- **One limiter.** 1789's `startAsync` and the prewarm share one in-flight counter. The cap is 8 on
  desktop and 4 when `omwIgpuCap` (rank 2) is on. Three priorities: (1) a key a draw is waiting for
  now (1789), (2) the current cell's prewarm, (3) boot or guessed leftovers. When the cap is reached,
  a priority-1 key still starts right away (it may exceed the cap by up to 2 per frame), so the scene
  never waits behind the prewarm. Today 1789 has no cap at all (G6), so this also bounds a
  40-key burst.
- **Same placeholder.** The prewarm keeps inserting the `nullptr` placeholder before `startAsync`, so
  a draw for a pending key is skipped (1789) and never starts a sync duplicate. A prewarm entry that a
  draw has already started counts as skipped (`onSkipped`, as today).
- **Sync budget.** Unchanged: 2 per frame. During a hold the screen covers the frame, so skipped draws
  cost nothing visible. That is why the hold exists.
- **Errors.** Async failures go to `failed` and `gpuErr`, never to OT3-1498's fatal check (as in
  OT3-1792). A failed entry is dropped from the list at save.

## 7. Telemetry and proof

- The `[telemetry]` line adds `pw=<loads>:<hit>/<miss>:<heldMs>`, where hit means a draw found its
  pipeline ready in the first 60 frames after a load, and miss means it was skipped or created sync.
  Alongside `pipelinesNew` (pass 176 counter), this shows whether per-cell prewarm removed the
  post-load bursts.
- **s1714** (written, not run) proves the boot path. A new **s1718** would extend it: boot twice, then
  on boot 2 go through a door to a visited interior. Expect `omw_wgpu_prewarm(…)` generation 2 with
  `done == total`, fewer skipped draws in the 60 frames after `loadingOff` than with `?wgprewarm=0`,
  and a hold of 1.5 s or less. A first boot with an empty localStorage must report the baseline
  (`prewarm: N baseline`).
- **Host tests** (`scene_logic_test.cpp`): v1 to v2 parse, LRU eviction at the cap, tag index
  rewrite after eviction, the target filter, the hold rule table (boot, known, unknown, budget
  spent), and the priority limiter. **Static node test** (extend `webgpu-prewarm.test.ts`):
  `omw_wgpu_cell_begin` is weak and called before both `ScopedLoad`s, the storage key uses
  `wgslHash`, and save removes other versions.

## 8. Cost, risk, priority

| Part | Effort | Rebake | Risk |
|---|---|---|---|
| G3/G4 fixes (LRU, `wgslHash` key, leak cleanup) | 0.5 day | engine + WGSL stamp | low; exact match keeps it correct |
| Per-cell tags + hold (sections 2A, 3, 4) | 1-1.5 days | engine (C++ in scene.cpp + bridge) | low-medium; a bad hold rule makes doors feel slower, bounded by the 1.5 s and 10 s caps |
| Shared limiter (section 6) | 0.5 day | engine | low |
| Baseline + tour s1717 (section 5) | 1 day + 6 tour runs | none for the file once the loader is in | low; stale file is inert |

- **Memory:** about 1 MB of driver objects per 100 pipelines (plan note). The per-cell prewarm only
  compiles what the cell is known to use, so it adds less than the boot union does today.
- **Multiplayer:** none (client-local). **Look:** none (fewer skipped draws). **Licensing:** none.
- **Priority: P2,** after the hotfix 15 proof. First read s1714 and the live `pipelinesNew` after
  cell changes. If the post-load bursts are a few pipelines, the 2/frame sync budget already hides
  them and only the G3/G4 fixes and the baseline are worth doing. Do the G3/G4 fixes in any case
  (P1-small): every C++ hotfix currently throws away every player's list, and old lists leak in
  localStorage.
