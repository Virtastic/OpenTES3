// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1350 (OT3-1131): OUR MOP REBUILD ON THE FLORA VIEWS -- s990's look A/B with the OT3-1131 ticket
// only (wasm-build/look-ab.mjs TICKETS, docs/mop-rebuild.md). A measurement, not a gate: like s990
// it SKIPS unless MEASURE_ON=1. Retail, the managed sim peer, WebGL2 clients on the images as baked.
//
// Five boots, one after the other, on high with ?glcount=1 (the GL call counter):
//   before  ?meshalpha=0   every alpha entry of the mesh fix list off at load (OT3-964's 40 meshes
//                          and OT3-1131's 135: the flora as the retail files draw it, sorted blending)
//   after   the default    every alpha entry on; this boot FAILS on any NIF load error, mesh fix
//                          list parse error, or fix entry that did not match its file (the 'nif'
//                          assert: look-ab.mjs nifErrors over the whole boot's console)
//   merge0  ?meshmerge=0   (part 2) the cleanup pass's node collapse off ([Models] mesh merge
//                          nodes): diffed against the default page (after), so its glDrawsDelta > 0
//                          is the draws the collapse saves
//   repair0 ?meshrepair=0  (part 2) the cleanup pass's geometry repair off ([Models] mesh repair:
//                          inverted normals, slivers, hairline seams): against the default page,
//                          same draws, the SSIM shows where a corner shaded black
//   foliage1 ?meshfoliage=1 (part 2) foliage normals ON ([Models] mesh foliage normals, off by
//                          default): against the default page, the same draws; the trees' leaf
//                          clumps shade as rounded canopies: a look for the maintainer to judge
// at the views hill-isles, isles-trees, bc-ferns, bc-pond, gash-chokeweed, rr-colony (Raven Rock's
// colony, where the collapse saves most) and ash-trees (repaired normals; docs/mop-rebuild.md),
// each posed, settled
// and shot the same way on both boots (s990's machinery). Per shot it records glDraws (the median
// of 12 per-frame readings) and glDrawsDelta against the before, the frame times (rAF and the
// engine's 1 s means), and the picture with its diff and SSIM against the before.
//
// What to read in wasm-build/harness-out/look-ab/: glDrawsDelta < 0 on bc-ferns and isles-trees
// (OT3-1131's new entries: flora_bc_fern_02/04, tree_wg_06, the lichens), frame p50 the same or
// better, SSIM >= 0.8 per view (the leaves' soft fringe becomes a cut edge, nothing else moves).
// The collision half of OT3-1131 ([engine] meshCollisionFixes) cannot be A/B'd from the URL in
// multiplayer (the server's value wins, off by default) and never changes a frame: it is proven by
// the unit tests and, once a world turns it on, by the peer's paths around the changed flora.
//
//   MEASURE_ON=1 SCENARIOS="s1350" ENGINE_TAG=... PEER_TAG=... bash ci/jenkins/run-harness.sh
//   (MEASURE_LOOK_TICKETS=1131,964 measures OT3-964's views on the same two boots too.)
//
// Needs the engine baked with OT3-1131's meshfixes.yaml (openmw.data) and the node collapse
// (components/nif/cleanup.cpp); the peer is unchanged by the alpha half and its collision is
// bit-identical under the collapse.
process.env.MEASURE_LOOK_TICKETS ??= 'OT3-1131';
const s990 = await import('./s990-look-ab.mjs');

export const windowSize = s990.windowSize;
export const managedPeer = s990.managedPeer;
export const bootTimeoutMs = s990.bootTimeoutMs;
export const timeoutMs = s990.timeoutMs;
export const serverRules = s990.serverRules;
export default s990.default;
