# MOP as a served mod: permissions re-checked, and what it means for the sim peer

Area: meshes / upstream assets. Priority: **P1 for the maintainer's decision** (the existing mod
machinery can serve it to the browsers and the peer alike, with no engine change), not for an agent
to do. Researched 2026-12-01 (second agent).

## Permissions, re-checked

The live Nexus pages still refuse automated fetches (HTTP 403). The lines below are from a
search engine's quotation of each page's "Permissions and credits" block, more complete than the
first pass had; **a person must still read the live page before anything ships.**

| mod | upload | modification | asset use | conversion | notes |
|---|---|---|---|---|---|
| Morrowind Optimization Patch (Nexus 45384) | "You can upload this file to other sites but you must credit me as the creator of the file" | "allowed to modify my files and release bug fixes or improve on the features so long as you credit me as the original creator" | "allowed to use the assets in this file without permission as long as you credit me" | **not allowed** "to work on other games under any circumstances" | OpenMW running Morrowind is the same game, so conversion does not apply. Many contributors are named on the page (Remiros, Greatness7, Melchior Dahrk, Hemaris and others): the credit must name the mod and its authors as the page does. ModDB's mirror says "Feel free to use this in your own mods". |
| Morrowind AIO normalmaps for OpenMW (Nexus 48672) | upload with credit | modify with credit | assets with credit | allowed with credit | **New caveat:** the description says the maps are **based on Intelligent Textures** (flash), whose own page forbids uploading. A normal map derived from IT's pixels inherits that question, and they are made for IT's look, not the vanilla textures we stream. Not hostable without IT's author's word as well. |

