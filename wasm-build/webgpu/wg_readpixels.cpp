// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-254 (WG12): glReadPixels for the dual-renderer engine. Built ONLY with OMW_WEBGPU=1
// (link-openmw.sh compiles every wasm-build/webgpu/*.cpp then, and none of them otherwise), so the
// default engine still imports emscripten's own glReadPixels and is byte-for-byte unchanged.
//
// Every pixel reader in the engine is a glReadPixels call (osg::Image::readPixels):
//   - F12: osgViewer::ScreenCaptureHandler (READ_PIXELS, END_FRAME, GL_RGB: engine.cpp sets
//     traits->alpha = 0), then SceneUtil::WriteScreenshotToFileOperation writes the PNG and
//     screencapture.cpp hands it to the browser as a download. That download reads the PNG file,
//     not the GPU, so it needs nothing on WebGPU.
//   - save thumbnails: screenshotmanager.cpp ReadImageFromFramebufferCallback (GL_RGBA at the HUD
//     camera's bin 100); on WebGPU the scene bridge runs that callback instead of recording it
//     (osg/osg_wgpu_bridge.cpp RecorderCallback), between begin/endThumbnailRead, so it is served
//     the pre-GUI grab (OT3-254: the scene without the save menu, as WebGL2 reads it).
//   - the global map's cpuCopy: OSG's RenderStage reads the overlay camera's FBO into the image
//     attached to it; the bridge fills that image from a WebGPU readback of the overlay texture and
//     claims its buffer, so the FBO read here (ReadRoute::Rtt) leaves it alone.
// On WebGPU the GL context draws nothing (the bridge replaces its draw calls), so a GL read would
// return the hidden GL canvas. A WebGPU readback is async (copyTextureToBuffer + mapAsync), and
// these callers are synchronous and cannot wait on the main thread (the map callback could never
// run). So a canvas read is answered from the newest whole-canvas grab (wg_readback.cpp keeps one
// at most kWarmEveryFrames old while WebGPU runs): the picture is a frame or more late, never a
// stall. Then a fresh grab is asked for, so a second read is closer.
//
// Emscripten renames its GL entry points to emscripten_glX and aliases glX to them unless native
// code defines glX (libwebgl.js recordGLProcAddressGet: "allow name collisions with user-implemented
// things"), so defining glReadPixels here takes every DIRECT caller (osg::Image::readPixels calls
// glReadPixels by name), and emscripten_glReadPixels is still the real one. It would NOT take a
// call through osg::getGLExtensionFuncPtr: this build has no OSG_GL_LIBRARY_STATIC, so that
// resolves through eglGetProcAddress to emscripten_glX itself (OT3-920 found this; wg_glquiet.cpp
// wraps the WebGL2 context object instead for that reason).
//
// Without a running WebGPU device (the page chose WebGL2, or the device is still coming up or lost)
// this forwards the call unchanged: the WebGL2 path of this engine reads exactly what it did.
//
// UNBUILT when written: the first OMW_WEBGPU=1 bake is its compile check.

#include "wg_api.hpp"
#include "wg_device.hpp"
#include "wg_readback.hpp"

#include <GLES3/gl3.h>
#include <emscripten/threading.h>

#include <cstdint>
#include <cstdio>
#include <set>
#include <string>

extern "C"
{
    void emscripten_glReadPixels(GLint x, GLint y, GLsizei width, GLsizei height, GLenum format, GLenum type,
        void* pixels);
    void emscripten_glGetIntegerv(GLenum pname, GLint* data);
}

namespace
{
    using namespace omw::wg::readback;

    void logOnce(const std::string& line)
    {
        static std::set<std::string> seen;
        if (seen.insert(line).second)
            std::printf("%s\n", line.c_str());
    }

    GLint getInt(GLenum pname)
    {
        GLint v = 0;
        emscripten_glGetIntegerv(pname, &v);
        return v;
    }
}

extern "C" void glReadPixels(GLint x, GLint y, GLsizei width, GLsizei height, GLenum format, GLenum type,
    void* pixels)
{
    if (omw::wg::device() == nullptr)
    {
        // WebGL2 (no WebGPU device): the call as it was.
        emscripten_glReadPixels(x, y, width, height, format, type, pixels);
        return;
    }

    ReadContext c;
    c.webgpuRunning = true;
    c.mainThread = emscripten_is_main_runtime_thread() != 0;
    c.format = format;
    c.type = type;
    if (c.mainThread)
    {
        c.packBuffer = getInt(GL_PIXEL_PACK_BUFFER_BINDING);
        c.readFramebuffer = getInt(GL_READ_FRAMEBUFFER_BINDING);
        c.skipPixels = getInt(GL_PACK_SKIP_PIXELS);
        c.skipRows = getInt(GL_PACK_SKIP_ROWS);
        c.claimedDestination = isClaimedDestination(pixels);
    }
    const char* why = nullptr;
    const ReadRoute route = routeRead(c, &why);
    if (route == ReadRoute::Rtt)
    {
        // OT3-254: the global map's cpuCopy image, which the scene fills from a WebGPU readback of
        // the overlay texture (osg_wgpu_bridge.cpp). The hidden GL FBO holds nothing: leave it.
        logOnce("[gpu] readback: the global map overlay is read back from WebGPU (FBO glReadPixels skipped)");
        return;
    }
    if (route == ReadRoute::Gl)
    {
        logOnce(std::string("[gpu] readback: glReadPixels left to GL: ") + (why ? why : "?"));
        emscripten_glReadPixels(x, y, width, height, format, type, pixels);
        return;
    }
    if (pixels == nullptr || width <= 0 || height <= 0)
        return;

    const int outChannels = format == GL_RGBA ? 4 : 3;
    const std::size_t rowBytes
        = packedRowBytes(width, outChannels, getInt(GL_PACK_ROW_LENGTH), getInt(GL_PACK_ALIGNMENT));
    auto* dst = static_cast<std::uint8_t*>(pixels);

    int gw = 0, gh = 0, gch = 0;
    bool preGui = false;
    const std::vector<std::uint8_t>* grab = latestGrab(kServeMaxAgeFrames, gw, gh, gch, preGui);
    if (grab == nullptr || grab->empty())
    {
        logOnce("[gpu] readback: no canvas grab yet, glReadPixels answered black (a grab is on its way)");
        fillBlack(width, height, outChannels, rowBytes, dst);
    }
    else
    {
        // The save thumbnail gets the pre-GUI grab (the scene as WebGL2 reads it at the HUD camera's
        // bin 100, without the save menu), F12 the presented canvas (pickGrab).
        logOnce(std::string("[gpu] readback: glReadPixels answered from a ") + (preGui ? "pre-GUI" : "canvas")
            + " grab (" + std::to_string(gw) + "x" + std::to_string(gh) + ")");
        serveFromGrab(grab->data(), gw, gh, gch, x, y, width, height, outChannels, rowBytes, dst);
    }
    requestCanvasGrab();
}
