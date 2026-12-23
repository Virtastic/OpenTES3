# "Textures and meshes do not load": the causes, and how to read the live log on 26 December

Counted on 2026-12-22 on the live log of build 8093645c, 2026-12-10 to 22: 1,033 page sessions, 310 of them drew on
WebGPU. Totals only. Players = addresses. "Unrun" = the scenario has not been run on a build with the fix
(state of 23 December, 15:15 UTC).

## 1. After the release: is it over?

`[miss]` lines come from every session that lasts a minute, on both renderers and in single player (finding 1353).
Read-only, on the VPS, `SINCE` = the time of the deploy:

```
sudo -n docker logs --since "$SINCE" opentes3-mp 2>&1 | python3 -c '
import sys, json, re, collections
last = {}
for l in sys.stdin:
    try: o = json.loads(l[l.index("{"):])
    except Exception: continue
    m = re.search(r"\[miss\] tex=(\d+) mesh=(\d+) gpu=(\d+)/(\d+) (\S+) \d+s land=(\d+) run=(\d+) wait=(\d+) now=(\d)", o.get("text") or "")
    if m: last[o.get("session")] = m.groups()
c = collections.Counter()
for t, me, g, n, r, land, run, wait, now in last.values():
    c[r, "sessions"] += 1
    c[r, "texture files"] += t != "0"
    c[r, "models and things"] += me != "0"
    c[r, "ground"] += land != "0"
    c[r, "drawn without"] += g != "0"
    c[r, "drawn without, over 10 s on end"] += int(run) > 10
    c[r, "drawn without, still so at the last line"] += now != "0"
    c[r, "waited over 10 s for a shader"] += int(wait) > 10
for k, v in sorted(c.items()): print(*k, v)'
```

- **Over:** everything but `sessions` is 0 on both renderers, or a few sessions that rows of section 2 explain.
- The fields from `land=` on, and a last line on leaving the page (`end=1`), are finding 1680. `run`, `wait`: seconds, in steps of 5.
- `waited over 10 s for a shader` is no proof of a loss: a player who runs through new places meets new shaders all the time. Many
  such sessions on one renderer mean that things appear late.
- **WebGL2:** look for `[gl] refused:` too. A draw the browser refuses is in that line and not in `drawn without`.
- **No `[miss]` line at all** from new sessions means that the page is the old one or the count is broken, not that all is well.
- `drawn without` above 0 on WebGPU: look in the same sessions for `[gpu] wgsl miss` (a shader) and
  `[gpu] texture missing: sampler` (a texture); both name what it was.
- On WebGPU a value of 1 in a long session can be the first window. A value that grows is a fault.

## 2. The causes found so far

