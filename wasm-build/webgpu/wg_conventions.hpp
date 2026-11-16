// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
//
// The y-axis convention the WebGPU helpers (WG9-WG12) assume, in one place. Pure, no webgpu.h.
//
// GL counts framebuffer and texture rows from the bottom (texcoord t = 0 is row 0, the bottom);
// WebGPU counts framebuffer rows from the top, and texture row 0 is v = 0. Every OpenMW shader,
// every RTT that is sampled later (shadow maps, water, local/global map, post targets) and every
// CPU reader of an RTT assume the GL layout.
//
// ASSUMED FOR WG6 (the backend must implement it, or these helpers must change with it): when
// rendering into a TEXTURE, the backend flips clip-space y (ANGLE's approach for GL on
// Vulkan/Metal), so texel row r holds what GL row r holds: samplers, texcoords and GL-style
// viewports into RTTs need no change. When rendering to the CANVAS surface there is no flip (the
// browser shows row 0 at the top), so only surface-relative rects and surface readbacks convert.
// The flip also reverses winding, so RTT pipelines swap frontFace (CCW <-> CW).

#pragma once

namespace omw::wg
{
    // True: RTT contents are in GL row order (see above). The surface is always native.
    constexpr bool kRttGlRowOrder = true;

    enum class Surface
    {
        Canvas,        // the swap-chain texture: native WebGPU rows (row 0 = top of the screen)
        RenderTexture, // an RTT: GL row order when kRttGlRowOrder
    };

    inline bool rowsAreGlOrder(Surface s)
    {
        return s == Surface::RenderTexture && kRttGlRowOrder;
    }
}
