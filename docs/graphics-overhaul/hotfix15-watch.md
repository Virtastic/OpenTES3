# Hotfix 15: the post-ship watch (what the live telemetry says, and when to cut)

OT3-1065, pass 286 (2026-12-10). Notes only. Read on `f1d764f00`. Companion to
[`hotfix15-whats-new.md`](hotfix15-whats-new.md) (its "Rollback" and "Watch after shipping").
Every command below runs on the VPS by alias (`ssh ovh-vps`), read-only, and only after the deploy
the maintainer approved. Nothing here restarts or changes anything except the rollback lines,
which each need the maintainer's go-ahead.

## 1. What reaches the server today

The page posts its log lines to `/clientlog` (play/index.html; server `server/src/net/http.ts`
`clientLogRoute`, around line 581). Every line, inside the per-address byte budget, is written as a
JSON log entry `{"event":"client.log","ip",...,"session","text"}` to the opentes3-mp container's
stdout (and its log file in the data dir). Before the budget check, six parsers turn the
`[telemetry]` line into Prometheus histograms (`server/src/metrics.ts` ~848-865):

| metric | labels | from the line |
|---|---|---|
| `opentes3_client_frame_ms_by_gpu` | `gpu` (igpu, dgpu, apple, sw, unknown), `tier` | `frameMs=` (engine CPU ms per pump, 1 s mean) |
| `opentes3_client_draws_per_frame` | `renderer` (webgpu/webgl2), `tier` | `draws=` |
| `opentes3_client_gpu_frame_ms` | `renderer`, `tier` (since OT3-1893; `tier` alone before) | `gpuMs=`: measured time only, never the `gpuEstMs=` estimate |
| `opentes3_client_wasm_heap_mb`, `_wasm_used_mb` | `tier` | `heapMb=`, used MB; ignore `used` before OT3-1819 (it wraps below zero) |
| `opentes3_client_actor_draws_per_frame` | `pass`, `tier` | `actorDraws=`, `actorShadowDraws=` |
| `opentes3_client_underwater_share` | `tier` | `uw=` |
| `opentes3_client_memory_events_total` | kind | `[mem] warn/critical/oom` lines |
| `opentes3_client_errors_total`, `_client_log_dropped_total` | none | error-level lines, budget drops |

The `[telemetry]` line itself (every 5 s, play/index.html ~1362) carries: `fps worstFrameMs pumps
frameMs tier gpu heapMb jsMb`, the GL/WGPU perf fields (`draws progs texb gpuMs`), `vd vdWhy
vdCeil`, atlas, actor draws, `uw`, and, **only when the renderer was not chosen by default**
(`omwRendererTelemetry`, ~2244), `renderer rAsk adapter adapterDesc gpuSw rFallback gpuLost gpuErr`.
With hotfix 15's `[renderer] webgpu = "default"` and `webgpuFor` listing the families, a WebGPU
boot has `rAsk=policy`, so those fields are present for every browser in the list. A browser
family **not** in `webgpuFor` stays `source: 'default'` and sends none of them.

WebGPU failures are also their own lines: `[gpu] device lost (WebGPU context lost) reason=.. n=..`
(error level, so it also counts in `opentes3_client_errors_total`), and the fallback reasons are
`missing-feature:*`, `missing-wgsl:*`, `software-adapter`, `engine-without-webgpu`, plus
`omwWebGpuFail` kinds `device-lost`, `gpu-errors`, `gpu-errors-pipeline`, `start-failed`,
`start-refused`.

### Gaps (not reported today)

