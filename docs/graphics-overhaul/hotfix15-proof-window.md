# Hotfix 15 proof window: look defaults + iGPU cap + rank1-all + served [fx] off (pass 289)

OT3-1065, notes only. Merges `hotfix14-rank1-proof-plan.md` into the hotfix 15 proof. Run list (authoritative):
`~/opentes3-work/hotfix15-graphics-proof.txt`; env functions: `~/opentes3-work/gfx-proof-env.sh` (pass 289 block);
verdict sheet: `~/opentes3-work/gfx-proof-verdicts.md` "Hotfix 15 proof window (pass 289)". Budget: [`perf-budget.md`](perf-budget.md).

## Rules
- One TEST_HOOKS=1 + OMW_WEBGPU=1 engine bake and a tier2 peer (the `[fx]` list is server config). Idle machine,
  `HARNESS_LANES=1 HARNESS_RETRY=0`, `MEASURE_ON=1`, Arc GPU.
- **Rank1 stays ON in both legs** of every look off/on pair (the look queries name no rank1 switch), so the look cost is
  measured on the frame that ships.
- **Rank1's own A/B** = the look `_on` run (rank1 on) vs the same query plus
  `lightsets=0&glleaf=0&wgfastbind=0&glglue=0&alglue=0`, high and mid, WebGL2 and WebGPU. It runs straight after the
  look `_on` run it pairs with, so the ON leg is shared (4 extra runs, not 8). Bar: **no worse, no visual diff**
  (OFF minus ON >= -0.3 ms p50 per view; same s989 shots side by side). Worse -> one-switch isolation, ship with that part
  off by its permanent rollback (table in `hotfix14-rank1-proof-plan.md`).
- **`[fx] off` check:** `HARNESS_EXTRA_CONFIG='[fx]\noff = ["ssao"]'` (mp-harness.mjs merges it over every scenario's config
  for the whole run; `\n` literal = newline). One s989 WebGL2 high boot with page defaults (no `ssao=` in the query, so the
  served list is what removes it); the `?glglue=check` parity rides the same boot. Pass: chain line without ssao, `fx=` without
  ssao, zero `[gl] glue ibo mismatch`. The TOML key is the one proposed in `hotfix15-watch.md`; match it to the landed code.
  Unset `HARNESS_EXTRA_CONFIG` afterwards (the reset helpers do not).

## Order (fail fast, then pairs, then the long stills)
| # | run | est. min |
|---|---|---|
| 1-4 | s1613 webgpu (legs 1+2), s1613 webgl2, s1614 webgl2, s1614 webgpu | 34 |
| 5 | `gfx_fxoff` (s989 webgl2 high, served `[fx] off`, `?glglue=check`) | 18 |
| 6-8 | webgl2 high: look off, look on, rank1 off | 54 |
| 9-11 | webgl2 mid: same | 54 |
| 12-14 | webgpu high: same | 54 |
| 15-17 | webgpu mid: same | 54 |
| 18-19 | s990 stills (1306, 1335, 1110, 1192, 1115, 1186), webgl2 then webgpu | 120 |
| 20 | conditional: look attribution (`gfx_look3_minus_*`) | 18 each |
| 21 | conditional: rank1 one-switch isolation (`gfx_rank1_minus`) | 18 each |

**Wall time, 1 lane: ~6 h 45 min planned** (runs 1-19 plus ~20 min slack; per-run estimates from logged durations: s989 both
renderers 1778 s -> ~15 min per renderer x tier + ~3 min setup; s990 3845 s). Conditional runs add up to ~2 h 40 in the worst
plausible case (one look pair over, one rank1 pair worse).

## Shortening options (pass 290; the plan above is unchanged until the maintainer or coordinator picks one)
Read from the code at `8a2211f50`; nothing was run.

**What the code allows.**
- s989 takes **one** page query per run (`MEASURE_AB_QUERY` -> `EXTRA_QUERY`, added to every client); there is no list of
  variants per boot. Sharing a boot between look off/on or rank1 off/on needs a scenario change (a ticket, not a note).
  `MEASURE_SAMPLE_S` is already 10 s; per view the cost is settle + quiet + sample + 25 s, so halving the sample saves about
  5 s of ~60 s per view (~1 min a run, ~16 min over 16 timed runs) and doubles the p95 noise. Not worth it.
- `HARNESS_BOOT_STAGGER` (`3915c325a`) holds one lock dir, shared by all lanes, **from client launch to Joined**
  (`withBootLock`, stale holder broken after 10 min). It guarantees only that two clients never boot at once (the hotfix 13
  hang). It does **not** keep one lane's timed sampling apart from the other lane's settling, sampling or shader compiles on
  the same Arc and CPU. A frame-time number from a 2-lane run is therefore not same-machine evidence.

