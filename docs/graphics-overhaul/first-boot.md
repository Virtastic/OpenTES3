# First boot on low-end hardware: page load to the Seyda Neen dock (OT3-1065, pass 226, 2026-12-04)

Notes only. Area: memory / loading, performance. Evidence: the live client telemetry of 2026-12-01
(`~/opentes3-work/logs/live-chargen-20261201/*.log`: 8 `[boot]` timelines, the `[mw] preloaded` lines, the
`[sfs] slow read` lines, the `chargen=1` telemetry windows of 3 sessions), `play/index.html` and `play/streamfs.js`
on OpenTES3 `d1c55352a`. No harness run, no bake (the hotfix 13 proof was running). Companion of
`archive/loading-first-look.md` (what is on screen), `archive/loading-boot-and-streaming.md` (OT3-1072/1118/1124, the
demo split), `perf-memory-loading-caches.md` and `webgl2-program-link-stalls.md` (OT3-1649).

## The first visit as the Christmas release plays it (2026-12-23, after findings 1930 and 1931)

From the click to the ship, a new online character, empty browser, tier low, the server's files. Seconds are the line's own time at 25 Mbit/s
(0.32 s a MB). The megabytes and the times marked * were measured in Chromium on a busy laptop with software drawing, without a world server.

| step | MB | seconds | what the player sees | waits for |
|---|---|---|---|---|
| sign-in page, then Google or Discord | under 1 | the player's | the sign-in | - |
| name, character, Play | 0 (now up to 50 come meanwhile) | the player's | the characters | - |
| game page | 0.4 | 0.2, then up to 2 for the server's word and the choice of renderer | "Preparing" | - |
| engine: `openmw.wasm` 6.1, `openmw.data` 9.0 | 15.0 | 4.8, none if it came during the characters | "Downloading the game engine", MB | page. Compiled while it comes: ready 0.25 s* after its last byte |
| content files (3) | 35.4 | 11.3, none if they came before | "Downloading the game data", MB and % | file list |
| the bytes the load reads | 22 (was 160) | 7 | the same | content files |
| the engine loads | 0 of its own | 10 to 19*, 29* with the main thread three times slower | "Loading Morrowind"; the page stands still, the bar creeps by the clock | all of the above |
| meanwhile: intro 26, guide 2, sounds 10 | 38 | 12 | - | - |
| the intro | - | 58, Esc skips it | the film | the load |
| meanwhile: menus of the creation 24, first sounds, then the pieces around the start | about 100* by its end | - | - | - |
| the ship, name, race | 0 waited for | the player's | the game | - |
| the hatch, Seyda Neen | fetched while the ship is played | findings 1214, 1766 to 1768 | the game | - |

- **Before the engine starts: 74 MB, 24 s** (was 251 MB, 80 s); 23 MB, 8 s, for somebody who spends 16 s on the characters.
- **All of the first two and a half minutes: 340 MB***.
- **Does the bar tell the truth?** Since finding 1930 it goes by bytes during the download. In "Loading Morrowind" it is a clock, because the page
  cannot be told anything while the engine loads.
- **Second visit:** engine and data come from the device. Chromium also keeps the compiled engine; how much that saves was not measured.
- **Own files:** in single player the archives and content files are read from the player's folder, only the engine is downloaded. Online the
  player shows ownership with the content files and then plays with the server's.
- **Shaders (WebGPU):** the shipped list is prepared during the intro (finding 1669). Not measured here.

