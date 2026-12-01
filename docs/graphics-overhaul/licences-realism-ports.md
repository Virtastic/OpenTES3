# Licences of the realism ports, checked on the live repositories

Area: licensing for the realism track. Priority: **P2** (it gates OT3-1155 and every "port" line in the realism
tickets). Checked 2026-12-01 (third standing agent) through the GitHub API (`gh api repos/<r>`, `/license`,
`/readme`, `/contents`), not from search snippets. Supersedes the licence column of
`archive/upstream-openmw-community.md` where they differ. Nexus Mods refuses automated reads: those rows are marked
**human check**.

Our side: the engine is GPL-3.0-or-later (the SPDX lines in our files); the omwfx post shaders are baked into
`openmw.data`, which we distribute, so anything we port is distributed.

## Results

| project | what we would port | licence as found | can we ship it? |
|---|---|---|---|
| **wareya/OpenMW-Shaders** (last push 2026-03-31, head `76e06371`) | `FollowerAA.omwfx` (AA), `BadSSIL6.omwfx` (screen-space indirect light), `hdr_linear.omwfx` (exposure curve), `waterNew2.omwfx`/`waterLite2.omwfx` (SSR water), `FuzDof.omwfx`, `war_adjustments.omwfx` | **Apache-2.0**: GitHub detects it, `LICENSE` in the repo, README "Copyright 2022-2023 wareya, Licensed under the Apache License, Version 2.0"; the shader files carry **no header**; no `NOTICE` file | **Yes.** Apache-2.0 code may be combined into a GPL-3.0 work. Keep the copyright line and the licence text, mark our changes ("Modified by Virtastic"), list it in `THIRD-PARTY-LICENSES.md`. Since the files have no header, add one quoting the README's copyright line. |
| **zesterer/openmw-shaders** (pushed 2024-10-19) | ideas from the core-shader replacement ("brighter point lights", leaves vs not) | no `LICENSE` file (GitHub: none); README "License: ... derived from the OpenMW vanilla shaders. Accordingly ... licensed under GPL v3." | **Yes, as GPL-3.0**, by the author's README statement; version-tied to an older OpenMW shader tree, so take ideas, not files. Record the README statement with the date in `THIRD-PARTY-LICENSES.md` if any code is used. |
| **zesterer/openmw-volumetric-clouds** (pushed 2025-05-07) | raymarched clouds and mist | no `LICENSE`, no licence statement; README "Inclusion in mod packs": happy to be included, asks to be told and to keep it updated | **No licence grant** (requests are not a licence: default copyright applies). Ask the author for a licence (GPL-3.0 or MIT) before porting code; too heavy for the web as it is (archived note). |
| **zesterer/openmw-ssao** (pushed 2024-11-25) | SSAO with normals and temporal reprojection | no `LICENSE`, no licence line in the README | **No licence grant.** Ask, or write our own GTAO (OT3-1133, the plan already). |
| **Hrnchamd/MGE-XE** (pushed 2024-11-11) | the look: SSAO, sunshafts, eye adaptation (HDR), bloom, depth of field, underwater, caustics (`assets/shaders/XEshaders/*.fx`, `assets/shaders/core/*.fx`) | `license.txt` = **GPL-2.0**; the readme says "Licensed under GPL v2" with no "or later" | **Not as code.** GPL-2.0-only cannot be combined with our GPL-3.0-or-later work. Reimplement from the published behaviour (HLSL/Direct3D anyway), or ask the authors whether it is "v2 or later". Some XEshaders may carry other authors' headers: read each file before quoting any of it. |
| vtastek / glassmancody omwfx shaders (`ssao_hq`, `godrays`, `hdr`, SSR, wetworld) | many | the repository names in the archived note (`glassmancody/omwfx-shaders`, `vtastek/omwfx-shaders`) **return 404**; the code moved or is distributed elsewhere (Nexus, MOMW) | **Unknown.** Find the current source (MOMW's mod list links it) and read its licence before anything else. |
| Morrowind Optimization Patch (Nexus) | meshes (OT3-1131) | Nexus permissions page | **Human check** of the live permissions tab before serving (OT3-1131 already says so). |
| Patch for Purists, Project Atlas, Properly Smoothed Meshes, Correct UV Rocks, Graphic Herbalism, groundcover mods (Aesthesia, Remiros' Groundcover) (Nexus) | meshes, grass | Nexus permissions | **Human check**, each. Project Atlas: its GitHub copy states the Unlicense, its Nexus page did not allow uploads (archived note); a human must decide which governs. |

## What this changes in the tickets

- **OT3-1155** (port wareya): cleared to proceed. `FollowerAA`, `BadSSIL6` and `waterNew2` call `omw_GetNormals`
  under `pass_normals`, which WebGL2 does not provide (OT3-1140); `FollowerAA` can also walk edges on depth or colour
  (its README), so it ports without normals, while `BadSSIL6` and `waterNew2` need them. `hdr_linear` needs only `omw_GetEyeAdaptation` (HDR on), and `FuzDof` only linear depth and the last
  shader's sampler. So: `hdr_linear` and `FuzDof` can be ported now; the others wait for OT3-1140 or get a
  depth-reconstructed normal (a few lines: cross product of depth derivatives).
- **OT3-1133** (AO): write our own; neither zesterer's nor vtastek's SSAO is licensed.
- **OT3-1141** (sky), **OT3-1115** (god rays): MGE XE and zesterer are references for behaviour only.
- **`lighting-interior-quality.md` I4** (SSIL): `BadSSIL6.omwfx` is the reference, Apache-2.0.

## How-to (for any port)

1. Re-run the check on the day of the port: `gh api repos/<owner>/<repo> --jq .license.spdx_id`, `gh api
   repos/<owner>/<repo>/readme --jq .content | base64 -d | grep -i licen`, and read the header of every file taken.
   Write the commit hash of the upstream file into our file's header.
2. Allowed: Apache-2.0, MIT, BSD, zlib, GPL-3.0(-or-later), GPL-2.0-or-later, LGPL. Not allowed: no licence,
   GPL-2.0-only, non-commercial, "no redistribution", CC-BY-NC.
3. The file: the upstream copyright and licence notice first, then `Modified by Virtastic (https://virtastic.app) for
   OpenTES3, 2026.` and `SPDX-License-Identifier: <upstream id>`; the `.omwfx` goes in `openmw/files/shaders/` (baked
   into openmw.data by `link-openmw.sh`).
4. `THIRD-PARTY-LICENSES.md`: a row under "Bundled / linked dependencies" with the project, URL, commit, licence and
   which files; the full Apache-2.0 text once.
5. The port itself: OT3-1155's recipe (archived `upstream-openmw-community.md` U2): `texture2D` to `texture`, the
   reserved-word guard, the WGSL mirror for WebGPU, an s990 A/B pair.
6. For a Nexus source, a human opens the permissions tab, screenshots it with the date, and puts the screenshot path
   in the ticket before anything is served.

**Cost:** none at run time; about 15 minutes per project to re-check.
