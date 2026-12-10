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