**The CDN keeping `openmw.wasm` and `openmw.data`** (the maintainer's question) takes 15.0 MB a visitor off our server's line. A visitor
alone gains nothing: their own line is the limit. It counts when our line is full. How fast that is was never measured; at 1 Gbit/s
40 newcomers with 25 Mbit/s fill it.

| newcomers | GB off our line | of all they load in the first minutes | sooner, if all come at once and our line has 1 Gbit/s |
|---|---|---|---|
| 100 | 1.5 | 34 | 12 s (59 -> 47) |
| 256 | 3.8 | 87 | 31 s (152 -> 121) |
| 1000 | 15 | 340 | 2 min (9.9 -> 7.9) |

The same table for finding 1930: 251 -> 74 MB before the start, so 256 at once wait 152 s instead of 514.

## F1 and F2 below: what is left of them (OT3-1683, OT3-1684; 2026-12-24)

**F2, the 277 MB wait: done by finding 1930, nothing left to split.** The page waits for the content files and the 21 MB of the archives that
the load reads. Film, guide, sounds and the pieces around those bytes come behind it. More cannot be moved: the engine loads the ship in one call
before the film's first picture and reads all of it there; whatever is not here then is a wait with the page frozen.

| new character, s2221, 24 December, one run, 25 Mbit/s, WebGPU, asset pack (measured) | as it ships | whole pieces (`?startbytes=0`) |
|---|---|---|
| everything downloaded when the engine starts, the engine itself included | 134 MB | 309 MB |
| first picture | 48.9 s | 109 s |
| the ship is there, behind the film | 69 s | 129 s |
| waits for an archive before the first picture, and on the ship | none over 1 ms | none |

The 134 MB are more than the 74 MB of 1930's own runs. Most likely (computed, not looked at on the line): the harness has no compressed content
files, so they travel as 94 MB and not as 36; 94, the 21 of the archives and the engine's 15 make 130.

**F1, the list of pieces:** the new character's is not stale. Computed from the archives' directories: the start recorded for finding 1930
touches exactly the 77 archive pieces on the list of October, none more, none fewer. The seven pieces this note missed in it (S2) hold outdoor
and house models of towns and textures: no file in them is read by that start. They belong to what lies behind the hatch (OT3-762, findings 661, 668, 1214),
not to the start. The returning character's list was the stale one: ten pieces, mended.

**Not known:** the run watched the ship for about 20 s after the film. s1683 records 60 s and the dock. It must show no file of the archives read
for the first time on the ship that is neither among the start's pieces nor named ahead.

## The boot path on 2026-12-04, with the live numbers

| step | warm (returning, same engine) | cold, new character | source |
|---|---|---|---|
| page script | 0.2-0.5 s | 0.2-0.3 s | `[boot] scriptStart` |
| downloads held before the engine starts | 99 MB from the device store, 0 fetched | **277 MB, 241-277 MB fetched** (281 chunks) | `[mw] preloaded` |
| engine start (wasm instantiate incl. compile) | 1.5-2.8 s | 18.4-24.5 s (download-bound) | `engineStart` |
| first frame | 4.0-6.7 s | 22.6-27.4 s | `firstFrame` |
| intro movie | - | 27.4 -> 30.5 s | `videoStart/End` |
| released (playing) | 7.7-11.0 s | 33.7 s (MP), 42.8 s (SP) | `released` |

What the cold 277 MB is: `openmw.data` (33.5 MB br) and `openmw.wasm` (5.7 MB br) go first, then the blocking
`StreamFS.preload` list of `play/index.html` (~line 5620-5705): the ESMs (~93 MB raw), the arrival sounds, and for a
new character (`__omwNewGame`) **79 archive chunks of 2 MB (158 MB)** recorded once by s183's `bootSet` (Jenkins #245),
the 35 chargen voice files, and `mw_intro.bik` (26 MB). The 2 MB chunk is the unit (`streamfs.js:56`), so a 40 KB
mesh costs a whole chunk.

Time spent on that hold per connection (277 MB, payload only):

| link | time |
|---|---|
| 10 Mbit/s (weak DSL, rural 4G) | ~3 min 40 s |
| 25 Mbit/s | ~1 min 30 s |
| 50 Mbit/s | ~45 s |
| 100 Mbit/s | ~22 s (the live cold sessions: 18-24 s) |

The wasm compile itself is not the problem: `instantiateStreaming` is used (`play/index.html:404-426`), and the warm
`engineStart` of 1.5-2.8 s includes it. Chrome's code cache makes the second visit cheaper still.

## The top 3 first-impression stalls

### S1. A new player waits 1.5-4 minutes on a 10-25 Mbit/s line before anything moves

158 MB of the hold are archive chunks for the prison ship. The bar moves, but on a slow link this is the single
largest wait of the whole first session, and most of it is padding: whole 2 MB chunks for small files.

### S2. The ship's boot set is stale, so the prison ship still blocks on cold reads

The chunk list was recorded once and the asset pack and engine changed since. The live new-character sessions show
blocking reads **inside the Imperial Prison Ship** with `pf=0` (nobody had named the chunk), 0.4-0.76 s each, about
4.5 s in total, at chunks that are not in the list:

| read | chunk index (MB / 2) | in the list? |
|---|---|---|
| `Morrowind.bsa@252MB` 758 ms (tx_vine_01, tx_urn_01, tx_turf00) | 126 | no (124, 127 are) |
| `Morrowind.bsa@276MB` 621 ms | 138 | no |
| `Morrowind.bsa@164MB` 464 ms | 82 | no |
| `Morrowind.bsa@48MB` 639 ms, `@58MB` 415 ms | 24, 29 | no |
| `openmw-web-assets.bsa@66MB` 679 ms, `@42MB` 630 ms | 33, 21 | no |

Several of these hold Seyda Neen exterior meshes (`ex_hlaalu_*`, `ex_imp_*`): the hatch-area prefetch (OT3-762,
mode 2) named them in the background, but the engine read them first. The list both misses what is read now and
carries chunks that are no longer read (it is never re-checked).

### S3. Leaving the ship: 1-3 s freezes on the dock and in the census office

The `chargen=1` windows at `cell=-2,-9` (3 sessions) show `worstFrameMs` of **3241, 2110, 587, 392 ms** with
`sfsStallMs` of 1167, 2032, 569, 340 ms in the same windows: the freezes are cold reads, not GPU. The slow reads
there are actor animation and creature files: `xbase_animkna.kf` / `base_animkna.nif` (the beast-race skeleton:
Argonian/Khajiit dock NPCs, or a beast player) at `Morrowind.bsa@16-20MB` (chunks 8-10, three reads of 570-779 ms),
`shalk.nif` / `xshalk.kf` 817 ms, `azura.nif` / `xazura.kf` 761 ms. The cell prefetch names the model files of the
landing area (`Scene::prefetchNearbyFiles`), but the `.kf` animation sources and the `x*.nif` skeletons that an
actor loads on spawn are not in what it names. The player then spends minutes in the boat dialogue, name, race and
class menus: plenty of idle time to fetch them.

### Shader compile burst (not ranked: no integrated-GPU data)

The `chargen=1` ship windows open at `fps=5.3 worstFrameMs=267` on one session and settle at 110 fps within 5 s;
that is the first-frame program link burst described in `webgl2-program-link-stalls.md` (~30 links, most during
the boot). No integrated-GPU chargen session exists in the logs (all three are `tier=high`), so the cost there is
not measured. The fix is already planned: OT3-1649 part 2 / the loading-screen prewarm list (P2) and the parallel
link (P1). This note adds one thing to it: **the intro movie (3+ s) and the chargen menus are a natural prewarm
window** for the ship's and Seyda Neen's program set, since the GPU is idle behind a video. No new ticket.

The draw count and GPU cost of the ship cell on an iGPU: not measured. The ship is a small interior (3-13 actors in
telemetry, 110-200 fps on high tier). It is not the first-impression problem; the reads are.

## Cheap fixes (not in any pending patch)

| # | fix | effort | saves | risk |
|---|---|---|---|---|
| F1 | **Regenerate the new-game boot set** from a fresh s183-style record (or from the live `[sfs] slow read ... cell=imperial prison ship` offsets), and add a server-side unit test that flags it as stale when the asset pack's file table changes (chunk indices of the files the ship's ESM refs name). | S | ~4.5 s of ship stalls on a cold new character | none: a stale entry costs one extra 2 MB fetch |
| F2 | **Split the new-game hold**: block only on the chunks the first ship frame needs (the ship's own meshes/textures, chargen voice line 1), and move the rest of the 158 MB plus the Seyda Neen chunks to a background fetch started at release; the player sits in menus for minutes. Optionally fetch the boot set by file extent instead of whole 2 MB chunks. | S-M (page only, no rebake) | on a 25 Mbit/s line, roughly a minute of the 1.5 min hold (needs a measured split) | a cold read in the ship if the split is too tight: measure with the slow-read lines |
| F3 | **Name actor animation files in the area prefetch**: when the landing area's actors are known (or for the fixed chargen path: `-2,-9`), add their skeleton `x*.nif` and `.kf` sources (`xbase_anim*.kf`, `xbase_animkna.*`, creature `x<name>.kf`) to the background prefetch the moment the ship is released. Page-only for the fixed chargen list; engine-side (`prefetchNearbyFiles`) for the general case. | S (list) / M (engine) | the 1-3 s freezes on the Seyda Neen dock | none for the list |
| - | Shader prewarm during the intro movie: fold into OT3-1649 part 2 (above). | - | - | - |

Rebake: F1-F2 and F3's list are `play/index.html` only (no rebake, but they ship with the engine image). F3's general
form is engine C++ (rebake). Multiplayer risk: none; all three change only what is fetched and when. Look: unchanged.

Proof for each: a cold new-character boot (fresh profile, throttled to 25 Mbit/s) with the `[mw] preloaded`,
`[boot]` and `[sfs] slow read` lines; the bar is zero `pf=0` slow reads in `imperial prison ship` and no
`worstFrameMs` over 250 ms with `sfsStallMs` behind it at `-2,-9`.

## Tickets

Filed as Backlog, children of OT3-1065: **F1 = OT3-1683** (stale boot set), **F2 = OT3-1684** (split the 277 MB hold; done as finding 1930, OT3-3036), **F3 = OT3-1685** (actor animation prefetch for Seyda Neen).

## OT3-1683: re-recording the new-game boot set (pass 227)

- **Where the list lives:** `play/index.html`, `var NEW_GAME_SET = [ ... ]` after the comment
  `// OT3-1683 bootset-stamp: recorded=... dirs=...` (archive path + 2 MB chunk indices). It was produced by s183's
  `[bootset]` log line (`StreamFS.bootSet()`, `play/streamfs.js`), which covers init up to the boot's release
  (`StreamFS.record(false)` in index.html). Since finding 1930 a start waits only for the bytes it reads
  (`OMW_START_BYTES` above the list); the rest of the list's chunks comes behind it, and the whole chunks count where the
  bytes do not: `?startbytes=0`, or an archive of another size than the recorded one.
- **Staleness test:** `server/test/bootsetstale.test.ts` (helpers in `wasm-build/mp-scenarios/_bootset.mjs`). The stamp
  is a hash of each archive's directory (Morrowind/Tribunal/Bloodmoon `.bsa` + `play/moddata/openmw-web-assets.bsa`);
  a mismatch with play/'s archives fails, and so does any chunk of a model referenced in "Imperial Prison Ship"
  (Morrowind.esm refs -> MODL -> archive, later wins) missing from the list. The list has its stamp since 24 December. The
  lists of all three starts must also name every chunk that `OMW_START_BYTES` reads, and at most five others: list and bytes
  are taken from one recording and go into the page together.
- **Recorder:** `wasm-build/mp-scenarios/s1683-record-bootset.mjs` (never run yet). A cold real new game (#mpnew=1),
  three windows: `boot` (to the release), `ship` (60 s on the ship after it), `dock` (30 s after a script Position to
  -2,-9). The new list is the boot window, printed as `[bootset:paste]` lines with the current stamp. Ship and dock are
  for looking only: what they read and nobody named ahead belongs behind the start (OT3-1685), not in the list. The file
  of `OMW_BOOTSET_OUT` also holds the bytes the start read, for `wasm-build/start-bytes.mjs`.
- **Procedure (coordinator, after a new asset pack):** from the sweep worktree pinned to the baked commit,
  ```
  SRC=<wt> HOST_SRC=<wt> ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 HARNESS_LANES=1 HARNESS_RETRY=0 \
    OMW_BOOTSET_OUT=/repo/wasm-build/harness-out/bootset.json \
    SCENARIOS="s1683" LOG=~/opentes3-work/s1683-bootset.log bash ci/jenkins/run-harness.sh
  grep -o '\[bootset:paste\] .*' ~/opentes3-work/s1683-bootset.log | sed 's/^\[bootset:paste\] //'
  ```
  1. Replace the stamp comment and the `var NEW_GAME_SET = [ ... ]` array in index.html with that block (keep the
     indentation and the `.map(...)` that follows).
  2. `node wasm-build/start-bytes.mjs <data dir> new=<wt>/wasm-build/harness-out/bootset.json --write` puts the same start's
     bytes into `OMW_START_BYTES`. The data dir holds `mwdata/` and `moddata/`. **Until this has run the test stays red.**
  3. The two other starts (`room`, `menu`) read the new pack too: record each with `?startrec=1` as the head of
     start-bytes.mjs says, write their bytes the same way, and bring their lists in line with what the test names.
  4. Run `ci/capped.sh 4 -- npx tsx --test test/bootsetstale.test.ts test/startbytes1930.test.ts` (all pass), rebake the
     engine image.

  Proof on live: zero `[sfs] slow read ... pf=0` lines in `imperial prison ship` for new characters.
