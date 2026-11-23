// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-253 (WG11): hand translation of openmw/files/shaders/compatibility/gui.frag (see
// gui.vert.wgsl). diffuseMap is texture unit 0 (myguirendermanager.cpp: the uniform diffuseMap = 0
// and the batch texture applied on unit 0). Validated with naga only.
//
// gui.frag: gl_FragData[0] = texture2D(diffuseMap, diffuseMapUV) * passColor;

@group(0) @binding(0) var diffuseMap: texture_2d<f32>;
@group(0) @binding(1) var diffuseMapSampler: sampler;

@fragment
fn main(@location(0) diffuseMapUV: vec2<f32>, @location(1) passColor: vec4<f32>) -> @location(0) vec4<f32> {
    return textureSample(diffuseMap, diffuseMapSampler, diffuseMapUV) * passColor;
}