| missing | why it matters | cost to add |
|---|---|---|
| ~~which post effects are on~~ **done (OT3-1731)**: ` fx=` lists the effects the boot's settings.cfg defaults layer turns on (`ssao,godrays,volfog,hdr,adapt,filmic,caustics,foam,uwcolor,pbr,gennormals,bloom,vd24k`, plus `igpucap` when the iGPU cap changed the tier; `-` = none), and ` fxOff=` the server's `[fx] off` kill list when it is not empty (OT3-1743). A player's saved Options can still change the chain after boot; fx= does not see that | grep `fx=` per gpu class; no server metric yet (cardinality: log-grep it) | needs the engine rebake that carries it |
| ~~browser family~~ **done (OT3-1731)**: ` fam=` = `omwBrowserFamily(navigator.userAgent)` (chrome-desktop, chrome-android, edge, firefox, safari, other) on every `[telemetry]` line | server counter split by family is still open (~25 lines + test, tier2 rebuild) | rebake |
| `renderer=` on frame-time metrics | `frame_ms_by_gpu` has no renderer label; only draws do. So "WebGPU slower than WebGL2 on igpu" needs log greps | server only, add the label (6 lines + test), tier2 rebuild |
| renderer label on a default-WebGL2 boot | `observeClientDraws` files every line without `renderer=webgpu` as webgl2 (correct, but a family outside `webgpuFor` and a fallback look alike) | covered by the family/fallback counter above |
| fallback counts as a metric | `rFallback=` is only in the log text | in the same counter as family |

## 2. The commands

Set once per shell on the VPS (the container is `opentes3-mp`; logs are JSON lines):

```
ssh ovh-vps
L() { sudo -n docker logs --since "$1" opentes3-mp 2>&1 | grep '"client.log"'; }
T() { L "$1" | grep -o '\[telemetry\][^"]*'; }
```

Metrics: `/metrics` is never proxied publicly and is token-gated (`[metrics] enabled`, `token`).
Scrape it inside the container, the token read from the private config without printing it:

```
M() { sudo -n docker exec opentes3-mp sh -c 'node -e "fetch(\"http://127.0.0.1:\"+process.argv[1]+\"/metrics\",{headers:{authorization:\"Bearer \"+process.argv[2]}}).then(r=>r.text()).then(t=>process.stdout.write(t))" "$PORT" "$TOKEN"'; }
```
(`PORT` = the gateway's `[server]` port and `TOKEN` = `[metrics] token`, both set in the
container's environment by hand for this command only; if `[metrics]` is off, use the log greps
alone: they carry everything the metrics do.) Take a snapshot at T+0 so the histograms can be
differenced: `M | grep '^opentes3_client_' > /tmp/m0`.

### T+1 h (does it boot, does WebGPU hold)

```
# sessions per renderer and how they got it
T 1h | grep -o 'renderer=[a-z0-9]* rAsk=[a-z]*' | sort | uniq -c
# fallbacks, by reason (the number to watch)
T 1h | grep -o 'rFallback=[^ ]*' | sort | uniq -c
# device losses and GPU errors
L 1h | grep -c '\[gpu\] device lost'
T 1h | grep -o 'gpuLost=[1-9][0-9]*\|gpuErr=[1-9][0-9]*' | sort | uniq -c
# per adapter (vendor proxy for the missing family field)
T 1h | grep 'rFallback=' | grep -o 'adapterDesc=[^ ]*' | sort | uniq -c | sort -rn | head
# memory events and engine aborts
L 1h | grep -o '\[mem\] [a-z]*' | sort | uniq -c
```

### T+24 h (performance per tier, renderer, GPU class)

