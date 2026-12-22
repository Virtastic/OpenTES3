// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1822 (W5): the WebGPU half of the render-target guard (wg_rtguard.cpp): error scopes round every
// render target's creation and round the frames recorded until the answer. See wg_rtguard.hpp.

#pragma once

#include "wg_api.hpp"
#include "wg_rtguard.hpp"

#include <cstdint>

namespace omw::wg::rtguard
{
    // What the page models the memory from (omwRtBudget), as the scene has it before any cap.
    struct Facts
    {
        int samples = 1;
        int shadowArrays = 0;
        std::uint64_t scenePixels = 0;
        bool hdr = false;
    };

    // The scene (wgpu_scene.cpp). Called between frames.
    struct Owner
    {
        void* user = nullptr;
        // This target is an invalid texture: forget it, so the next frame makes it again.
        void (*drop)(void* user, Target target, const void* key) = nullptr;
        // The caps changed: free what they shrink.
        void (*applied)(void* user) = nullptr;
        Facts (*facts)(void* user) = nullptr;
    };
    void setOwner(const Owner& owner); // also reads the caps this boot starts with

    // wgpuDeviceCreateTexture for a render target. `key`: what drop() finds it by.
    WGPUTexture createTarget(Target target, const void* key, const WGPUTextureDescriptor& d);

    // Round the canvas texture's acquisition (omw_webgpu.cpp).
    void beginSurface();
    void endSurface(int width, int height);

    // The browser said so later, outside those scopes.
    void surfaceFailed(int width, int height);

    // Round a frame: opened once its surface texture is there, closed after its submit.
    void frameOpened();
    void frameSubmitted();

    Caps caps();
    bool halted(); // the page is reloading: draw nothing more
}
