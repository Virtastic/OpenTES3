// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The file of shader copies (gen-wgsl.mjs --pack), fetched from beside the page. Only gen_glue.cpp asks for it, with ?wgen=1:
// nobody else downloads or parses it. Never run in the engine yet.
#include "gen_gpu.hpp"

#include <emscripten/emscripten.h>

#include <memory>

namespace omw::gen
{
    namespace
    {
        struct Wanted
        {
            Gpu* gpu;
            std::string stamp;
            Surface surface;
        };
    }

    void fetchPack(Gpu& gpu, const std::string& stamp, Surface surface)
    {
        // The stamp in the address: a copy of another build that some cache still holds is never handed out for this one.
        const char* file = surface == Surface::Ground ? "gen-wgsl.txt.ground?" : surface == Surface::CutOut ? "gen-wgsl.txt.cutout?" : "gen-wgsl.txt?";
        const std::string url = file + stamp;
        emscripten_async_wget_data(
            url.c_str(), new Wanted{ &gpu, stamp, surface },
            [](void* user, void* data, int size) {
                const std::unique_ptr<Wanted> w(static_cast<Wanted*>(user));
                w->gpu->setPack(std::string(static_cast<const char*>(data), static_cast<std::size_t>(size)), w->stamp, w->surface);
            },
            [](void* user) {
                const std::unique_ptr<Wanted> w(static_cast<Wanted*>(user));
                w->gpu->setPack(std::string(), w->stamp, w->surface);
            });
    }
}
