# Stranded work audit (2026-12-04, OT3-1065 pass 205)

Pass 203 found OT3-1185's fix only on unmerged branches while its ticket said Awaiting Bake/Sweep.
This pass audits every local `ot3-*` branch for the same problem, in all areas.

## Method

- For each `ot3-*` branch: `git cherry OpenTES3 <branch>`, keeping only `+` commits (no
  patch-equivalent on OpenTES3). 343 such (branch, commit) pairs, 274 distinct commits.
- Each `OT3-nnn` in those subjects that appears in **no** OpenTES3 commit subject is a candidate
  (51 tickets). Their Plane state was read; a ticket in Awaiting Bake/Sweep, Merged or Shipped is
  stranded. Candidates were then checked against OpenTES3 content (files, symbols) to catch work
  that landed under another ticket id.
- Limit: a ticket whose id also appears on some OpenTES3 subject (a partial landing, a follow-up)
  is not flagged by this method. OT3-1185 itself is no longer flagged because d3330b62e ported it.

## The main finding: `ot3-int-gfx` was never merged

`ot3-int-gfx` (tip c53802ebd, 2026-12-02 00:09, forked from OpenTES3 at 2cdbf4ea5) carries 54
commits that are not on OpenTES3; OpenTES3 is now 474 commits past the fork. It integrated the
`ot3-sw-*` (scenario writers, small fixes) and `ot3-fan-*` graphics branches, plus its own
merge-fix commit c53802ebd. Content checks confirm absence on OpenTES3: `glowMap` (OT3-1170),
`_chain2p.mjs` (OT3-1056), `vdWhy` telemetry (OT3-1239), `scan-ability-inflation.mjs` (OT3-1414)
exist only on the branch. Every ticket below has its integration commit there and its original on
the named topic branch.

## Stranded tickets (50)

Recommendation key: **land** = cherry-pick the `ot3-int-gfx` commit onto OpenTES3 (rebase over
474 commits; expect conflicts in shaders, s990/s1068 and the WGSL fixture); **superseded** = the
work is on OpenTES3 under another id.

### Scenarios only (no rebake; cheapest to land first) -- land

| Ticket | State | int-gfx commit | topic branch | What |
|---|---|---|---|---|
| OT3-1038 | Awaiting | 19d3978aa | ot3-sw-stolen | s1246 stolen goods keep owner across trade/relog/restart |
| OT3-1043 | Awaiting | 3e41d46eb | ot3-sw-bloodmoon | Bloodmoon two-player s1460-s1465 |
| OT3-1044 | Awaiting | 5f0580254 | ot3-sw-houses | Great House two-player s1440-s1444 |
| OT3-1046 | Awaiting | ea3e06513 | ot3-sw-guilds | guild lines s1430.. |
| OT3-1050 | Awaiting | 13397cb95 | ot3-sw-tribunal | s1450 Blade of Nerevar, s1451 Tribunal MQ |
| OT3-1051 | Awaiting | d0eaf92a1 | ot3-sw-tribunal | s1452 Royal Guard / Helseth |
| OT3-1052 | Awaiting | 5b7cb22ba | ot3-sw-temple | Temple / Morag Tong two-player |
| OT3-1053 | Awaiting | 68649b75e | ot3-sw-mq | Ashlander chains s1400.. |
| OT3-1054 | Awaiting | 159f34946 | ot3-sw-mq | Hortator votes s1403.. |
| OT3-1056 | Awaiting | 0600f14ef, d3e20e536, 34871e459, cee5e8b7f | ot3-sw-legion | `_chain2p.mjs` + Legion/Cult/EEC s1410-s1419 + JOURNEY rows |
| OT3-1289 | Awaiting | 69b5fc2eb | ot3-sw-aatests | s1068 HUD mask from static widgets |
| OT3-1295 | Awaiting | 0c23666d9 | ot3-sw-aatests | s1068 water/sky views judged |
| OT3-1300 | Awaiting | 56a837c9f | ot3-sw-aatests | s1068 zoom + night/NPC/candle views |

