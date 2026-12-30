// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1822 (W5): error scopes round render-target creation (wg_rtguard.hpp has the why and the
// decisions). Built ONLY with OMW_WEBGPU=1.
//
// createTexture never fails synchronously in WebGPU: an out-of-memory gives an INVALID texture and an
// error, and every view, bind group and command buffer that touches it is invalid too. Each creation
// runs in a validation scope and an out-of-memory scope; the answers come a few frames later as
// spontaneous callbacks, which emscripten runs from the event loop, so between frames (no ASYNCIFY).

#include "wg_rtscope.hpp"

#include "wg_device.hpp"
#include "wg_losttrail.hpp"

#include <emscripten.h>

#include <cstdio>
#include <memory>

namespace omw::wg::rtguard
{
    namespace
    {
        Ledger gLedger;
        Owner gOwner;
        bool gFrameOpen = false; // between frameOpened and frameSubmitted
        bool gFrameScope = false; // this frame's validation scope is on the stack
#ifdef OMW_TEST_HOOKS
        Target gForced = Target::None; // ?rtoomtest=<target>: its first creation is answered "out of memory"
#endif

        // One creation: two scopes, so two answers (inner first).
        struct Creation
        {
            Target target = Target::None;
            const void* key = nullptr;
            std::uint64_t bytes = 0;
            std::uint32_t ticket = 0;
            int answers = 0;
            const char* kind = nullptr; // the first error's
        };

        struct Frame
        {
            std::uint32_t failures = 0;
        };

        std::uint64_t texelBytes(WGPUTextureFormat f)
        {
            switch (f)
            {
                case WGPUTextureFormat_RGBA16Float:
                case WGPUTextureFormat_Depth32FloatStencil8:
                    return 8;
                case WGPUTextureFormat_R16Float:
                    return 2;
                case WGPUTextureFormat_R8Unorm:
                    return 1;
                default:
                    return 4;
            }
        }

        int askPage(const Creation& c, const Facts& f)
        {
            return EM_ASM_INT(
                {
                    if (typeof window === 'undefined' || !window.omwWebGpuRtOom)
                        return $7;
                    return window.omwWebGpuRtOom(UTF8ToString($0), UTF8ToString($1), $2, $3, $4, $5, $6) | 0;
                },
                targetName(c.target), c.kind, double(c.bytes), f.samples, f.shadowArrays, double(f.scenePixels),
                f.hdr ? 1 : 0, gLedger.mask());
        }

        void settle(const Creation& c)
        {
            const Ledger::Outcome outcome = gLedger.settled(c.ticket, c.kind != nullptr);
            if (outcome == Ledger::Outcome::Ok)
                return;
            if (c.target == Target::Surface)
                omw::wg::holdSurface();
            else if (gOwner.drop)
                gOwner.drop(gOwner.user, c.target, c.key);
            if (outcome != Ledger::Outcome::Step)
                return;
            gLedger.stepped(askPage(c, gOwner.facts ? gOwner.facts(gOwner.user) : Facts()));
            if (!gLedger.halted() && gOwner.applied)
                gOwner.applied(gOwner.user);
        }

        void onCreation(WGPUPopErrorScopeStatus status, WGPUErrorType type, WGPUStringView, void* user, void*)
        {
            auto* c = static_cast<Creation*>(user);
            // Any other status: the device or the page is going away, which has its own path.
            if (status == WGPUPopErrorScopeStatus_Success && type != WGPUErrorType_NoError && !c->kind)
                c->kind = type == WGPUErrorType_OutOfMemory ? "oom" : "validation";
            if (++c->answers < 2)
                return;
            const std::unique_ptr<Creation> done(c);
            settle(*done);
        }

        void onFrame(WGPUPopErrorScopeStatus status, WGPUErrorType type, WGPUStringView message, void* user, void*)
        {
            const std::unique_ptr<Frame> f(static_cast<Frame*>(user));
            if (status != WGPUPopErrorScopeStatus_Success || type == WGPUErrorType_NoError)
                return;
            if (!gLedger.consequence(f->failures))
                omw::wg::reportError(type, message); // not the target's fault: the normal path
        }

