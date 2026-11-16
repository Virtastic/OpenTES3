// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
//
// The device that omw_webgpu.cpp (WG4) brought up, for the WG9-WG12 helpers in the other
// wasm-build/webgpu/wg_*.cpp files. Built ONLY with OMW_WEBGPU=1 (link-openmw.sh compiles every
// wasm-build/webgpu/*.cpp then, and none of them otherwise), so the default engine is unchanged.
//
// Everything here runs on the main browser thread (emdawnwebgpu objects cannot cross threads).
// The accessors return null / Undefined until the device is ready (omw_webgpu_state() == 2).

#pragma once

#include <webgpu/webgpu.h>

namespace omw::wg
{
    WGPUDevice device();
    WGPUQueue queue();
    // The canvas surface format chosen at bring-up (the preferred format; bgra8unorm on most
    // desktop browsers, rgba8unorm on some Android). Readback swizzles from it (WG12).
    WGPUTextureFormat surfaceFormat();
    // True when the device was created with this optional feature (kFeatures in omw_webgpu.cpp).
    bool hasFeature(WGPUFeatureName feature);

    // Per-frame hooks into the bring-up's frame (drawFrame in omw_webgpu.cpp). beforeSubmit runs
    // after the frame's passes are encoded and before the command buffer is finished, with the
    // surface texture of this frame (it has CopySrc, configure()); afterSubmit runs once the
    // command buffer is on the queue (a readback starts mapAsync there). One hook of each kind
    // per owner; registering null removes it. Up to kMaxFrameHooks owners.
    using BeforeSubmitHook = void (*)(WGPUCommandEncoder encoder, WGPUTexture surface, int width, int height);
    using AfterSubmitHook = void (*)();
    constexpr int kMaxFrameHooks = 4;
    // Returns false when all slots are taken. `owner` is any stable pointer naming the caller.
    bool setFrameHooks(const void* owner, BeforeSubmitHook before, AfterSubmitHook after);
}
