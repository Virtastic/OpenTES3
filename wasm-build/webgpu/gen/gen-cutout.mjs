// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, step 2, cut-outs (OT3-2589): which of the objects' programs draw leaves, fences and the like. Their
// copies are made as those of solid statics are (gen-wgsl.mjs) and go to a file of their own, fetched only with ?wgencut=1.

// `d`: the defines of a fragment shader. The visitor scales the alpha (adjustCoverage) of tested surfaces that do not blend, so without
// it the program belongs to a blended one, which stays on the old path. Alpha to coverage is never on in the web build (OT3-1601).
export function takesCutout(d) {
  return d.get('alphaFunc') !== '519' && d.get('adjustCoverage') === '1' && d.get('alphaToCoverage') === '0';
}
