# Hotfix 13 graphics verdict: reading guide (OT3-1065, pass 224)

For the coordinator, once the hotfix 13 proof's graphics scenarios finish. Run list:
`~/opentes3-work/hotfix13-graphics-proof.txt`. All output lands under `wasm-build/harness-out/` **of the sweep
worktree** (not the main checkout). A FLAKY pass is not evidence (AGENTS.md "Testing").

## Defaults to judge against

- **On by default (Group C):** OT3-1175 (overcast light) and OT3-1187 (sunless-weather shadow skip). They change the
  default picture only in sunless weather (overcast/fog/rain/ash/blight/snow); clear noon must match hotfix 12.
- **Off unless the query turns them on:** SSAO, PBR, gennormals, godrays, haze, water, eye adaptation, OT3-1110 HDR.
  Any change in a frame **without** a query is a regression, not a feature.

## Per scenario

| id | output dir | PASS means | FAIL / SEAM means | paste into Plane |
|---|---|---|---|---|
| s990 | `look-ab/` (`index.html`, `index.json`) | each MEASURE_LOOK_TICKETS id has an off/on pair, no shader error | shader compile/link error, NIF/meshfix mismatch, a default-page shot that differs, counter not armed | per ticket (1175, 1192, 1157, 1199, 1216, 1186 + dusk/dawn, 1115, 1306, 1335, 1110): ssim + diffShare off vs on, ms/frame delta, link to the pair |
| s1280 | `drawup/` (`<R>-drawup.html`, `<R>-findings.json`) | interior poses reached on both renderers, anchor check ok | hour/weather/sky not as filed, anchor check failed (pose, not look) | baseline vs each DRAWUP_QUERY run (gennormals, pbr, ssao): findings count, fps/GPU ms per place (balmora-mages, arkngthand) -> OT3-1065 + the look ticket |
| s989 | `s989/`, `measure-renderer-ab-*` | GL2 vs WebGPU parity over MEASURE_PARITY_MIN_SSIM 0.80 / MAX_DIFF 0.10 | parity below the bar, weather not the named one | item 45 (clear/ovc/ovc-wx0): ssim, diffShare, ms/frame per renderer -> OT3-1187, OT3-1670 (kept draws on WebGPU under the skip) |
| s1545 | `friend-fade/` | friend fades in/out without pop | fade missing or hard cut | PASS line + frame pair -> OT3-1538 |
| s1581 | `s1581/` | NPC own fade and light correct | light pop or no fade | PASS line -> OT3-1538 |
| s1580 | `s1580/` | `PASS <R>: friend's blows bleed on the struck side; no blood on spell damage` | `SEAM: no OT3-1220 hitpos/spray log lines`: the log hook did not fire (proof missing, not a look bug); FAIL: wrong side or blood on spells | PASS/SEAM line per renderer -> OT3-1202, OT3-1220 |
| s992 | `webgpu-walk/` | walk completes on WebGPU, no device loss | client on the other renderer, stall, device lost | fps p50/p90, pipeline counters (OT3-1649) -> OT3-1649 |
| s1002 | `webgpu-shadows/` | shadow cascades drawn on WebGPU | no shadows / wrong renderer | PASS + shot; in sunless weather an empty cascade is expected (OT3-1187) |
| s1010 | `s1010/` | post chain correct on WebGPU | view not reached, other renderer | PASS + shot |
| s1013 | `s1013/` | soft shadows on WebGPU | pose not reached, other renderer | PASS + shot |

`FAIL: <f>` lines name the failed check; the harness prints the server log tail after each FAIL, so read that first.

## Default-look regression check

1. Take the frames shot **with no query**: s990's default-page shots, the s1280 baseline (no DRAWUP_QUERY), s989
   `45-clear`.
2. Compare with the hotfix 12 baseline at the same pose/hour/weather (same renderer). Clear weather: ssim >= 0.98
   and no visible change expected. Overcast: the OT3-1175 light and missing shadows (OT3-1187) are intended.
3. ms/frame: clear must be within noise of hotfix 12; overcast should be equal or faster (OT3-1187 saves
   ~0.3-3.6 ms by tier, `perf-ot3-1187-shadowskip.md`).
4. Any clear-weather difference or slowdown -> new ticket (P1, child of OT3-1065), not a hold unless it hurts
   players (CLAUDE.md "Ship what is ready").

## Plane after the read

PASS with evidence -> Merged (paste the log line + output dir). SEAM -> stays Awaiting Bake/Sweep with a comment.
FAIL -> comment + new ticket. Off-by-default A/Bs only inform the LOOK CALL tickets; they do not gate the release.
OT3-1110's interior look stays held for OT3-1194.
