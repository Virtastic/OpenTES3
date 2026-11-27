// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-250 (WG8): hand translation of openmw/files/shaders/core/ripples_simulate.comp and
// lib/water/ripples.glsl (applySprings) for the WebGPU ripples compute path. See
// ripples_blobber.comp.wgsl for why it is hand-written. Validated by naga 30.0.1 (OT3-250 test
// in server/test/webgpu-wgsl.test.ts, with the pinned tools); not yet run in a browser.

@group(0) @binding(0) var imageOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(1) var imageIn: texture_storage_2d<rgba16float, read>;

fn load(t: vec2<i32>) -> vec4<f32> {
    let d = vec2<i32>(textureDimensions(imageIn));
    if (any(t < vec2<i32>(0)) || any(t >= d)) {
        return vec4<f32>(0.0);
    }
    return textureLoad(imageIn, t);
}

fn applySprings(samplerData: vec4<f32>, n: vec4<f32>, n2: vec4<f32>) -> vec4<f32> {
    var storage = vec4<f32>(0.0, samplerData.r, 0.0, 0.0);
    let a = 0.28;
    let udamp = 0.04;
    let vdamp = 0.04;
    let nsum = n.x + n.y + n.z + n.w;
    storage.r = a * nsum + ((2.0 - udamp - vdamp) - 4.0 * a) * samplerData.r - (1.0 - vdamp) * samplerData.g;
    let ba = 2.0 * (n.xz - n.yw) + 0.5 * (n2.xz - n2.yw);
    storage.b = ba.x;
    storage.a = ba.y;
    return storage;
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let texel = vec2<i32>(gid.xy);
    let n = vec4<f32>(
        load(texel + vec2<i32>(1, 0)).r,
        load(texel + vec2<i32>(-1, 0)).r,
        load(texel + vec2<i32>(0, 1)).r,
        load(texel + vec2<i32>(0, -1)).r);
    let n2 = vec4<f32>(
        load(texel + vec2<i32>(2, 0)).r,
        load(texel + vec2<i32>(-2, 0)).r,
        load(texel + vec2<i32>(0, 2)).r,
        load(texel + vec2<i32>(0, -2)).r);
    let color = load(texel);
    textureStore(imageOut, texel, applySprings(color, n, n2));
}