```
# median fps per tier x gpu x renderer (one row per 5 s window; renderer '-' = default WebGL2)
T 24h | grep -v 'hidden=1' | awk '{f=t=g=r="-"; for(i=1;i<=NF;i++){split($i,a,"=");
  if(a[1]=="fps")f=a[2]; if(a[1]=="tier")t=a[2]; if(a[1]=="gpu")g=a[2]; if(a[1]=="renderer")r=a[2]}
  print t, g, r, f}' | sort -k1,3 -k4n | awk '{k=$1" "$2" "$3; v[k]=v[k]" "$4; n[k]++}
  END{for(k in v){split(substr(v[k],2),a," "); print k, "n="n[k], "p10="a[int(n[k]*0.1)+1], "p50="a[int(n[k]*0.5)+1]}}' | sort
# the same for worstFrameMs (hitches): swap fps for worstFrameMs and read p90
# frame time by gpu class from the metric (difference against /tmp/m0)
M | grep '^opentes3_client_frame_ms_by_gpu_\(sum\|count\)'
# the cap working: igpu sessions on tier high should show vdCeil/vd <= 12288
T 24h | grep 'gpu=igpu' | grep -o 'tier=[a-z]* .*vd=[0-9]*' | grep -o 'tier=[a-z]*\|vd=[0-9]*' | paste - - | sort | uniq -c
```

### T+3 d (trend, and the cut decision)