### Server tool -- land (state is wrong)

| OT3-1414 | **Shipped** | d5fb47a3d | ot3-sw-inflscan | report-only `scan-ability-inflation.mjs` + `abilityinflation.ts`; none of the 3 new files is on OpenTES3, so "Shipped" cannot be true for this code |

### Engine / client fixes (engine rebake) -- land

| Ticket | State | int-gfx commit | topic branch | What |
|---|---|---|---|---|
| OT3-1047 | Awaiting | 4bdb2c59d | ot3-sw-fogglide | land fog glides 1.5 s on view-distance steps |
| OT3-1166 | Awaiting | 88f49a8d7 | ot3-sw-openal | listener updates only on movement |
| OT3-1170 | Awaiting | 55348cd78 | ot3-fan-gfximpl2 | enchantment glow own slot, after lighting |
| OT3-1174 | Awaiting | cde50f5ed | ot3-fan-gfximpl2 | ripple map sleeps, 512 on low |
| OT3-1180 | Awaiting | a4bd3cd67 | ot3-fan-gfximpl2 | ripples on their own clock |
| OT3-1239 | Awaiting | c11ecb888 | ot3-sw-vdtelem | vd=/vdWhy=/vdCeil= in telemetry |
| OT3-1242 | Awaiting | 3a9d3fd2f | ot3-fan-gfximpl2 | normal/spec map follows scrolling diffuse |
| OT3-1260 | Awaiting | 5c55fab99 | ot3-fan-gfximpl2 | storm puffs fade near the eye |
| OT3-1271 | Awaiting | 971c08553 | ot3-sw-particlesort | additive no-depth particles skip sort |
| OT3-1340 | Awaiting | af670fa5e | ot3-fan-uwfar / ot3-fan-realwater | underwater far plane cut |
| OT3-1400 | Awaiting | cd7dbbb8a | ot3-sw-markerbox | hide untextured marker boxes |
| OT3-1415 | Awaiting | 397141ff1 | ot3-fan-shadowswim | shadows stop swimming on turn |

### Graphics features (engine rebake + WGSL regen; larger, land as one batch with c53802ebd)

| Ticket(s) | State | int-gfx commit | topic branch | What |
|---|---|---|---|---|
| OT3-1115 (+1186) | Awaiting | c150af5ae | ot3-fan-volfog | god rays on high + s990 entries |
| OT3-1175 | Awaiting | a9966915f | ot3-fan-skylight | no hard sun shadows under sunless sky |
| OT3-1187 | Awaiting | 8ea7e55d9 | ot3-fan-sunless / ot3-fan-skylight | skip shadow pass with no direct sun |
| OT3-1192 (OT3-1133 Backlog) | Awaiting | 6dacefe8f | ot3-fan-ssao | SSAO, off by default |
| OT3-1157 | Awaiting | 52c7ca5be | ot3-fan-pbrlite / ot3-fan-normalmaps | in-browser normal/gloss maps |
| OT3-1181, 1290, 1299 | Awaiting | 34561652e | ot3-fan-pbrlite | material classes (materials.yaml) |
| OT3-1199, 1208, 1216, 1227, 1243, 1261, 1313 | Awaiting | 28c3a58a6 | ot3-fan-pbrlite | PBR-lite materials |
| OT3-1147, 1306, 1315, 1335, 1356 | Awaiting | 1e47bfba2 | ot3-fan-realwater | realistic water in budget |