| what the player saw | live by default | log line | sessions (players) | fix | proof |
|---|---|---|---|---|---|
| explored cells missing on the world map | yes | `[gpu] wgsl miss:` without a name, `e99c0390334dd4ab`, `089591c421cc5b5a` | 272 (246) | OT3-2081 | webgpu-wgsl.test.ts; s2003 passed on 60271e3a |
| things invisible all session: enchanted gear, items on the inventory figure | yes | `[gpu] wgsl miss: compatibility/objects.*` | 15 | OT3-1800, 1834; 1801 draws with the nearest shader; 1787 goes to WebGL2 | today's list has all 5 shaders they missed; s2224 (1681) puts one thing of each kind of material on, passed on 65b8c54f |
| almost the whole world missing | on browsers without `EXT_clip_control` | the same, 8 at once | 4 (3) | OT3-1835 | 6 of the 8 are our shaders with reversed depth off; renderer-select.test.ts; s1999 unrun |
| the world undrawn after a change under Options | after that change | the same, 6 to 22 at once, `sky.vert` among them | 3 (1) | OT3-1794 | 10 shaders match per-pixel lighting off; `sky.vert` changes only with clustered lighting; webgpupins.test.ts; s1715 unrun |
| every texture black | on GPUs without S3TC | only `missing-feature:texture-compression-bc` | 45 (19) | OT3-1151 (663) | nos3tc.test.ts; s2148 passed on 60271e3a (verdict 663; the run was red for its harness) |
| no ground, houses or people outdoors in rain, storm, overcast or a moonless night | on WebGL2 | none | not countable: 98 sessions had a picture on WebGL2 | OT3-2909 (1678) | shadowsamplerdepth1678.test.ts; s2205 failed on the old build as it must, unrun with the fix |
| book pages and some mod textures missing on WebGL2 | yes | `Compressed osg::Image not a power of two` | 16 (16) | OT3-1983 (664) | nos3tc.test.ts; s2224 (664), both renderers, passed on 65b8c54f |
| things arriving late, freezes | yes | `[sfs] slow read` | 53 (22) | OT3-1921, 1922, 1677, 2020, 2021 (660, 661, 666, 667, 668) | host tests |
| the inventory figure on the wrong skeleton | returning players | `Can't find attachment node Tail` | 6 (3) | OT3-2042 (669) | restoredfigure.test.ts; s1911 passed on fa9f1157 |
| no picture, then WebGL2 | very large canvas | `exceeded maximum texture size` | 2 | OT3-1799, 1892, 1822 | canvasoneowner.test.ts; s1712 passed on 60271e3a |
| the picture froze, then WebGL2 | rare | `[gpu] device lost reason=` | 5 | OT3-2254, 2437 to 2442 (1043, 1310 to 1315) | gpuloss, gpuladder tests; s1997 and s2135 unrun |
| the same at the start, Chrome on Linux with an NVIDIA card | rare | `Requested allocation size (..) is smaller than the image requires` | 1 | OT3-1823 (the browser's own canvas size; the page takes a height it can) | gpuloss.test.ts; no scenario: this machine has no such card |
| purple textures, error markers after a lost connection | rare | `Error loading`, `Failed to load` | 0 | OT3-2579 (1350), 1995 (665) | cutoffimages, skeletoncache tests; no scenario, nobody live had it |
| grass as huge shards | no | `[gpu] wgsl miss: compatibility/groundcover` | 0 | OT3-2494 (1351) | grassinstances.test.ts |
| a flame's neighbour in the wrong material | yes | none | not countable | OT3-2367 | host test |

New with the release, because since OT3-1789 a draw waits for its shader instead of stopping the game: OT3-2114 (825),
2249 (827), 2273 (829), 2084. Lines: `asyncFail=` and `pendingPipelines=` on `[telemetry]`.

**How long, and was it made good** (counted again on 23 December, 225,686 lines, 13 days; 429 sessions sent the line of
their start: 319 on WebGPU, 110 on WebGL2, 98 of those with a first picture). Browser and card from the card's name, which Firefox writes in its own way.

| loss | sessions | renderer, browser, card | how long | made good |
|---|---|---|---|---|
| world map cells | 272 | WebGPU | 217 of them in one single count | the log does not say |
| one enchanted thing | 15 | WebGPU: 12 Chrome-like, 3 Firefox; NVIDIA 6, Intel 3, AMD 3, Apple 1, 2 not named | one draw of about 600 to 2,200, in 0.2 to 3 % of the counts; one session 19 % | no: the shader never came; the count ends when the thing is out of view |
| almost the whole world | 4 | WebGPU: 2 Firefox (AMD, Apple), 2 Chrome-like (Intel gen 8) | 43 of 133 draws, from the first windows to the end | no: the page was left within a minute or so |
| after a change in Options | 3 | WebGPU, Chrome-like, AMD gcn 4 | two about a minute, nearly all draws; one 56 minutes, one draw in 6 of 10 counts | no |
| late: a read over 0.3 s | 53 | WebGPU 36, WebGL2 11, not named 6; every make of card but the phones | half over 0.6 s, 5 % over 2.2 s, the longest 7.9 s; 8 sessions over 3 s | yes, all: the game stood still meanwhile |
| a file that could not be used (`Failed to open image`, `Error loading`, `Failed to load`) | 0 | | | |
| the game's package not downloaded | 8 (2 players) | Firefox, short of memory | the whole start | no: finding 422 |

## 3. Counted, and no fault a player sees

- `maskMap` missing: 183 sessions; OT3-1788. `sky` missing: 36 sessions; the map and the inventory figure, finding 1352.
- `out of memory` at the start: 8 sessions, one machine; OT3-1820.

## 4. Left open

- One bare `Validation Error` in Firefox, one session. The log says no more about it.
- Refused shaders and draws on WebGL2, a wrong picture that did load, and OT3-2367 left no line on this build, so the numbers above
  are what the log could show, not all that players may have seen.
- **Still without a line after the release:** a texture WebGL2 draws black because a part of it was never sent (the browser reports no
  error); a wrong picture; a person or thing the server did not send. For these a player's report is the only sign.