Sources: [MOP on Nexus](https://www.nexusmods.com/morrowind/mods/45384),
[MOP on ModDB](https://www.moddb.com/mods/morrowind-optimization-patch),
[AIO normalmaps on Nexus](https://www.nexusmods.com/morrowind/mods/48672).

**The Bethesda layer.** MOP's NIFs are edited Bethesda meshes (its trees and rocks keep vanilla
geometry and UVs where they can), so serving them is serving a derivative of Bethesda's data, the
same legal footing as the retail files themselves. The project already serves retail data only to
accounts that proved ownership (`mwDataRoutes` `mayServe`, `docs/LEGAL.md`), and the mod route sits
behind the same check, so MOP would be no more exposed than `Morrowind.bsa` is.

## How it would be served: the machinery exists

OT3-278's operator mods (`server/src/net/mwdata-routes.ts`, `server/src/modlib/resolve.ts`) already
do what MOP needs:
- The operator uploads a mod in the dashboard; it lands in `gamedata/mods/<slug>`.
- `/mwdata-mods.json` (behind the ownership check) lists each enabled mod's files; the page mounts
  each mod as its own `data=` root after the stock data, so loose MOP NIFs override the BSA's by
  path, as in desktop OpenMW.
- **"Built from the same `resolveMods()` the peer's cfg comes from, so the browser and the
  headless engine cannot end up running different load orders"** (the route's own comment). The
  peer gets the same `data=` roots.
- MOP is meshes only (no plugin), so the content list, the `[content] enforce` check and the phase
  tables (generated from ESM/ESP records, `server/tools/scan-quests.mjs`) are unchanged. The first
  pass said the phase tables would need regenerating: they do not.
- `allowStockSwap` is not involved: it guards replacing a stock plugin or archive, and MOP replaces
  loose mesh paths only.

## What it means for the sim peer and collision

- **The peer must load it, and will.** MOP replaces many tree and rock collision shapes ("new, more
  accurate collision meshes for most trees", per its readme as quoted). NPC movement, pathing and
  line of sight run on the peer; the player's own movement collides in the browser, and the server
  checks the position against a speed envelope. If the browser had MOP and the peer did not, a
  player would walk through a trunk the peer's NPCs walk around (or the reverse), and a Disable or
  a door near a tree would agree on state but not on space. The shared `resolveMods()` path removes
  that risk as long as both read the same mod set, which the route enforces.
- **Navmesh.** The peer caches its navmesh in `<user-data>/navmesh.db`, optionally seeded from
  `[simPeer] navmeshTemplate` (`server/src/config.ts:142-155`, read at `:1197`; the section name corrected from `[sim]` in the how-to pass). OpenMW keys each cached tile by the
  serialized collision input of that tile, so tiles whose collision changed miss the cache and are
  rebuilt on demand: correct, but the first pass through each changed area costs the peer CPU. Ship
  a new template built with MOP loaded, or accept a warm-up period.
- **Mesh cleanup (OT3-210)** feeds collision too and is already decided by the server for both
  sides (`[engine] meshCleanup` on the same sidecar), so it keeps agreeing.
- **Our hash-keyed fix list** (`meshfixes.yaml`) stops matching every mesh MOP replaces (different
  file, different hash). That is harmless (the fixes simply do not apply) and mostly redundant (MOP
  fixes the same seams and converts the same blended flora to alpha test). The fix list should list,
  in its generator, which of its entries MOP supersedes.
- **Single-player** is untouched unless the player loads MOP locally.

## Cost and download

No engine rebake: a data change on the server plus a dashboard install. The streamed download is
per file on first use, and a MOP NIF replaces its vanilla twin, so the net cost per player is the
size difference of the meshes they actually see (MOP's archive size was not verified on the live
page). Expected visual gain: the flora shading fixes and custom normals; perf gain: fewer, merged
shapes on its trees (the author's own Solstheim figure, 32 -> 97 fps on a 2018 desktop, is for the
whole patch on vanilla Morrowind, not for the web).

**Before any decision:** read the live permissions page; decide how and where the credits show (a
credits page); measure s989's draws and frame time with MOP installed on a test server; build a
navmesh template with it. **Risk:** browser low; multiplayer low *if and only if* the peer and
every browser load the same set, which the existing route guarantees.

## How-to

This is a decision first and an install second. It involves no code, shader or setting change.

### H1 (P1, after the maintainer's yes): serve MOP through the operator-mod route

1. **Permission.** A person reads the live Nexus 45384 "Permissions and credits" block and records
   the outcome on OT3-1065, or in DECISIONS-V2 if the maintainer decides. AIO normal maps (48672)
   stay out, for the Intelligent Textures reason above.
2. **Credits.** `play/` has no credits page today. The maintainer chooses where the credit goes, for
   example a small `play/credits.html` linked from the chooser. It names the mod and the authors as
   the page does. That page is a page-layer change only.
3. **Install on a test server first** (dashboard, owner):
   - `POST /admin/api/mods/install` with the MOP zip, then `POST /admin/api/mods/install/commit`
     with only the core meshes candidate (`server/src/net/admin/mod-install.ts`).
   - `PUT /admin/api/mods` to enable and order it. The response is `restartRequired: true`
     (`routes.ts:970-973`), so restart the world.
   - The peer's `data=` roots and the browsers' `/mwdata-mods.json` (`mwdata-routes.ts:109`,
     `:155-189`) both come from `resolveMods()` (`server/src/modlib/resolve.ts:123`).
   - MOP ships no plugin, so `[content]` and the phase tables' `tables-stamp.json` (built from the
     content list) do not move. `content_table.stamp_mismatch` must stay silent.
4. **Navmesh template.** Run `bash wasm-build/make-navmesh-template.sh` with MOP in the data roots,
   and point `[simPeer] navmeshTemplate` at the result. The other option is to accept the warm-up.
5. **Mesh fix list.** Regenerate the report with
   `cd server && node tools/mesh-cost.mjs --data-dir <Data Files with MOP layered> ...`, using the
   flags in the `meshfixes.yaml:46-49` header. List the hash-keyed entries MOP supersedes. Their
   hashes stop matching, which is harmless.
6. **Unit tests.**
   - `server/test/mod-install.test.ts`: a MOP-shaped fixture zip (meshes only, nested
     `00 Core/Meshes/...`) gives one candidate and lower-cased paths.
   - `server/test/mods.test.ts`: a meshes-only mod adds one `data=` root to both the peer cfg and
     `mwdata-mods.json`, no `content=` line, and no change to the stamp.
7. **Harness.** No multiplayer scenario installs an operator mod today; s303 and s1020 are single
   player.
   - Add one (new id; check `ls wasm-build/mp-scenarios`). It installs a small fixture mesh mod
     through the admin API, restarts the world, and asserts the same `data=` list on the browser
     (`/mwdata-mods.json`) and in the peer's cfg.
   - For MOP itself, on a local stack with MOP installed in the harness gamedata's `mods/<slug>`,
     run s990 `MEASURE_LOOK_TICKETS=964` (views hill-isles, isles-trees, bc-ferns, gash-chokeweed,
     with `glcount=1`, so every shot records `glDraws`). Then run s989 `MEASURE_ON=1` on its default
     scenes, with MOP installed and without, on the same bake.
   - Watch the peer: the time from boot to `simpeer.ready_to_spawn`, and its CPU over the first pass
     through the Bitter Coast and West Gash trees.

**Pass:**
- `glDraws` drops on the flora views.
- s989 frame p50 is not worse and parity SSIM stays at 0.8 or more.
- No new `[mesh]` or NIF errors in the console.
- Both renderers draw the same trees.
- The peer logs no stuck or path-failure lines around the MOP trees.
- s170 and s241 still pass: mods are off unless installed, so the shipped defaults are unchanged.

**Cost per tier:** frame time is the same or lower on every tier (fewer merged shapes on trees), and
memory is about the same. Download is the size difference of each MOP mesh a player actually sees,
streamed on first use (measure the core folder before deciding). **Needs:** a server data change
(the mods dir plus the dashboard order) and a world restart, plus a new navmesh template if wanted.
No engine rebake, no peer rebuild.