Repeat the 24 h table over `72h` and compare against the pre-deploy baseline: the same awk on the
pre-deploy log tarball the deploy's step 5 backup kept, or on `--since 96h --until 72h` if the
container lived that long (it does not after a deploy: use the backup's log file). Also:

```
# a session that falls back keeps falling back? count sessions, not lines
L 72h | grep 'rFallback=' | grep -o '"session":"[^"]*"' | sort -u | wc -l
L 72h | grep 'renderer=webgpu' | grep -o '"session":"[^"]*"' | sort -u | wc -l
# player reports to read beside it: "too dark", "washed out", "black screen", "crash"
```

## 3. Thresholds: when to cut

A window is one 5 s `[telemetry]` line with `hidden=1` excluded. "Sessions" are distinct `session`.
Numbers are starting bars; the pre-deploy baseline (hotfix 14 on the same tier and gpu) wins when
it is known.

| signal | scope | cut when (over >= 30 sessions) | what to cut first |
|---|---|---|---|
| fps p50 | tier high, dgpu | < 45, or more than 10 % under the hotfix-14 baseline | SSAO on high (chain default), then godrays |
| fps p50 | tier high, igpu (capped) | < 30 | the cap is missing something: check `vd`; then HDR/eye adaptation should be off on igpu already, so cut tier high to mid for igpu |
| fps p50 | tier mid, any | < 30 | SSAO on mid |
| fps p10 / worstFrameMs p90 | any tier | p10 < 20 or worstFrameMs p90 > 250 ms | volumetric fog/aerial haze first (per-pixel cost), then godrays |
| fps | gpu=sw | any | nothing (software is already low); do not let it skew the tables, filter it out |
| fps p50 | renderer=webgpu vs webgl2, same tier+gpu | WebGPU more than 15 % slower | drop that family from `webgpuFor` (visual parity was the gate, not speed, but a big loss is a regression) |
| fallback rate | per family (adapter as proxy today) | > 5 % of WebGPU attempts, or > 2 % `device-lost`/`gpu-errors*` | drop the family from `webgpuFor` |
| any fallback reason `missing-wgsl:*`, `gpu-errors-pipeline` | any | > 0 in more than 3 sessions | the shader for that WGSL module (likely an FXC/Metal portability hit, see `hotfix15-shader-portability.md`); disable the effect or WebGPU for that family |
| `[mem] oom` / `critical` | per tier | more than the hotfix-14 rate, or any oom on igpu | float scene/HDR targets on that tier; then the tier |
| `opentes3_client_errors_total` | global | rate doubles vs. the day before the deploy | read the lines first |
| boot hang (a session with no `[telemetry]` line after its first `client.log`) | igpu | more than 2 sessions | the iGPU cap (`?igpucap`) is the reason it exists: check `gpu=` classed correctly |

## 4. What a WebGPU fallback spike per browser family means

- **One family, `missing-feature:` / `missing-wgsl:`:** a browser version shipped without a feature
  we require, or changed WGSL. Not a bug in our build; drop that family from `webgpuFor` until the
  browser catches up. Firefox is the named risk (pass 271).
- **One family, `device-lost` / `gpu-errors*`:** a driver or shader-compiler difference on that
  family's backend (D3D12/FXC on Windows Chrome/Edge, Metal on Safari). Read the `[gpu]` message
  text and `adapterDesc`. If one vendor dominates, it is the driver; if it is spread, it is our
  shader (portability audit).
- **`software-adapter`:** the browser handed a software adapter (no GPU, remote desktop, blocklisted
  driver). Expected and correct; a spike means many players on blocklisted drivers, not a bug.
- **`engine-without-webgpu` / `start-refused`:** a stale page against a new engine (CDN cache). Check
  the CDN purge step ran; it is not a reason to cut.
- **All families at once:** our build. Use the kill switch (below) first, then read.

Once the OT3-1731 bake is live, split by ` fam=` on the `[telemetry]` line (`T 1h | grep -o 'fam=[a-z-]*' | sort | uniq -c`).
Before it, approximate the family by `adapterDesc` (ANGLE strings name D3D11 on Windows
Chrome/Edge, Metal on Safari; Firefox sends its own wording) and by the players' reports.

## 5. One-line rollbacks (each with the maintainer's go-ahead)

| feature | everyone, no rebake | one player |
|---|---|---|
| WebGPU, all families | `sudo -n touch <sharedDir>/webgpu-off` in opentes3-mp's data (the live kill switch, `server/src/gateway/directory.ts` `WEBGPU_OFF_FILE`; remove the file to undo) | `?renderer=webgl2` |
| WebGPU, one family | remove it from `[renderer] webgpuFor` in the live config.toml, restart opentes3-mp (or restore `config.toml.bak-webgpu-all`) | `?renderer=webgl2` |
| SSAO | add `"ssao"` to `[fx] off` in the live config.toml, restart opentes3-mp (OT3-1743) | `?ssao=0` |
| God rays | `[fx] off` += `"godrays"`, restart opentes3-mp | `?godrays=0` |
| Volumetric fog / aerial haze | `[fx] off` += `"volfog"`, restart opentes3-mp | `?volfog=0` |
| Real water (caustics, underwater colour, foam) | `[fx] off` += `"caustics"`, `"uwcolor"`, `"foam"` (any of them), restart opentes3-mp | `?caustics=0`, `?uwcolor=0`, `?foam=0` |
| PBR-lite materials | `[fx] off` += `"pbr"`, restart opentes3-mp | `?pbr=0` |
| Generated normal + gloss maps | `[fx] off` += `"gennormals"`, restart opentes3-mp | `?gennormals=0` |
| Bloom | `[fx] off` += `"bloom"`, restart opentes3-mp | `?bloom=0` |
| High view distance 24576 | `[fx] off` += `"vd24k"` (back to 16384), restart opentes3-mp | `?vd=16384` |
| HDR + eye adaptation | `[fx] off` += `"hdr"` (float scene, filmic and adaptation), or just `"adapt"` / `"filmic"`, restart opentes3-mp | `?hdr=0`, `?adapt=0` |
| iGPU cap (if it misclasses a dGPU) | revert the cap commit, rebake | `?igpucap=0` |
| the whole release | `deploy-compose.sh` rollback to `:prev` (images only) | none |

Every effect now rolls back live (OT3-1743): edit `[fx] off = [...]` in the live config.toml
(names: ssao, godrays, volfog, hdr, adapt, filmic, caustics, foam, uwcolor, pbr, gennormals, bloom, vd24k; anything else refuses
to load, so run the config check first) and restart opentes3-mp; no rebake. The server publishes it
on `GET /worlds` as `fx: { off }`; the page reads it before openmw.js loads (at most ~1.5 s, then
nothing off) and treats each name as that effect's `?x=0`, so a player's explicit `?x=1` still wins.
Each browser picks it up at its next page load. Confirm on `[telemetry]`: `fxOff=` lists the kill
list and the effect drops out of `fx=`.
