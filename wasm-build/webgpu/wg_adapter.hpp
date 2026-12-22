// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-960: is a WebGPU adapter a software one? Pure, no webgpu.h (host-tested by
// test/wg_adapter_test.cpp); omw_webgpu.cpp's onAdapter feeds it the WGPUAdapterInfo it got.
//
// WebGPU must run on the GPU. Chrome/Dawn hands out a fallback adapter (SwiftShader for Dawn) when
// the real one is blocklisted or missing, and Mesa/Windows have CPU rasterizers of their own; on
// any of them WebGPU draws on the CPU, slower than WebGL2 on the GPU, so the engine refuses it
// (the page then reloads onto WebGL2: play/index.html omwWebGpuStartFailed 'software-adapter').
// Software is:
//   - the browser's own flag: emdawnwebgpu reports adapterType CPU exactly when
//     GPUAdapterInfo.isFallbackAdapter is true (library_webgpu.js fillAdapterInfoStruct), or
//   - a software rasterizer's name anywhere in vendor / architecture / device / description.
// The names are the same three lists in one order: OMW_SOFTWARE_ADAPTER in play/index.html (the
// page's probe), SOFTWARE_ADAPTER in wasm-build/gpu-modes.mjs (the harness) and kSoftwareNames
// here; server/test/renderer-select.test.ts fails when they differ.

#pragma once

#include <cstdint>
#include <cctype>
#include <cstddef>
#include <string>

namespace omw::wg::adapter
{
    // Lower case; matched as substrings of the lower-cased adapter strings.
    constexpr const char* kSoftwareNames[] = {
        "swiftshader",
        "llvmpipe",
        "lavapipe",
        "softpipe",
        "microsoft basic render",
        "basic render driver",
    };
    constexpr std::size_t kSoftwareNameCount = sizeof(kSoftwareNames) / sizeof(kSoftwareNames[0]);

    inline std::string lower(const std::string& s)
    {
        std::string out(s);
        for (char& c : out)
            c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
        return out;
    }

    // The software rasterizer named in any of the adapter's strings, or nullptr.
    inline const char* softwareName(
        const std::string& vendor, const std::string& architecture, const std::string& device, const std::string& description)
    {
        const std::string all = lower(vendor + " " + architecture + " " + device + " " + description);
        for (const char* name : kSoftwareNames)
            if (all.find(name) != std::string::npos)
                return name;
        return nullptr;
    }

    // Why the adapter is a software one ("fallback" for the browser's flag, else the name), or
    // nullptr for a hardware adapter. cpuType: WGPUAdapterInfo.adapterType == WGPUAdapterType_CPU.
    inline const char* softwareReason(bool cpuType, const std::string& vendor, const std::string& architecture,
        const std::string& device, const std::string& description)
    {
        if (cpuType)
            return "fallback";
        return softwareName(vendor, architecture, device, description);
    }

    // What onAdapter does with it: refuse unless the page forced a software adapter (?gpufallback=1).
    inline bool refuse(const char* softwareWhy, bool forced)
    {
        return softwareWhy != nullptr && !forced;
    }

    // OT3-1790: the maxTextureDimension2D the device asks for. A device requested without limits
    // gets WebGPU's default 8192, so a canvas wider than that (a 3440x1440 ultrawide at 2.66 device
    // pixel ratio is 9144x3936, live 2026-12-13) made every full-screen target (omw-depth,
    // omw-pp-scene, omw-pp-depth) invalid: "Texture size ... exceeded maximum texture size", and the
    // scene drew nothing textured. Ask for what the adapter offers, capped at 16384 (the common
    // desktop limit; more only costs validation headroom), never below the default.
    constexpr std::uint32_t kDefaultMaxTexture2D = 8192;
    constexpr std::uint32_t kWantMaxTexture2D = 16384;
    inline std::uint32_t wantedMaxTexture2D(std::uint32_t adapterMax)
    {
        if (adapterMax <= kDefaultMaxTexture2D)
            return kDefaultMaxTexture2D;
        return adapterMax < kWantMaxTexture2D ? adapterMax : kWantMaxTexture2D;
    }

    // Finding 820: a start the GPU process refused (no adapter, no device, or one lost before its first
    // frame: it is restarting after a crash, or one feature's code would not load) is tried again, each
    // time with a fresh adapter (one adapter gives one device), and the last time without the optional
    // features. failed: starts refused so far.
    struct StartRetry
    {
        bool again = false;
        int delayMs = 0;
        bool plain = false; // only the features the engine has no other way for
    };
    constexpr int kStartTries = 4;
    inline StartRetry startAgain(int failed)
    {
        if (failed >= kStartTries)
            return {};
        const int n = failed < 1 ? 1 : failed;
        return { true, 250 * n * n, n == kStartTries - 1 }; // 250, 1000, 2250 ms
    }

    // Finding 1316: does a lost device end the picture? The engine never destroys the device it runs on, so
    // "destroyed" about that one is a loss like any other: WebKit gives this reason for a device that was lost
    // before anybody listened (Device.mm resolveDeviceLostPromise). Ignoring it left the last picture standing.
    // running: a device draws; ours: the loss is about that one (a refused start gives its device back).
    enum class Loss
    {
        Unknown,
        Destroyed,
        Teardown, // the instance goes, or no device came to be
    };
    inline bool lossIsReal(Loss reason, bool running, bool ours)
    {
        return reason == Loss::Unknown || (reason == Loss::Destroyed && running && ours);
    }
}
