// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-250 (WG8): hand translation of openmw/files/shaders/core/ripples_blobber.comp and
// lib/water/ripples.glsl for the WebGPU ripples compute path. WebGL2 never compiles the GLSL
// (it runs compatibility/ripples_*.frag), so wgsl-bake.mjs cannot produce this; keep it in step
// with the GLSL by hand. Bindings, units and the block layout are in the .reflect sidecar
// (host test: webgpu/test/scene_logic_test.cpp). Validated by naga 30.0.1 (OT3-250 test in
// server/test/webgpu-wgsl.test.ts, with the pinned tools); not yet run in a browser.

struct Params {
    positions: array<vec4<f32>, 100>, // GLSL vec4 positions[MAX_POSITIONS]: xy, radius, strength; stride 16
    positionCount: i32,
    osg_SimulationTime: f32,
    offset: vec2<f32>,
};

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var imageOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var imageIn: texture_storage_2d<rgba16float, read>;

// GLSL imageLoad outside the image returns 0; WGSL leaves it to the implementation.
fn load(t: vec2<i32>) -> vec4<f32> {
    let d = vec2<i32>(textureDimensions(imageIn));
    if (any(t < vec2<i32>(0)) || any(t >= d)) {
        return vec4<f32>(0.0);
    }
    return textureLoad(imageIn, t);
}

fn getTemporalWaveSizeMultiplier(time: f32) -> f32 {
    return 1.0 + 0.055 * sin(16.0 * time) + 0.065 * sin(12.87645 * time);
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let g = vec2<f32>(gid.xy);
    let texel = vec2<i32>(g + p.offset); // ivec2(gl_GlobalInvocationID.xy + offset): truncation

    var color = load(texel);
    let wavesizeMultiplier = getTemporalWaveSizeMultiplier(p.osg_SimulationTime);
    let count = min(p.positionCount, 100);
    for (var i = 0; i < count; i++) {
        let wavesize = wavesizeMultiplier * p.positions[i].z;
        let displace = clamp(0.2 * abs(length((p.positions[i].xy + p.offset) - g) / wavesize - 1.0) + 0.8, 0.0, 1.0);
        color = vec4<f32>(mix(vec2<f32>(-p.positions[i].w), color.rg, vec2<f32>(displace)), color.ba);
    }

    textureStore(imageOut, vec2<i32>(gid.xy), color);
}
