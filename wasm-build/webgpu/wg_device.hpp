// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The device that omw_webgpu.cpp (WG4) brought up, for the WG9-WG12 helpers in the other
// wasm-build/webgpu/wg_*.cpp files. Built ONLY with OMW_WEBGPU=1 (link-openmw.sh compiles every
// wasm-build/webgpu/*.cpp then, and none of them otherwise), so the default engine is unchanged.
//
// Everything here runs on the main browser thread (emdawnwebgpu objects cannot cross threads).
// The accessors return null / Undefined until the device is ready (omw_webgpu_state() == 2).

#pragma once

#include <webgpu/webgpu.h>

#include <cstdint>

namespace omw::wg
{
    WGPUDevice device();
    WGPUQueue queue();
    // OT3-982: true while the page has started WebGPU (omw_webgpu_start) and the device is not up
    // yet (state Requesting); false before any start (a WebGL2 page), once it runs, failed or is lost.
    // OT3-3339: also while main() loads the first area with a device that is up already (omw_webgpu_prepare);
    // device() and queue() are null then.
    bool deviceStarting();
    // The canvas surface format chosen at bring-up (the preferred format; bgra8unorm on most
    // desktop browsers, rgba8unorm on some Android). Readback swizzles from it (WG12).
    WGPUTextureFormat surfaceFormat();
    // True when the device was created with this optional feature (kFeatures in omw_webgpu.cpp).
    bool hasFeature(WGPUFeatureName feature);

    // OT3-1821: the device's maxBufferSize in bytes; 0 before it is up or when it did not say.
    std::uint64_t maxBufferSize();

    // Finding 824: a frame goes to this card in pieces (wg_split.hpp).
    bool splitFrames();

    // OT3-1822: an uncaptured error for the page's count, from a scope that caught it by accident; and
    // no canvas texture until the canvas changes size or a moment has passed (it could not be made).
    void reportError(WGPUErrorType type, WGPUStringView message);
    void holdSurface();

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

    // ---- for the WG6 scene backend (wgpu_scene.cpp, OT3-248) ------------------------------------
    // Once the scene draws, it presents the frame from inside the engine's draw traversal: after
    // sceneOwnsSurface() the bring-up loop stops encoding its clear (it would present a frame of
    // its own between the scene's), and the scene acquires the surface texture and runs the
    // hooks above around its own submit, with the same arguments drawFrame passed.
    void sceneOwnsSurface();
    // This frame's surface texture, after reconfiguring to the canvas size. False when there is
    // none (minimised, lost, device not running); the caller releases a texture it got.
    bool acquireSurfaceTexture(WGPUTexture& texture, int& width, int& height);
    void runBeforeSubmitHooks(WGPUCommandEncoder encoder, WGPUTexture surface, int width, int height);
    void runAfterSubmitHooks();
    // Installs the OSG recording hooks (osg/osg_wgpu_bridge.cpp). omw_webgpu_start() calls it,
    // before main() creates the viewer; nothing does on a boot that did not choose WebGPU.
    void installSceneBridge();

    // ---- OT3-920: the hidden WebGL2 context goes quiet (wg_glquiet.cpp) -------------------------
    // Called every frame of the WebGPU loop (drawFrame): once the device runs and the GL context
    // exists it installs wrappers on that context that shrink RTT/texture/renderbuffer storage to
    // 1x1, empty vertex/index stores and skip uploads, draws and clears; after that it only logs.
    void quietHiddenGl();
    // A device loss: the GL calls forward unchanged again until the page reloads.
    void hiddenGlLoud();
    // OT3-983: true from the frame quiet installs until a loss: OSG's state calls (uniforms, program,
    // VAO, modes, blend/depth/cull/mask) are swallowed (wg_glquiet.hpp QuietExtensions; the bridge
    // swaps OSG's GLExtensions pointers while it is true).
    bool hiddenGlQuiet();
    // The state calls swallowed so far (the perf line's per-frame glSkipped=).
    std::uint64_t hiddenGlSkippedCalls();
    // OT3-983 (5e0d6f72 follow-up): texture binds deferred while quiet (wg_glquiet.hpp
    // LazyTextureBinds). The bridge starts it right after pointing osg::State's own glActiveTexture
    // at lazyActiveTexture() (State resolved emscripten_glActiveTexture, past the native override),
    // at a frame boundary; hiddenGlLoud() flushes and stops it.
    using ActiveTextureFn = void (*)(unsigned int);
    ActiveTextureFn lazyActiveTexture();
    void startLazyTextureBinds();
    bool lazyTextureBindsOn();
}