Plus c53802ebd (the integration's own test fixes, OT3-1065), which must come with this batch.

### More stranded `ot3-int-gfx` tickets (pass 206, found by the Group C landing)

All nine are **Awaiting Bake/Sweep** in Plane (checked 2026-12-04); none of the int-gfx commits below is an ancestor
of OpenTES3 `4a7fb77cc`. The six vanilla-parity clamps were re-implemented in the pending `rank6-parity.diff`
(notes commit 904229797, ~/opentes3-work/gfx-diffs-combined), which is stack-checked on 4a7fb77cc; the int-gfx
commits and that diff touch the same lines (fogmanager, renderingmanager, clamp.glsl, objects.vert), so land ONE of them.

| Ticket | State | int-gfx commit | On OpenTES3? | Verdict |
|---|---|---|---|---|
| OT3-1194 | Awaiting | c08b45cee | no (rank6-parity.diff F1/F2) | land via rank6-parity.diff; drop c08b45cee (keep its lookab/originallook entries if the diff lacks them) |
| OT3-1326 | Awaiting | 9dc4ff0a7 | no (rank6-parity.diff) | land via rank6-parity.diff; drop 9dc4ff0a7 |
| OT3-1171 | Awaiting | 7cec2121a | no (rank6-parity.diff) | land via rank6-parity.diff; drop 7cec2121a |
| OT3-1269 | Awaiting | 68666a1b3 (+ day cap in the PBR loop, c53802ebd) | no (rank6-parity.diff day cap) | land via rank6-parity.diff, then add the PBR-loop day cap 4a7fb77cc left out (pbr loop in lighting_fragment_impl.glsl) |
| OT3-1188 | Awaiting | 298b085f9 | no (rank6-parity.diff) | land via rank6-parity.diff; drop 298b085f9 |
| OT3-1312 | Awaiting | c8162fa71 | summon paths only (notes f694ab05f); engine part in rank6-parity.diff | land via rank6-parity.diff; compare c8162fa71's meshfixes gtest (testmeshfixes.cpp) and carry it if the diff lacks it |
| OT3-1110 steps 2-4 | Awaiting | 27391b74b | **yes** (pass 207): landed alone as 1bd7910d8 (float scene on WebGPU, PBR Neutral filmic, eyeadapt.omwfx both copies + CMakeLists), all off by default | not stranded; drop 27391b74b; Awaiting is right (hotfix 13 bake). The interior s990 look and the walk-out wait for OT3-1194 (rank6-parity.diff) |
| OT3-1185 | Awaiting | fe7cd01d8 | **yes**, ported as d3330b62e | not stranded; drop fe7cd01d8; Awaiting is right (in the next bake) |
| OT3-1170 | Awaiting | 55348cd78 (also 88147d966 on `ot3-fan-land1`, 3a9f4882e on ot3-fan-gfximpl2) | **no**: no glowMap in objects.frag; ot3-fan-land1 is not merged | land with the ot3-fan-land1 batch (88147d966); until then not Awaiting |

### Superseded / not stranded

| Ticket | State | Branch commit | Verdict |
|---|---|---|---|
| OT3-331 | Shipped | 1cfa884f6 (ot3-r1-crime) | superseded: landed as 609e08be3 (OT3-278), same change; drop the branch |
| OT3-332 | Shipped | 679f3a00b (ot3-r1-crime) | superseded: all 8 files on OpenTES3 (release-1 work re-landed); drop |
| OT3-335 | Shipped | 62cb2ca46 (ot3-r1-crime) | superseded: `pvp-pairs.ts` and peer refusal on OpenTES3; drop |
| OT3-1265 | Shipped | 44e1c1e73 (ot3-fan-conv1063, ot3-fan-sp1063ae) | docs-only conversion of findings 011-066 to tickets; the tickets exist in Plane and `docs/sp-with-friends/INDEX.md` has moved on; drop (re-check the INDEX links if wanted) |
| OT3-1133 | Backlog | (shares 6dacefe8f) | not stranded (not claimed done) |

## Recommendation

1. Move the 46 Awaiting tickets above out of "Awaiting Bake/Sweep" until their commits are on
   OpenTES3: they are not in any bake, so a sweep cannot prove them.
2. Land in three groups, cheapest first: scenarios + OT3-1414 (no rebake); the engine fixes;
   the graphics batch with c53802ebd (WGSL regen, then a bake).
3. OT3-1414's state should go back to Awaiting until its tool lands.
4. Coordinator rule: a ticket moves to Awaiting only with an OpenTES3 hash, never a topic-branch
   or integration-branch hash.
