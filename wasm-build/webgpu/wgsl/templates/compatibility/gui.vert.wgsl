// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-253 (WG11): hand translation of openmw/files/shaders/compatibility/gui.vert for the WebGPU
// GUI (MyGUI batches, osg_wgpu_bridge.cpp recordGuiBatch). The scene looks up the WG5 module of the
// captured source first (<hash>.vert.wgsl) and falls back to this template, so the GUI draws
// before the WG5 corpus has it. Keep it in step with gui.vert by hand. Inputs and bindings are in
// the .reflect sidecar (host test: webgpu/test/scene_logic_test.cpp). Validated with naga only.
//
// gui.vert: gl_Position = vec4(gl_Vertex.xyz, 1.0); diffuseMapUV = (gl_TextureMatrix[0] *
// gl_MultiTexCoord0).xy (the GLES rewrite makes the texture matrix mat4(1.0)); passColor = gl_Color.
// GL clip z in [-1, 1] maps to WebGPU's [0, 1] (no depth test on the GUI, but WebGPU clips z < 0).

struct VsOut {
    @builtin(position) position: vec4<f32>,
    @location(0) diffuseMapUV: vec2<f32>,
    @location(1) passColor: vec4<f32>,
};

@vertex
fn main(
    @location(0) osg_Vertex: vec3<f32>,
    @location(1) osg_Color: vec4<f32>,
    @location(2) osg_MultiTexCoord0: vec2<f32>,
) -> VsOut {
    var out: VsOut;
    out.position = vec4<f32>(osg_Vertex.xy, osg_Vertex.z * 0.5 + 0.5, 1.0);
    out.diffuseMapUV = osg_MultiTexCoord0;
    out.passColor = osg_Color;
    return out;
}