        void pop(WGPUPopErrorScopeCallback callback, void* user)
        {
            WGPUPopErrorScopeCallbackInfo cb = WGPU_POP_ERROR_SCOPE_CALLBACK_INFO_INIT;
            cb.mode = WGPUCallbackMode_AllowSpontaneous;
            cb.callback = callback;
            cb.userdata1 = user;
            wgpuDevicePopErrorScope(omw::wg::device(), cb);
        }

        void pushCreation()
        {
            wgpuDevicePushErrorScope(omw::wg::device(), WGPUErrorFilter_Validation);
            wgpuDevicePushErrorScope(omw::wg::device(), WGPUErrorFilter_OutOfMemory);
        }

        void popCreation(Target target, const void* key, std::uint64_t bytes)
        {
            auto c = std::make_unique<Creation>();
            c->target = target;
            c->key = key;
            c->bytes = bytes;
            c->ticket = gLedger.created();
#ifdef OMW_TEST_HOOKS
            if (gForced == target && target != Target::None)
            {
                gForced = Target::None;
                c->kind = "oom";
            }
#endif
            Creation* raw = c.release(); // owned by the second answer
            pop(onCreation, raw);
            pop(onCreation, raw);
        }

        // From here to the submit, whatever a poisoned target breaks is this frame's error.
        void watchFrame()
        {
            if (!gFrameOpen || gFrameScope || !gLedger.watchFrame())
                return;
            wgpuDevicePushErrorScope(omw::wg::device(), WGPUErrorFilter_Validation);
            gFrameScope = true;
        }
    }

    void setOwner(const Owner& owner)
    {
        gOwner = owner;
        gLedger.start(
            EM_ASM_INT({ return (typeof window !== 'undefined' && window.__omwRt && window.__omwRt.mask) | 0; }));
#ifdef OMW_TEST_HOOKS
        // By the target's number: no string comes back from JS (stringToUTF8 is not linked in).
        for (int t = int(Target::Surface); t <= int(Target::Depth); ++t)
            if (EM_ASM_INT(
                    {
                        var m = /[?&]rtoomtest=([A-Za-z]+)/.exec(typeof location !== 'undefined' ? location.search : "");
                        return m && m[1] === UTF8ToString($0) ? 1 : 0;
                    },
                    targetName(Target(t))))
                gForced = Target(t);
#endif
    }

    WGPUTexture createTarget(Target target, const void* key, const WGPUTextureDescriptor& d)
    {
        const std::uint64_t bytes = std::uint64_t(d.size.width) * d.size.height * d.size.depthOrArrayLayers
            * d.sampleCount * texelBytes(d.format);
        if (target != Target::None)
            lost::gTrail.made(targetName(target), bytes); // OT3-2107
        if (!guarded(target, bytes))
            return wgpuDeviceCreateTexture(omw::wg::device(), &d);
        pushCreation();
        WGPUTexture t = wgpuDeviceCreateTexture(omw::wg::device(), &d);
        popCreation(target, key, bytes);
        watchFrame(); // the views made of it next belong to the frame
        return t;
    }

    void beginSurface()
    {
        pushCreation();
    }

    void endSurface(int width, int height)
    {
        popCreation(Target::Surface, nullptr, std::uint64_t(width) * std::uint64_t(height) * 4);
    }

    void surfaceFailed(int width, int height)
    {
        Creation c;
        c.target = Target::Surface;
        c.bytes = std::uint64_t(width) * std::uint64_t(height) * 4;
        c.ticket = gLedger.created();
        c.kind = "swapchain";
        settle(c);
    }

    void frameOpened()
    {
        gFrameOpen = true;
        gFrameScope = false;
        watchFrame();
    }

    void frameSubmitted()
    {
        if (gFrameScope)
        {
            auto f = std::make_unique<Frame>();
            f->failures = gLedger.failures();
            pop(onFrame, f.release());
        }
        gFrameOpen = gFrameScope = false;
    }

    Caps caps()
    {
        return gLedger.caps();
    }

    bool halted()
    {
        return gLedger.halted();
    }
}