| option | change | saves | evidence risk |
|---|---|---|---|
| A1 | `MEASURE_SAMPLE_S=5` on the timed triples | ~16 min | p95 per view on half the frames; the -0.3 ms rank1 bar is near the noise. **No.** |
| A2 | drop Vivec (`MEASURE_SCENES='Seyda Neen;Balmora'`) on the rank1-off legs only | ~20 min | rank1's batching gains are largest in dense Vivec; the bar loses its hardest view. **No.** |
| B1 | runs 1-5 (s1613 x2, s1614 x2, `gfx_fxoff`) on `HARNESS_LANES=2`, stagger on | ~20 min (52 -> ~32) | low: pass/fail checks (fallback, cap, chain/`fx=` strings, glue mismatch count), not timed. Also serves as **the first 2-lane GPU run** (below). |
| B2 | runs 18-19 (s990 WebGL2 + WebGPU stills) side by side on 2 lanes, stagger on, after B1 passed | ~55 min (120 -> ~65) | low for the look call (stills judged by eye/SSIM); any ms s990 logs from these runs is discarded. Small risk a still is taken while the other lane loads: check the shot logs show the settle reached. |
| B3 | timed s989 triples on 2 lanes | ~3 h | **not allowed**: cross-lane GPU load biases p50/p95; the stagger does not cover sampling. |
| C1 | s990 WebGPU leg trimmed to 1110 + 1192 (the post chain, which differs per renderer); water, god rays, haze judged on WebGL2 stills plus s989's per-view parity shots (SSIM >= 0.8) | ~40 min (alone; ~20 min on top of B2) | medium: WebGPU water and volumetrics get no dusk/dawn still, only noon parity. |
| C2 | drop 1335 (shares the real-water boot look with 1306) | ~10 min per renderer | low-medium: check 1335's view differs (foam/caustics) before trimming. |

**What the first 2-lane GPU run (B1) must show before B2 is trusted:** both lanes print `==> GPU: ... DRI GPU through Mesa` and
the Arc ANGLE renderer; no boot over the 1-lane envelope (log `waited ... for another lane's boot` is fine, a Joined time past
~180 s is not); no stale-lock break; the same verdicts the 1-lane s1613/s1614 runs gave. Any hang -> stop, run the rest of
the window on 1 lane as planned (cost of the try: at most ~10 min).

**Recommended: B1 + B2** (timed s989 triples stay 1 lane, all s990 tickets kept). Runs 1-5 on 2 lanes (~32 min), runs 6-17 on
1 lane (216 min), s990 pair on 2 lanes (~65 min), ~20 min slack: **~5 h 35 min** instead of ~6 h 45 (saves ~70 min, no timed
number touched). Adding C1 would bring it to ~5 h 15 at the cost of WebGPU dusk stills; left to the maintainer's look call.

## Driver script (pass 291; coordinator adopted B1+B2)
`~/opentes3-work/bin/hotfix15-proof.sh <pinned-sweep-worktree> <engine-tag> <peer-tag>` (outside the repo, `bash -n` clean,
never run by the notes agent). Foreground, idle machine; it takes no build lock, and refuses to start with < 16 GB available
or another `run-harness.sh` running. Logs: `~/opentes3-work/logs/hf15-<sha>-<stamp>/` (one `.log`/`.out` per run,
`b1-verdict.txt`, `summary.txt`). `HF15_SKIP=gameplay,b1,timed,b2` skips stages; `HF15_JOIN_MAX` (180 s) is the boot envelope.
1. Gameplay: `hotfix15-proof.txt` + `hotfix14-proof.txt`, 1 lane, `HARNESS_RETRY=1`.
2. B1: `s1613 s1614` on 2 lanes, stagger on, once per renderer; then `gfx_fxoff` as its own run (its
   `HARNESS_EXTRA_CONFIG` applies to the whole run, so it must not share one with s1613's SSAO boot check). B1 PASS = both
   runs show the Mesa DRI line and the Arc, no stale-lock break, no joined time over the envelope, all four verdicts PASS.
3. Runs 6-17 (look off / look on / rank1 off, per tier x renderer), 1 lane, no retry, one log per leg.
4. **B2 (pass 292, runnable):** `run-harness.sh` now takes `HARNESS_OUT_DIR` (default `wasm-build/harness-out`
   unchanged; another dir is bind-mounted over it in every lane), `HARNESS_BOOT_LOCK_DIR` (a host dir several invocations
   share; mounted on any lane count, so two 1-lane runs boot one client at a time between them; unset = the per-run mktemp
   as before) and refuses a second run on an output dir that a live run holds (`.run-claim`, stale pid taken over). When B1
   passed, the driver runs the s990 WebGL2 and WebGPU legs side by side, 1 lane each, own `HARNESS_OUT_DIR`
   (`<logdir>/out-s990-<r>`), own `HARNESS_IMAGE` tag, one shared lock dir; the WebGPU leg starts once the WebGL2 leg has
   printed `==> scenarios:` (past the engine copy into `play/` and the image build). B1 failed or `HF15_B2_PARALLEL=0`: one
   after the other. B1 now also needs the Arc renderer string in **each** lane log (`b1-<r>-lane1.log`, `-lane2.log`), not
   just anywhere in the run. The pinned sweep worktree must contain this run-harness.sh. Window back to **~5 h 35 min**
   (B1 + B2), ~6 h 25 if B1 fails.
5. Summary: the verdict per scenario per run; `[fx] off` checks; per s989 pair and view, the p50/p95 delta parsed from the
   `S989_WX ... p50= p95=` lines: look on-off against perf-budget.md (high +2.0/+3.0, mid +1.0/+1.5) -> OK/OVER, and rank1
   off-on against -0.3 ms p50 -> OK/WORSE. The conditional runs 20-21 are left to the coordinator.
