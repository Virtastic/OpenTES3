// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-248 (WG6): the device side of the WebGPU scene path. See wgpu_scene.hpp for the layering.
//
// BUILT ONLY WITH OMW_WEBGPU=1. UNBUILT AND UNRUN when written: syntax-checked against the
// upstream webgpu-headers webgpu.h only; emdawnwebgpu's header is the first bake's compile check
// (docs/WEBGPU.md lists what to verify). Everything here runs on the browser main thread, inside
// the engine's frame (OSG's draw traversal), between beginFrame and endFrame.
//
// Per frame: one command encoder; one render pass per OSG camera that draws (the bridge opens
// and closes them); one queue.writeBuffer per buffer of the uniform and the streamed-vertex rings
// (their CPU mirrors are filled while recording; a ring that fills chains another buffer, OT3-967);
// one submit. Nothing is created per draw once the caches are warm: pipelines (counted,
// PipelineStats), bind groups (cached by their exact resources), textures and static vertex/index
// buffers (cached by the OSG object and its version).

#include "wgpu_scene.hpp"
#include "wgpu_scene_gen.hpp"
#include "wg_api.hpp"
#include "wg_arena.hpp"
#include "wg_gputime.hpp"
#include "wg_graveyard.hpp"
#include "wg_gui.hpp"
#include "wg_losttrail.hpp"
#include "wg_split.hpp"
#include "wg_perf.hpp"
#include "wg_rtscope.hpp"
#include "wg_shaderpack.hpp"
#include "wg_uniforms.hpp"

#include <emscripten/emscripten.h>

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <iterator>
#include <map>
#include <memory>
#include <set>
#include <tuple>
#include <sstream>
#include <unordered_map>
#include <unordered_set>

// OT3-1017: replays a recorded list of the scene pass's encoder calls (wg_perf.hpp PassCommands, its
// word format) into the pass: the same GPURenderPassEncoder calls, arguments and order the direct
// path makes through emdawnwebgpu (whose wrappers do exactly this per call: WebGPU.getJsObject, the
// int-to-string enum table, WGPU_WHOLE_SIZE as undefined, the dynamic offsets as a range of the heap's
// Uint32Array), in one wasm -> JS crossing instead of one per call. Returns the number of calls made,
// or < 0: -1 no emdawnwebgpu object table, -2 no such pass, -3 a call threw (named once on the
// console), -4 a malformed list. The scene turns batching off for good on any of those.
// The body is stringified by the preprocessor onto one line: every statement ends in a semicolon and
// there are no comments inside. server/test/webgpu-perf.test.ts runs it against a fake pass.
// clang-format off
EM_JS(int, omw_wg_pass_replay_js, (const void* passPtr, const void* wordsPtr, int count), {
    if (typeof WebGPU === "undefined" || !WebGPU.getJsObject) return -1;
    var pass = WebGPU.getJsObject(Number(passPtr));
    if (!pass) return -2;
    var buf = wasmMemory.buffer;
    var u = new Uint32Array(buf);
    var f = new Float32Array(buf);
    var H = 4294967296;
    var i = Number(wordsPtr) / 4;
    var end = i + count;
    var n = 0;
    var obj = function(k) { return WebGPU.getJsObject(u[k] + u[k + 1] * H); };
    var u64 = function(k) { return u[k] + u[k + 1] * H; };
    var size = function(k) { return (u[k] === 4294967295 && u[k + 1] === 4294967295) ? undefined : u[k] + u[k + 1] * H; };
    var len = [0, 3, 5, 8, 8, 5, 6, 7, 2, 1];
    try {
        while (i < end) {
            var op = u[i];
            if (!(op >= 1 && op <= 9)) return -4;
            var step = op === 2 ? 5 + u[i + 4] : len[op];
            if (i + step > end) return -4;
            if (op === 6) pass.drawIndexed(u[i + 1], u[i + 2], u[i + 3], u[i + 4] | 0, u[i + 5]);
            else if (op === 2) { if (u[i + 4]) pass.setBindGroup(u[i + 1], obj(i + 2), u, i + 5, u[i + 4]); else pass.setBindGroup(u[i + 1], obj(i + 2)); }
            else if (op === 3) pass.setVertexBuffer(u[i + 1], obj(i + 2), u64(i + 4), size(i + 6));
            else if (op === 4) pass.setIndexBuffer(obj(i + 1), WebGPU.IndexFormat[u[i + 3]], u64(i + 4), size(i + 6));
            else if (op === 1) pass.setPipeline(obj(i + 1));
            else if (op === 5) pass.draw(u[i + 1], u[i + 2], u[i + 3], u[i + 4]);
            else if (op === 7) pass.setViewport(f[i + 1], f[i + 2], f[i + 3], f[i + 4], f[i + 5], f[i + 6]);
            else if (op === 8) pass.beginOcclusionQuery(u[i + 1]);
            else pass.endOcclusionQuery();
            i += step;
            n++;
        }
    } catch (e) {
        if (!globalThis.__omwWgpuReplayError) { globalThis.__omwWgpuReplayError = String(e); console.error("[gpu] pass replay failed: " + e); }
        return -3;
    }
    return n;
});

// Finding 2582: asks the browser to say when all that was submitted is done, and tells the engine either answer
// (omw_wg_work_done below). emdawnwebgpu's wgpuQueueOnSubmittedWorkDone listens for "done" alone: when the browser's
// graphics process dies the question is refused, which was an uncaught exception on the page, and the engine was never told.
// 1: done, 0: refused, -1: this browser has no such question (it never said a word against a frame).
// server/test/gpuworkdone2582.test.ts runs it against a fake queue.
EM_JS(void, omw_wg_work_done_js, (const void* queuePtr, int asker), {
    var tell = function(ok) { if (typeof ABORT === "undefined" || !ABORT) _omw_wg_work_done(asker, ok); };
    var queue = typeof WebGPU === "undefined" ? null : WebGPU.getJsObject(Number(queuePtr));
    if (!queue) { tell(0); return; }
    if (!queue.onSubmittedWorkDone) { tell(-1); return; }
    queue.onSubmittedWorkDone().then(function() { tell(1); }, function() { tell(0); });
});
// clang-format on

namespace OmwWgpu
{
    namespace
    {
        // OT3-1793: textures the bridge could not convert (Conversion::Unsupported), a running total.
        std::uint64_t gTexSkipped = 0;

        // Finding 2582: who asked for the queue's work to be done; each asks again only after its answer (PieceWatch: always the same words).
        enum WorkDoneAsker
        {
            FrameWatch, // wg_losttrail.hpp
            GpuTimeEstimate, // wg_gputime.hpp, a device without timestamps
            PieceWatch, // finding 824: one for each piece of a watched frame but the last
            WorkDoneAskers,
        };
        void (*gWorkDone[WorkDoneAskers])(int ok) = {}; // ok: as omw_wg_work_done_js says it

        void whenWorkDone(WorkDoneAsker asker, void (*tell)(int ok))
        {
            gWorkDone[asker] = tell;
            omw_wg_work_done_js(omw::wg::queue(), asker);
        }

        WGPUStringView sv(const char* s)
        {
            WGPUStringView v;
            v.data = s;
            v.length = WGPU_STRLEN;
            return v;
        }

        WGPUStringView sv(const std::string& s)
        {
            WGPUStringView v;
            v.data = s.data();
            v.length = s.size();
            return v;
        }

        // ---- enum translation (scene_logic mirrors -> webgpu.h) -------------------------------
        WGPUTextureFormat toWgpu(TexFormat f)
        {
            switch (f)
            {
                case TexFormat::R8Unorm:
                    return WGPUTextureFormat_R8Unorm;
                case TexFormat::RG8Unorm:
                    return WGPUTextureFormat_RG8Unorm;
                case TexFormat::RGBA8Unorm:
                    return WGPUTextureFormat_RGBA8Unorm;
                case TexFormat::RGBA8UnormSrgb:
                    return WGPUTextureFormat_RGBA8UnormSrgb;
                case TexFormat::BGRA8Unorm:
                    return WGPUTextureFormat_BGRA8Unorm;
                case TexFormat::BGRA8UnormSrgb:
                    return WGPUTextureFormat_BGRA8UnormSrgb;
                case TexFormat::R16Float:
                    return WGPUTextureFormat_R16Float;
                case TexFormat::RG16Float:
                    return WGPUTextureFormat_RG16Float;
                case TexFormat::RGBA16Float:
                    return WGPUTextureFormat_RGBA16Float;
                case TexFormat::R32Float:
                    return WGPUTextureFormat_R32Float;
                case TexFormat::RGBA32Float:
                    return WGPUTextureFormat_RGBA32Float;
                case TexFormat::RG11B10Ufloat:
                    return WGPUTextureFormat_RG11B10Ufloat;
                case TexFormat::BC1RGBAUnorm:
                    return WGPUTextureFormat_BC1RGBAUnorm;
                case TexFormat::BC1RGBAUnormSrgb:
                    return WGPUTextureFormat_BC1RGBAUnormSrgb;
                case TexFormat::BC2RGBAUnorm:
                    return WGPUTextureFormat_BC2RGBAUnorm;
                case TexFormat::BC2RGBAUnormSrgb:
                    return WGPUTextureFormat_BC2RGBAUnormSrgb;
                case TexFormat::BC3RGBAUnorm:
                    return WGPUTextureFormat_BC3RGBAUnorm;
                case TexFormat::BC3RGBAUnormSrgb:
                    return WGPUTextureFormat_BC3RGBAUnormSrgb;
                case TexFormat::Depth16Unorm:
                    return WGPUTextureFormat_Depth16Unorm;
                case TexFormat::Depth24Plus:
                    return WGPUTextureFormat_Depth24Plus;
                case TexFormat::Depth24PlusStencil8:
                    return WGPUTextureFormat_Depth24PlusStencil8;
                case TexFormat::Depth32Float:
                    return WGPUTextureFormat_Depth32Float;
                case TexFormat::Depth32FloatStencil8:
                    return WGPUTextureFormat_Depth32FloatStencil8;
                default:
                    return WGPUTextureFormat_Undefined;
            }
        }

        TexFormat fromWgpu(WGPUTextureFormat f)
        {
            switch (f)
            {
                case WGPUTextureFormat_BGRA8Unorm:
                    return TexFormat::BGRA8Unorm;
                case WGPUTextureFormat_BGRA8UnormSrgb:
                    return TexFormat::BGRA8UnormSrgb;
                case WGPUTextureFormat_RGBA8UnormSrgb:
                    return TexFormat::RGBA8UnormSrgb;
                case WGPUTextureFormat_RGBA16Float:
                    return TexFormat::RGBA16Float;
                default:
                    return TexFormat::RGBA8Unorm;
            }
        }

        WGPUVertexFormat toWgpu(VertexFormat f)
        {
            switch (f)
            {
                case VertexFormat::Float32:
                    return WGPUVertexFormat_Float32;
                case VertexFormat::Float32x2:
                    return WGPUVertexFormat_Float32x2;
                case VertexFormat::Float32x3:
                    return WGPUVertexFormat_Float32x3;
                case VertexFormat::Float32x4:
                    return WGPUVertexFormat_Float32x4;
                case VertexFormat::Float16x2:
                    return WGPUVertexFormat_Float16x2;
                case VertexFormat::Float16x4:
                    return WGPUVertexFormat_Float16x4;
                case VertexFormat::Unorm8x2:
                    return WGPUVertexFormat_Unorm8x2;
                case VertexFormat::Unorm8x4:
                    return WGPUVertexFormat_Unorm8x4;
                case VertexFormat::Snorm8x2:
                    return WGPUVertexFormat_Snorm8x2;
                case VertexFormat::Snorm8x4:
                    return WGPUVertexFormat_Snorm8x4;
                case VertexFormat::Uint8x2:
                    return WGPUVertexFormat_Uint8x2;
                case VertexFormat::Uint8x4:
                    return WGPUVertexFormat_Uint8x4;
                case VertexFormat::Sint8x2:
                    return WGPUVertexFormat_Sint8x2;
                case VertexFormat::Sint8x4:
                    return WGPUVertexFormat_Sint8x4;
                case VertexFormat::Unorm16x2:
                    return WGPUVertexFormat_Unorm16x2;
                case VertexFormat::Unorm16x4:
                    return WGPUVertexFormat_Unorm16x4;
                case VertexFormat::Snorm16x2:
                    return WGPUVertexFormat_Snorm16x2;
                case VertexFormat::Snorm16x4:
                    return WGPUVertexFormat_Snorm16x4;
                case VertexFormat::Uint16x2:
                    return WGPUVertexFormat_Uint16x2;
                case VertexFormat::Uint16x4:
                    return WGPUVertexFormat_Uint16x4;
                case VertexFormat::Sint16x2:
                    return WGPUVertexFormat_Sint16x2;
                case VertexFormat::Sint16x4:
                    return WGPUVertexFormat_Sint16x4;
                case VertexFormat::Uint32:
                    return WGPUVertexFormat_Uint32;
                case VertexFormat::Uint32x2:
                    return WGPUVertexFormat_Uint32x2;
                case VertexFormat::Uint32x3:
                    return WGPUVertexFormat_Uint32x3;
                case VertexFormat::Uint32x4:
                    return WGPUVertexFormat_Uint32x4;
                case VertexFormat::Sint32:
                    return WGPUVertexFormat_Sint32;
                case VertexFormat::Sint32x2:
                    return WGPUVertexFormat_Sint32x2;
                case VertexFormat::Sint32x3:
                    return WGPUVertexFormat_Sint32x3;
                case VertexFormat::Sint32x4:
                    return WGPUVertexFormat_Sint32x4;
                default:
                    return WGPUVertexFormat_Float32x4;
            }
        }

        WGPUBlendFactor toWgpu(BlendFactor f)
        {
            switch (f)
            {
                case BlendFactor::Zero:
                    return WGPUBlendFactor_Zero;
                case BlendFactor::One:
                    return WGPUBlendFactor_One;
                case BlendFactor::Src:
                    return WGPUBlendFactor_Src;
                case BlendFactor::OneMinusSrc:
                    return WGPUBlendFactor_OneMinusSrc;
                case BlendFactor::SrcAlpha:
                    return WGPUBlendFactor_SrcAlpha;
                case BlendFactor::OneMinusSrcAlpha:
                    return WGPUBlendFactor_OneMinusSrcAlpha;
                case BlendFactor::Dst:
                    return WGPUBlendFactor_Dst;
                case BlendFactor::OneMinusDst:
                    return WGPUBlendFactor_OneMinusDst;
                case BlendFactor::DstAlpha:
                    return WGPUBlendFactor_DstAlpha;
                case BlendFactor::OneMinusDstAlpha:
                    return WGPUBlendFactor_OneMinusDstAlpha;
                case BlendFactor::SrcAlphaSaturated:
                    return WGPUBlendFactor_SrcAlphaSaturated;
                case BlendFactor::Constant:
                    return WGPUBlendFactor_Constant;
                case BlendFactor::OneMinusConstant:
                    return WGPUBlendFactor_OneMinusConstant;
            }
            return WGPUBlendFactor_One;
        }

        WGPUBlendOperation toWgpu(BlendOp o)
        {
            switch (o)
            {
                case BlendOp::Subtract:
                    return WGPUBlendOperation_Subtract;
                case BlendOp::ReverseSubtract:
                    return WGPUBlendOperation_ReverseSubtract;
                case BlendOp::Min:
                    return WGPUBlendOperation_Min;
                case BlendOp::Max:
                    return WGPUBlendOperation_Max;
                default:
                    return WGPUBlendOperation_Add;
            }
        }

        WGPUCompareFunction toWgpu(CompareFunc c)
        {
            switch (c)
            {
                case CompareFunc::Never:
                    return WGPUCompareFunction_Never;
                case CompareFunc::Less:
                    return WGPUCompareFunction_Less;
                case CompareFunc::Equal:
                    return WGPUCompareFunction_Equal;
                case CompareFunc::LessEqual:
                    return WGPUCompareFunction_LessEqual;
                case CompareFunc::Greater:
                    return WGPUCompareFunction_Greater;
                case CompareFunc::NotEqual:
                    return WGPUCompareFunction_NotEqual;
                case CompareFunc::GreaterEqual:
                    return WGPUCompareFunction_GreaterEqual;
                default:
                    return WGPUCompareFunction_Always;
            }
        }

        WGPUPrimitiveTopology toWgpu(Topology t)
        {
            switch (t)
            {
                case Topology::PointList:
                    return WGPUPrimitiveTopology_PointList;
                case Topology::LineList:
                    return WGPUPrimitiveTopology_LineList;
                case Topology::LineStrip:
                    return WGPUPrimitiveTopology_LineStrip;
                case Topology::TriangleStrip:
                    return WGPUPrimitiveTopology_TriangleStrip;
                default:
                    return WGPUPrimitiveTopology_TriangleList;
            }
        }

        WGPUIndexFormat toWgpu(IndexFormat f)
        {
            return f == IndexFormat::Uint16 ? WGPUIndexFormat_Uint16
                : f == IndexFormat::Uint32  ? WGPUIndexFormat_Uint32
                                            : WGPUIndexFormat_Undefined;
        }

        WGPUAddressMode toWgpu(AddressMode a)
        {
            return a == AddressMode::Repeat ? WGPUAddressMode_Repeat
                : a == AddressMode::MirrorRepeat ? WGPUAddressMode_MirrorRepeat
                                                 : WGPUAddressMode_ClampToEdge;
        }

        WGPUTextureViewDimension toWgpu(TextureDim d)
        {
            switch (d)
            {
                case TextureDim::D2Array:
                    return WGPUTextureViewDimension_2DArray;
                case TextureDim::Cube:
                    return WGPUTextureViewDimension_Cube;
                case TextureDim::D3:
                    return WGPUTextureViewDimension_3D;
                default:
                    return WGPUTextureViewDimension_2D;
            }
        }

        WGPUTextureSampleType toWgpu(TextureSample s)
        {
            switch (s)
            {
                case TextureSample::UnfilterableFloat:
                    return WGPUTextureSampleType_UnfilterableFloat;
                case TextureSample::Depth:
                    return WGPUTextureSampleType_Depth;
                case TextureSample::Uint:
                    return WGPUTextureSampleType_Uint;
                case TextureSample::Sint:
                    return WGPUTextureSampleType_Sint;
                default:
                    return WGPUTextureSampleType_Float;
            }
        }

        struct VecHash
        {
            std::size_t operator()(const std::vector<std::uintptr_t>& v) const
            {
                return static_cast<std::size_t>(omw::wg::perf::wordHash(v.data(), v.size() * sizeof(std::uintptr_t))); // OT3-1029
            }
        };

        bool readFile(const std::string& path, std::string& out)
        {
            std::ifstream f(path, std::ios::binary);
            if (!f)
                return false;
            std::ostringstream ss;
            ss << f.rdbuf();
            out = ss.str();
            return true;
        }

        // Where link-openmw.sh puts the baked shaders in the engine's own files.
        constexpr const char* kWgslRoot = "/resources/shaders/wgsl";

        // OT3-1865: the packed modules under `root`, read when the first is asked for: one read, no text is put
        // together. The page's copy of the file goes then, so its 7 MB are held once. Outside the Scene, because the
        // file is gone for a second one. No pack, or one that is not whole: said once, and every baked module is
        // missing, as when its file is.
        const omw::wg::shaderpack::ShaderPack& shaderPack(const std::string& root)
        {
            static omw::wg::shaderpack::ShaderPack pack;
            static std::string asked;
            if (asked == root)
                return pack;
            asked = root;
            const std::string path = root + "/modules.pack";
            std::string bytes, why = "it cannot be read";
            if (std::FILE* f = std::fopen(path.c_str(), "rb"))
            {
                if (std::fseek(f, 0, SEEK_END) == 0)
                    if (const long size = std::ftell(f); size >= 0 && std::fseek(f, 0, SEEK_SET) == 0)
                    {
                        bytes.resize(static_cast<std::size_t>(size));
                        if (std::fread(bytes.data(), 1, bytes.size(), f) == bytes.size())
                            why.clear();
                    }
                std::fclose(f);
            }
            if (why.empty())
                why = pack.load(std::move(bytes));
            else
                pack = {};
            if (!why.empty())
                std::printf("[gpu] shader pack %s: %s: no module is read from it\n", path.c_str(), why.c_str());
            else if (root == kWgslRoot)
                std::remove(path.c_str());
            return pack;
        }
    }

    // OT3-1792: outside the Scene so the loading screen can ask without creating one.
    PrewarmState& prewarmState()
    {
        static PrewarmState st;
        return st;
    }

    struct Scene::Impl
    {
        struct Module
        {
            WGPUShaderModule module = nullptr;
            Reflection reflection;
            std::string path;
            std::uint64_t pathHash = 0;
            // OT3-983: the scene's name id of each reflection.uniforms[i] (Impl::names), and
            // whether its "uniform not found" line was printed (so a draw builds no string for it).
            std::vector<std::uint32_t> uniformIds;
            std::vector<std::uint8_t> uniformLogged;
        };

        struct BindGroupLayoutInfo
        {
            WGPUBindGroupLayout layout = nullptr;
            std::vector<ReflectedBlock> blocks; // sorted by binding
            std::vector<ReflectedTexture> textures;
            std::vector<ReflectedSampler> samplers;
            std::vector<ReflectedStorageTexture> storage;
            // OT3-983: name ids parallel to textures / samplers (their sampler-unit uniforms).
            std::vector<std::uint32_t> textureIds, samplerIds;
        };

        // OT3-983: one uniform block of a program, planned once: the reflected uniforms that live
        // in it (module, index into its reflection.uniforms; vertex module first, as GL applies
        // them) and the program's mirror of its last values.
        // OT3-1023: each member is planned once (wg_uniforms.hpp): its name id, where and how it is
        // written (MemberLayout), and the GL program's verdict on it (the GlBinding once known; a
        // name the GL compiler dropped is then never asked for). A draw writes each asked member
        // straight into `last` and knows whether a byte changed, instead of copying `last` to a
        // scratch block, packing it scalar by scalar, comparing all of it and copying it back.
        struct BlockPlan
        {
            struct Member
            {
                Module* m = nullptr;
                std::uint32_t ui = 0; // index into m->reflection.uniforms
                std::uint32_t id = 0; // the scene's name id (m->uniformIds[ui])
                omw::wg::uniforms::MemberLayout layout;
                std::uint8_t gl = 0; // a GlBinding once the program said (0: not asked, or Unknown)
                bool webgpuOnly = false; // wgsl-prep's own omw_wg* (uniformReadByWebGpuOnly): always asked
                // OT3-1025: the value token of the last write into `last` (0: none, compare).
                std::uint64_t token = 0;
            };
            std::vector<Member> members; // vertex module first, as GL applies them
            std::vector<std::uint8_t> last;
            omw::wg::perf::BlockMemo memo; // where `last` sits in this frame's ring, if it does
            // OT3-1025: the batch (DrawInputs::uniformsId), rebuilt while a member's GL verdict is
            // unknown: the asked members in member order (`asked`, indices into members; their asks,
            // answers and found flags), and the name ids of those the GL compiler dropped (`unused`,
            // never asked, counted as unused per draw).
            std::vector<std::uint32_t> asked;
            std::vector<UniformAsk> asks;
            std::vector<UniformValue> answers;
            std::unique_ptr<bool[]> found;
            UniformBatchMemo batch; // the inputs' (DrawInputs::uniformsId), reset with the asks
            std::vector<std::uint32_t> unused;
            std::uint32_t unknown = 0; // members still without a GL verdict
            bool listed = false;
            // OT3-1029 (round 7): which asks the last full pass found (`wasFound`, `foundCount`, the
            // others in `unfound`), so a batch the inputs answered sparsely (UniformBatchMemo::sparse:
            // only the asks it lists answered again, every other answer and found flag as left) is
            // gone through at those asks and the unfound ones only. `tracked`: they hold.
            bool tracked = false;
            std::vector<std::uint8_t> wasFound;
            std::size_t foundCount = 0;
            std::vector<std::uint32_t> unfound;
            // OT3-1029 (round 8): a block whose asks are only the per-draw matrices (OmwDrawUniforms):
            // answered from DrawInputs::drawMatrices, no batch. `matrix[k]`: ask k's matrix (0 the
            // model-view, 1 the MVP, 2 the normal matrix).
            bool matrices = false;
            std::vector<std::uint8_t> matrix;
            // OT3-1029 (round 9): what `last` holds, member by member (by member index): each member's
            // ident (wg_perf.hpp ValueIdent: the source and version, or the token, it was last written
            // from; {} never written), `opaqueMembers` the members whose bytes no ident names (written
            // from an answer with neither), `identHash` the XOR of their identShare, and `layoutId` the
            // block's interned member signature (0: the frame's slices are not used for it).
            std::vector<omw::wg::perf::ValueIdent> idents;
            std::vector<std::uint8_t> opaque;
            std::uint32_t opaqueMembers = 0;
            std::uint64_t identHash = 0;
            std::uint32_t layoutId = 0;
            bool sliceable() const { return layoutId != 0 && !matrices && opaqueMembers == 0; }
            // OT3-1029 (round 9): the names of `unused` the program never set (counted unused for each
            // draw: OT3-983), as of the program's setGen `unusedGen`, and the draws counted since they
            // were last added to the frame's miss counts (Impl::flushUnused).
            std::vector<std::uint32_t> unusedLive;
            std::uint64_t unusedGen = 0;
            std::uint64_t unusedDraws = 0;
        };

        struct Program
        {
            std::shared_ptr<Module> vs, fs;
            std::vector<BindGroupLayoutInfo> groups; // index = group number
            WGPUPipelineLayout layout = nullptr;
            // OT3-248: GL keeps a uniform's value in the program object, and OSG only applies the
            // uniforms the current state has, so a draw without one (terrain in the shadow casting
            // pass: no osg_FrontMaterial_*, colorMode, alphaRef) reads what the previous draw with
            // this program set, or 0 when nothing ever did. Each block starts from this mirror of
            // the last values written (BlockPlan::last, per group and block in binding order), and
            // `everSet` (by name id, OT3-983) marks the uniforms some draw supplied
            // (missingUniforms counts only the others).
            mutable std::vector<std::vector<BlockPlan>> blockPlans;
            // OT3-1023: per group, the last bind group bindResources found and its key.
            struct GroupMemo
            {
                std::vector<std::uintptr_t> key;
                WGPUBindGroup bg = nullptr;
                std::uint64_t epoch = 0;
            };
            mutable std::vector<GroupMemo> groupMemos;
            mutable std::vector<std::uint8_t> everSet;
            // OT3-1025: per group and sampler binding, the sampler it gets with nothing on its unit
            // (null until found).
            mutable std::vector<std::vector<WGPUSampler>> unboundSamplers;
            WGPUSampler& unboundSampler(std::uint32_t g, std::size_t si) const
            {
                if (g >= unboundSamplers.size())
                    unboundSamplers.resize(static_cast<std::size_t>(g) + 1);
                std::vector<WGPUSampler>& v = unboundSamplers[g];
                if (si >= v.size())
                    v.resize(si + 1, nullptr);
                return v[si];
            }
            // OT3-982: what the GL program says of each sampler (group, texture index), asked once.
            mutable GlBindingCache samplerGl;
            // OT3-1029 (round 7): per texture group (textures and samplers only), the sampler unit
            // asks as one batch (DrawInputs::uniformsId, as a block's) and the bind groups it found by
            // the sources on those units (TextureBindMemo). Listed once every verdict is known.
            struct TextureGroupPlan
            {
                bool listed = false;
                std::vector<GlBinding> gl; // per texture binding: the verdict its unit is chosen by
                std::vector<std::uint32_t> asking; // the texture bindings whose unit is asked, in order
                std::vector<UniformAsk> asks;
                std::vector<UniformValue> answers;
                std::unique_ptr<bool[]> found;
                UniformBatchMemo batch;
                std::vector<std::uint32_t> units; // per texture binding: this draw's unit
                std::vector<const TextureSource*> srcs; // per texture binding: this draw's source
                std::vector<omw::wg::perf::TextureBindMemo::Source> now; // per asked binding, this draw
                std::vector<std::uint64_t> notes; // the misses counted resolving them the slow way
                omw::wg::perf::TextureBindMemo memo;
                // OT3-1029 (round 9): the notes of the entries this group bound since they were last
                // added to the frame's misses (the same notes for most entries of a program group: its
                // GL-unused samplers), and for how many draws (Impl::flushTextureNotes).
                std::vector<std::uint64_t> pendingNotes;
                std::uint64_t pendingDraws = 0;
                bool queued = false;
            };
            mutable std::vector<TextureGroupPlan> texturePlans;
            TextureGroupPlan& texturePlan(std::uint32_t g) const
            {
                if (g >= texturePlans.size())
                    texturePlans.resize(static_cast<std::size_t>(g) + 1);
                return texturePlans[g];
            }
            // (OT3-1023: and of each uniform in its block plan member, BlockPlan::Member::gl.)
            bool wasSet(std::uint32_t id) const { return id < everSet.size() && everSet[id]; }
            void markSet(std::uint32_t id) const
            {
                if (id >= everSet.size())
                    everSet.resize(static_cast<std::size_t>(id) + 1, 0);
                if (!everSet[id])
                    ++setGen; // OT3-1029 (round 9): a block's unused names never set may have changed
                everSet[id] = 1;
            }
            mutable std::uint64_t setGen = 1;
        };

        struct Tex
        {
            std::uint32_t version = 0;
            WGPUTexture texture = nullptr;
            WGPUTextureView view = nullptr; // the binding view (dimension per source)
            WGPUTextureView attachView = nullptr; // a 2D view of layer 0, mip 0 for render passes
            TexFormat format = TexFormat::Undefined;
            std::uint32_t width = 0, height = 0;
            // WG11: what textureUpdate compares to rewrite contents in place (wg_gui.hpp).
            omw::wg::gui::TextureShape shape;
            // OT3-959: a render target whose GL format has no alpha (forcesOpaqueAlpha): created
            // opaque black, cleared with alpha 1 and never alpha-written, so it samples a = 1.
            bool opaqueAlpha = false;
        };

        struct GeometryLayout;

        struct IndexBuf
        {
            std::uint32_t version = 0;
            WGPUBuffer buffer = nullptr; // a buffer of its own (null when the indices are in an arena)
            std::uint64_t size = 0;
            IndexFormat format = IndexFormat::Uint16;
            std::uint32_t count = 0;
            // OT3-1020: the range of the format's index arena that holds them (invalid: `buffer`),
            // and the first index the draw starts at (0 in a buffer of its own).
            omw::wg::arena::Range range;
            std::uint32_t firstIndex = 0;
            std::uint32_t glMode = Gl::TRIANGLES; // OT3-2587: read by GenAccess::mesh only
        };

        struct OwnedDepth
        {
            WGPUTexture texture = nullptr;
            WGPUTextureView view = nullptr;
            std::uint32_t width = 0, height = 0;
            TexFormat format = TexFormat::Undefined;
        };

        // A geometry's interleaved layout, kept with its buffer.
        struct GeometryLayout
        {
            std::vector<VertexAttributeDesc> perVertex; // location 0xFFFFFFFF: slot below
            std::vector<std::pair<VertexSlot, std::uint32_t>> perVertexSlots;
            std::vector<VertexAttributeDesc> perDraw;
            std::vector<std::pair<VertexSlot, std::uint32_t>> perDrawSlots;
            // OT3-248: arrays with an attribute divisor (groundcover's aOffset/aRotation).
            std::vector<VertexAttributeDesc> perInstance;
            std::vector<std::pair<VertexSlot, std::uint32_t>> perInstanceSlots;
            std::uint32_t vertexStride = 0, drawStride = 0, instanceStride = 0;
            std::size_t instanceCount = 0; // elements of the shortest per-instance stream
            // Empties it, keeping the vectors' capacity (buildGeometry appends).
            void clear()
            {
                perVertex.clear();
                perVertexSlots.clear();
                perDraw.clear();
                perDrawSlots.clear();
                perInstance.clear();
                perInstanceSlots.clear();
                vertexStride = drawStride = instanceStride = 0;
                instanceCount = 0;
            }
        };

        struct VertexBuf
        {
            std::uint64_t version = 0;
            WGPUBuffer buffer = nullptr; // a buffer of its own (null when the geometry is in the arena)
            std::uint64_t size = 0;
            // OT3-1020: the vertex arena range that holds the geometry (invalid: `buffer`): its
            // vertices from range.offset (a multiple of the stride, so baseVertex = offset / stride),
            // its per-draw element (BIND_OVERALL arrays) at range.offset + perDrawAt.
            omw::wg::arena::Range range;
            std::uint32_t stride = 0;
            std::uint64_t perDrawAt = 0;
            // OT3-983: the interleaved layout of the uploaded version, so a draw of unchanged
            // geometry does not rebuild it (a dozen vectors per draw before).
            GeometryLayout layout;
            std::size_t vertexCount = 0;
            // OT3-983 (5e0d6f72 follow-up): the pipeline attributes this layout gives a vertex
            // module (by the module's path hash, the same file is the same reflection) and an
            // instancing mode: each draw matched every reflected input against the layout's slots,
            // built and sorted the list. Two entries (a shadow pass and the main pass draw one
            // mesh with two vertex modules); dropped whenever the geometry is uploaded again.
            struct AttributePlan
            {
                bool valid = false;
                std::uint64_t vertexModule = 0;
                bool instanced = false;
                std::vector<VertexAttributeDesc> attributes;
                bool usesConstant = false, usesInstance = false;
            };
            std::array<AttributePlan, 2> plans;
            std::uint8_t nextPlan = 0;
            // OT3-1029 (round 8): what a draw of this geometry recorded, kept between draws and frames
            // (Scene::draw): with the same modules, pass formats and conventions, GL state, uploaded
            // version and primitive sets, everything Scene::draw derives from them is the same (the
            // modules and program, the vertex buffers read, each primitive's pipeline and index list),
            // so a draw that matches binds them again without the derivations: no program, attribute
            // plan, pipeline key or index lookup. Stale on any forgetObject (recordEpoch): pipelines
            // are never released, and index lists and programs go only there. Two entries, as plans.
            struct DrawRecord
            {
                struct Prim
                {
                    const void* id = nullptr;
                    std::uint32_t version = 0, glMode = 0, first = 0, count = 0, instances = 0;
                    bool skip = false; // drew nothing (unsupported, empty, zero instances, drawsNothing)
                    WGPURenderPipeline pipeline = nullptr;
                    const IndexBuf* indices = nullptr;
                    std::uint32_t drawInstances = 0;
                };
                bool valid = false;
                mutable std::uint64_t epoch = 0; // (matchRecord brings it up to date)
                std::uint64_t geometryVersion = 0;
                omw::wg::keep::Names names; // finding 1321: its shaders and index lists, asked when the epoch moved
                const void* vsId = nullptr;
                const void* fsId = nullptr;
                bool clip = false;
                Module* vs = nullptr;
                Module* fs = nullptr;
                Program* prog = nullptr;
                // the pass it was recorded in: formats and conventions (what the pipeline key took)
                std::array<TexFormat, 4> colors{};
                std::uint8_t colorCount = 0, opaqueAlpha = 0, samples = 1;
                TexFormat depth = TexFormat::Undefined;
                bool reversedZ = false, flipY = false;
                GlDrawState gl;
                std::uint32_t reads = 0;
                bool usesConstant = false, usesInstance = false;
                std::uint8_t primCount = 0;
                std::array<Prim, 4> prims;
            };
            std::array<DrawRecord, 2> records;
            std::uint8_t nextRecord = 0;
            SeenPasses seen; // finding 827: the kinds of pass it was drawn in
        };
        // OT3-983: scratch for the per-draw paths (capacity kept across draws).
        GeometryLayout scratchLayout;
        std::vector<std::uint8_t> scratchVertexBytes, scratchDrawBytes, scratchInstanceBytes;
        std::vector<std::uint8_t> scratchKeyBytes;
        PipelineKey scratchKey;
        // OT3-983 (5e0d6f72 follow-up): the previous primitive's pipeline by its key bytes.
        omw::wg::perf::LastBytesMemo<WGPURenderPipeline> lastPipeline;
        // OT3-983: the modules and program of the previous draw (a run of one material skips the
        // three cache lookups); cleared by forgetObject.
        struct ProgramMemo
        {
            const void* vsId = nullptr;
            const void* fsId = nullptr;
            bool clip = false;
            Module* vs = nullptr;
            Module* fs = nullptr;
            Program* prog = nullptr;
        } programMemo;
        bool clipLogged[4] = {};
        // OT3-1029 (round 8): moved by every forgetObject (VertexBuf::DrawRecord: a module, program
        // or index list it names may be gone).
        std::uint64_t recordEpoch = 1;
        // Finding 1321: which objects moved the epochs (recordEpoch, bindGroupEpoch, texGen): beside each of their
        // increments. ?wgkeepnames=0: any of them refuses every record, as before.
        omw::wg::keep::Moved moved;
        // OT3-2587: who draws beside the old path from the same textures and buffers, told at the same places by name
        // (wgpu_scene_gen.hpp). Null in every session without ?wgen=1.
        GenAccess::Listener* genListener = nullptr;
        struct Gen;
        std::unique_ptr<GenAccess> gen;
        void textureMoved(const void* id)
        {
            moved.one(id);
            if (genListener)
                genListener->textureGone(id);
        }
        // In a function: clang takes no EM_ASM in a member's own initialiser (the early bake of 2026-12-23 stopped here).
        static bool keepNamesWanted()
        {
            return EM_ASM_INT({
                return typeof location !== "undefined" && (new RegExp("[?&]wgkeepnames=0(&|#|$)")).test(location.search) ? 0 : 1;
            }) != 0;
        }
        const bool keepNames = keepNamesWanted();
        bool recordHolds(const VertexBuf::DrawRecord& r) const
        {
            if (r.epoch == recordEpoch)
                return true;
            if (!keepNames || !moved.holds(r.names))
                return false;
            r.epoch = recordEpoch;
            return true;
        }
        // A bind group holds what its sources bound as then, so a source that binds as another texture now has moved.
        bool keptHolds(KeptDraw& k)
        {
            if (k.epoch == recordEpoch && k.bindGroupEpoch == bindGroupEpoch && k.texGen == texGen)
                return true;
            if (!keepNames || !moved.holds(k.names))
                return false;
            k.epoch = recordEpoch;
            k.bindGroupEpoch = bindGroupEpoch;
            k.texGen = texGen;
            ++perf.keptHeld;
            return true;
        }
        // OT3-1029 (round 11): the KeptDraw the draw in progress fills (Scene::draw with DrawSource::record),
        // and whether something of it cannot be kept (then it is left invalid).
        KeptDraw* recording = nullptr;
        bool recordFail = false;
        omw::wg::perf::Unkept recordWhy = omw::wg::perf::Unkept::State; // OT3-2277
        // OT3-1874: a uniform drawn states leave out stops every draw that reads it from being kept: named once
        // each, as a frame member named here (binding 4, in every program) costs the whole frame.
        std::vector<std::uint32_t> unkeepable;
        void noteUnkeepable(std::uint32_t id, const std::string& name)
        {
            recordWhy = omw::wg::perf::Unkept::Unset;
            if (unkeepable.size() >= 32 || std::find(unkeepable.begin(), unkeepable.end(), id) != unkeepable.end())
                return;
            unkeepable.push_back(id);
            std::printf("[gpu] draws not kept: no value for %s in the state (an earlier draw's is read)\n", name.c_str());
        }
        std::vector<std::uint32_t> keptOffsets;
        std::vector<std::uintptr_t> keptKey;

        std::string wgslRoot = kWgslRoot;
        // OT3-983: dense ids of every reflected uniform and sampler name (DrawInputs::uniformId).
        omw::wg::perf::NameTable names;
        // (OT3-982: missing-texture lines are printed once per (name id, unit, bound source) through
        // missKinds below, which also caches the miss's kind.)
        std::vector<std::uint8_t> blockScratch;
        // OT3-1029 (round 9): the frame's uniform block slices by their members' idents (wg_perf.hpp
        // BlockSliceCache), the block layouts by signature (BlockPlan::layoutId), and the asks of a
        // block to write once the frame's slices were looked at.
        omw::wg::perf::BlockSliceCache blockSlices;
        std::unordered_map<std::string, std::uint32_t> blockLayoutIds;
        std::vector<std::uint32_t> scratchPending;
        // OT3-1029 (round 9): the block plans with draws whose unused names are not counted yet, and the
        // texture groups (program, group: TextureGroupPlan lives in a vector that may grow) with notes.
        std::vector<BlockPlan*> unusedPlans;
        std::vector<std::pair<const Program*, std::uint32_t>> notedGroups;
        // OT3-983: what the open render pass has bound (set* calls with exactly that are skipped).
        // Reset for every new pass encoder and whenever a bindable object is released (a new one
        // may reuse its address).
        omw::wg::perf::EncoderStateCache encState;
        // OT3-1017: the calls EncoderStateCache lets through to the scene pass (`pass`), recorded
        // and replayed into it by one JS call (omw_wg_pass_replay_js, flushPass) instead of one
        // emdawnwebgpu crossing each. Every call on `pass` goes through the pass* methods below, so
        // the order is the direct path's. passBatching: -1 not read yet (beginFrame reads the
        // setting), 0 off (each call direct: ?wgbatch=0, __omwWgpuBatch = false, or a failed
        // replay), 1 on.
        omw::wg::perf::PassCommands passCmds;
        int passBatching = -1;
        // OT3-1514 (BR1): bindResources' same-state fast path: -1 not read yet (beginFrame), 0 off
        // (?wgfastbind=0, __omwWgpuFastBind = false), 1 on; and what the last full bind of the scene pass bound.
        int fastBind = -1;
        omw::wg::perf::LastBind lastBind;
        // Finding 827's off switch: -1 not read yet (beginFrame), 0 off (?wgappear=0, __omwWgpuAppear = false: the
        // first new pipelines of a frame are made on the spot, whatever they are for), 1 on.
        int appearLate = -1;
        // OT3-983: views of textures released since the last bind: bind groups naming them are
        // purged once before the next lookup (a texture's release no longer drops every bind group).
        std::unordered_set<std::uintptr_t> releasedViews;
        std::vector<std::uint32_t> scratchOffsets;
        std::vector<WGPUBindGroupEntry> scratchEntries;
        std::vector<std::uintptr_t> scratchBindKey;
        // OT3-1023: moves on whenever a bind group is released (Program::GroupMemo goes stale).
        std::uint64_t bindGroupEpoch = 1;
        // OT3-1029 (round 7): moves on whenever what a texture source binds as may have changed: a
        // WebGPU texture created or released for a source, a shadow cascade slot assigned or
        // forgotten, a cascade array created or retired (Program::TextureGroupPlan's memo goes stale).
        std::uint64_t texGen = 1;
        // OT3-1029 (round 7): while a texture group is resolved the slow way, the texture misses it
        // counts (noteMiss), so a TextureBindMemo hit counts the same (kind << 32 | name id).
        std::vector<std::uint64_t>* noteRecord = nullptr;

        std::map<std::pair<const void*, bool>, std::shared_ptr<Module>> moduleByShader;
        // OT3-1801: the nearest-key fallback (scene_logic FallbackIndex, wgsl/out/fallback.idx), loaded on the
        // first lookup; fallbackSet is the global define set of the latest indexed hit (the session's globals).
        FallbackIndex fallbackIdx;
        bool fallbackLoaded = false;
        int fallbackSet = -1;
        std::map<std::tuple<const void*, const void*, bool>, std::pair<std::shared_ptr<Module>, std::shared_ptr<Module>>> fallbackByPair;
        std::unordered_map<std::string, std::shared_ptr<Module>> moduleByPath;
        std::set<std::string> missingLogged;
        std::map<std::pair<const Module*, const Module*>, std::unique_ptr<Program>> programs;
        // By the hash of PipelineKey::encode(); each entry keeps the encoding (OT3-983: one encode
        // per primitive, compared as bytes, instead of hash() + operator== encoding both sides).
        struct PipelineSlot
        {
            std::vector<std::uint8_t> key;
            WGPURenderPipeline pipeline = nullptr; // null: createRenderPipelineAsync in flight or refused (OT3-1789)
            bool noted = false; // OT3-1836: a draw of this session is in the prewarm list
            bool failed = false; // the async creation was refused (OT3-2084): the next draw makes it
            PipelineWait wait; // finding 830: an answer that never comes
            PipelineSlot(std::vector<std::uint8_t> k, WGPURenderPipeline p, bool n)
                : key(std::move(k))
                , pipeline(p)
                , noted(n)
            {
            }
        };
        std::unordered_map<std::uint64_t, std::vector<PipelineSlot>> pipelines;
        std::unordered_map<std::vector<std::uintptr_t>, WGPUBindGroup, VecHash> bindGroups;
        std::unordered_map<const void*, Tex> textures;
        std::unordered_map<std::uint32_t, WGPUSampler> samplers;
        struct SamplerMemo
        {
            std::uint32_t key = 0;
            WGPUSampler sampler = nullptr;
        };
        SamplerMemo samplerMemo[8]; // OT3-1023: samplerFor's last keys
        std::uint32_t samplerMemoNext = 0;
        std::unordered_map<const void*, VertexBuf> vertexBuffers;
        std::unordered_map<const void*, IndexBuf> indexBuffers;
        std::unordered_map<const void*, OwnedDepth> ownedDepth;
        std::vector<std::uint8_t> scratch;
        std::vector<std::uint32_t> scratchIndices;

        // OT3-967: the uniform and streamed-vertex rings, each a chain of buffers (RingAllocator):
        // a full buffer chains another mid-frame instead of skipping the draw, and the next frame
        // starts from one consolidated buffer, so a steady frame creates none. The uniform ring's
        // 256-byte alignment is minUniformBufferOffsetAlignment (every dynamic offset); 4 MiB is
        // what a retail exterior needed (17eabffd s988: 1 MiB overflowed on the first world frame).
        struct GpuRing
        {
            RingAllocator alloc;
            WGPUBufferUsage usage;
            const char* name;
            const char* label;
            std::vector<WGPUBuffer> buffers;
            std::vector<std::vector<std::uint8_t>> mirrors;
        };
        GpuRing uniformRing{ RingAllocator(4u << 20, 256, 16u << 20, 64u << 20), WGPUBufferUsage_Uniform, "uniform",
            "omw-uniform-ring", {}, {} };
        GpuRing vertexRing{ RingAllocator(4u << 20, 16, 64u << 20, 128u << 20),
            WGPUBufferUsage_Vertex | WGPUBufferUsage_Index, "vertex", "omw-vertex-ring", {}, {} };

        WGPUBuffer constantAttrib = nullptr; // vec4(0, 0, 0, 1)

        // OT3-1020: the geometry arenas (wg_arena.hpp). Static geometry and index lists are
        // sub-allocated in one buffer per kind, so a pass binds each once and a draw names its data
        // by firstIndex/baseVertex instead of a setVertexBuffer and a setIndexBuffer of its own.
        // Each starts at `initial` and doubles up to `max` (256 MiB, or the device's maxBufferSize when
        // that is smaller: beginFrame, OT3-1821);
        // a geometry they cannot hold keeps a buffer of its own. arenaMode: -1 not read yet
        // (beginFrame reads the setting), 0 off (?wgarena=0, __omwWgpuArena = false: every geometry
        // and primitive set has a buffer of its own, as before), 1 on.
        struct GpuArena
        {
            omw::wg::arena::ArenaAllocator alloc;
            WGPUBuffer buffer = nullptr;
            WGPUBufferUsage usage;
            const char* name;
            const char* label;
            std::uint64_t initial, max;
            // Buffers a growth replaced: draws recorded before it still name them; released after
            // the frame's submit.
            std::vector<WGPUBuffer> retired;
        };
        GpuArena vertexArena{ {}, nullptr, WGPUBufferUsage_Vertex, "vertex", "omw-vertex-arena", 16u << 20, 256u << 20, {} };
        GpuArena index16Arena{ {}, nullptr, WGPUBufferUsage_Index, "uint16 index", "omw-index16-arena", 4u << 20, 256u << 20, {} };
        GpuArena index32Arena{ {}, nullptr, WGPUBufferUsage_Index, "uint32 index", "omw-index32-arena", 1u << 20, 256u << 20, {} };
        int arenaMode = -1;
        GpuArena& indexArena(IndexFormat f) { return f == IndexFormat::Uint32 ? index32Arena : index16Arena; }
        std::map<std::pair<TextureDim, TextureSample>, Tex> defaults;
        const Tex* defaultFast[4][5] = {}; // OT3-1023: defaults' nodes by (dim, sample)
        std::map<TextureDim, Tex> glIncompleteTextures; // OT3-1012: what WebGL2 reads from an incomplete texture

        // frame state
        bool frameOpen = false;
        WGPUCommandEncoder encoder = nullptr;
        // Finding 824 (wg_split.hpp): the frame's pieces recorded so far, sent by endFrame before the last one.
        omw::wg::split::Cutter cutter;
        std::vector<WGPUCommandBuffer> pieces;
        std::array<const char*, omw::wg::lost::Trail::kPieces> pieceNames{};

        // Before a pass, with none open: `next` says what it draws.
        void cutPiece(const char* next)
        {
            if (stats.passes == 0)
                pieceNames[0] = next;
            if (!cutter.cut(stats.draws, stats.passes))
                return;
            pieces.push_back(wgpuCommandEncoderFinish(encoder, nullptr));
            wgpuCommandEncoderRelease(encoder);
            encoder = wgpuDeviceCreateCommandEncoder(omw::wg::device(), nullptr);
            pieceNames[pieces.size()] = next;
        }
        WGPURenderPassEncoder pass = nullptr;
        WGPUTexture surfaceTexture = nullptr;
        WGPUTextureView surfaceView = nullptr;
        std::uint32_t surfaceWidth = 0, surfaceHeight = 0;
        std::array<TexFormat, 4> passColor{};
        std::uint8_t passOpaqueAlpha = 0; // OT3-959: bit i = colour attachment i is held at alpha 1
        std::uint8_t passColorCount = 0;
        TexFormat passDepth = TexFormat::Undefined;
        PassConvention passConv;
        PassTarget lastTarget; // to reopen a pass after a compute dispatch
        // OT3-963: the camera pass an inner pass (beginInnerPass) suspended, reopened by endInnerPass.
        struct InnerPass
        {
            bool open = false;
            InnerPassResume resume;
            PassTarget camera; // lastTarget when the inner pass began
            std::vector<const TextureSource*> pendingReads; // the camera's WG12 reads, kept for its real end
            const void* pendingReadsPass = nullptr;
        } inner;
        // WG12 (OT3-254): render textures of the open pass a reader waits for (readAfterPass).
        std::vector<const TextureSource*> pendingReads;
        const void* pendingReadsPass = nullptr;
        void flushReads()
        {
            for (const TextureSource* src : pendingReads)
            {
                if (!src || !omw::wg::readback::textureReadWanted(src->id))
                    continue;
                if (const Tex* tex = textureFor(src))
                    omw::wg::readback::encodeTexture(encoder, src->id, tex->texture, static_cast<int>(tex->width),
                        static_cast<int>(tex->height), toWgpu(tex->format));
            }
            pendingReads.clear();
            pendingReadsPass = nullptr;
        }
        bool passClip = false;
        float passViewport[4] = { 0, 0, 0, 0 }; // x, y, w, h as set (WG7: restored after a depth range)

        // WG7 (OT3-249): the sun's occlusion queries. One query set for every scene pass of a frame
        // (indices from `occlusion`), resolved once per frame into a MapRead buffer per readback
        // slot; the mapAsync callback tallies the cells into `occlusionResults`.
        static constexpr std::uint32_t kOcclusionQueries = 128;
        static constexpr std::size_t kOcclusionSlots = 3;
        OcclusionBook occlusion{ kOcclusionQueries, kOcclusionSlots };
        WGPUQuerySet occlusionSet = nullptr;
        bool occlusionUnavailable = false;
        WGPUBuffer occlusionResolve = nullptr;
        WGPUBuffer occlusionRead[kOcclusionSlots] = {};

        // OT3-1893: the GPU's time per frame (wg_gputime.hpp): one frame every half second is timed.
        enum class GpuTiming
        {
            Unset,
            Off, // ?gputime=0
            Queries, // timestamp-query
            Estimate, // the device has no timestamps
        };
        GpuTiming gpuTiming = GpuTiming::Unset;
        omw::wg::gputime::Sampler gpuTime;
        omw::wg::gputime::Window gpuWindow;
        double gpuWindowStart = 0.0, gpuSubmitMs = 0.0;
        bool gpuDonePending = false;
        WGPUQuerySet timeSet = nullptr;
        WGPUBuffer timeResolve = nullptr, timeRead = nullptr;
        WGPUPassTimestampWrites timeWrites = {};
        static constexpr std::uint32_t kTimeQueries = 2 * omw::wg::gputime::Sampler::kMaxPasses;
        std::vector<OcclusionResult> occlusionResults;
        bool passQueries = false; // the open pass carries occlusionSet
        std::uint8_t passSamples = 1; // pipelines' multisample count (the post scene pass may be 4)

        // WG10 (OT3-252): post-processing targets (wg_post.cpp) and their bindable stand-ins.
        static constexpr int kPostSlots = 7; // UnitSource::SceneColour .. ::Neutral
        omw::wg::post::PostTargets post;
        PostSceneConfig postCfg;
        // OT3-1822 (W5): the caps after a render target the GPU could not make (wg_rtguard.hpp).
        omw::wg::rtguard::Caps rtCaps;
        bool rtReady = false; // the guard knows this scene
        TexFormat postFormat = TexFormat::Undefined; // the scene colour's, for ensurePostWork
        bool postStale = false; // the post targets are made again although the config is the same
        bool passMuted = false; // a cascade pass with shadows off: cleared to lit, never drawn into
        bool postScenePass = false;      // the open pass is the scene camera's, on the post targets
        bool postSceneThisFrame = false;
        bool postDepthResolved = false;
        TextureSource postSrc[kPostSlots];
        Tex postTex[kPostSlots]; // views onto post's textures (not owned), or the neutral (owned)
        // OT3-984: post.opaqueDepth (GL's Tex_OpaqueDepth) as a bindable source; a view, not owned.
        TextureSource opaqueSrc;
        Tex opaqueTex;
        std::map<const Module*, WGPUComputePipeline> computePipelines;
        std::uint64_t frameNumber = 0;
        std::uint64_t firstFrame = 0;
        bool presentedOnce = false;

        FrameStats stats, last;
        PipelineStats pipelineStats;
        // OT3-983: the per-frame cost breakdown ("[gpu] perf" every 5 s, globalThis.__omwWgpuPerf).
        omw::wg::perf::FramePerf perf;
        omw::wg::perf::PerfWindow perfWindow{ 5000.0 };
        // OT3-1793: the [telemetry] health fields, window sums (missModules= missTextures= ... texSkipped=).
        HealthWindow health;
        double frameStartMs = 0;
        // OT3-1023: which Scene::draw calls are timed (drawMs, gatherMs, bindMs).
        omw::wg::perf::DrawTimeSampler drawTimes;
        // OT3-1503: -1 not read yet; beginFrame reads ?wgperf / __omwWgpuPerfTimers once.
        int drawTimers = -1;
        std::uint64_t glSkippedSeen = 0; // OT3-983: omw::wg::hiddenGlSkippedCalls() at the last frame end
        std::uint64_t keptSeen = 0; // OT3-1025: omw::wg::perf::gUniformAnswersKept at the last frame end
        std::uint64_t leavesSeen = 0; // OT3-1029: omw::wg::perf::gFastLeaves at the last frame end
        std::uint64_t appliedSeen = 0; // OT3-1029 (round 8): omw::wg::perf::gAppliedAnswers at the last frame end
        std::uint64_t sameGraphSeen = 0, sameMeshSeen = 0; // OT3-1029 (round 9): gSameGraphLeaves, gSameMeshLeaves
        std::array<std::uint64_t, 8> keepMissesSeen{}; // OT3-1029 (round 11): gKeepMisses
        std::uint64_t keepRecordsSeen = 0; // and gKeepRecords
        omw::wg::perf::UnkeptCounts unkeptSeen{}; // OT3-2277: gUnkept at the last perf line
        std::uint64_t osgFindsSeen = 0; // OT3-983 (5e0d6f72 follow-up): omw::wg::perf::gOsgFinds then
        // Increments at every beginFrame (a second scene frame with the same OSG frame number too).
        std::uint64_t frameSerial = 0;
        double lastLogTime = 0;
        CountersLogGate countersLog; // OT3-1841: when the '[gpu] frame N:' line is due
        // OT3-248 diagnosis: ?wgdump=1 logs the first draws of frame 600 (modules, constant-filled
        // vertex inputs, every texture binding, the lighting/material/fog uniforms), once.
        int dumpWanted = -1; // -1 unknown, 0 no, 1 yes
        std::uint32_t dumpedDraws = 0;
        bool dumping() const { return dumpWanted == 1 && frameNumber >= firstFrame + 600 && dumpedDraws < 64; }
        std::uint64_t framesWithoutCreation = 0;
        std::uint64_t createdAtFrameStart = 0;
        std::uint64_t waitingAtFrameStart = 0; // finding 829
        bool pictureWaiting = false;

        void logOnce(const std::string& key, const std::string& line)
        {
            if (missingLogged.insert(key).second)
                std::printf("%s\n", line.c_str());
        }

        // ---- OT3-1792: loading-screen pipeline prewarm ----------------------------------------
        // Recorded: every pipeline this session drew with, over the list it started from (PrewarmList:
        // capped, least recently seen out first), saved to localStorage under the hash of the baked WGSL
        // (OT3-1836: a new engine with the same shaders keeps it).
        PrewarmList prewarmKept;
        std::string prewarmKey;
        bool prewarmDirty = false, prewarmLoaded = false;
        double prewarmSavedAt = 0;
        std::vector<PrewarmEntry> prewarmList; // to start at boot, most recently seen first
        bool shippedRead = false; // finding 830: the page's answer about the shipped list is in

        void recordPipeline(const Program& prog, const std::vector<std::uint8_t>& bytes)
        {
            if (prog.vs && prog.fs && prewarmKept.use(prog.vs->path, prog.fs->path, bytes))
                prewarmDirty = true;
        }

        void prewarmSave(double now)
        {
            if (!prewarmDirty || !prewarmLoaded || now - prewarmSavedAt < 2000.0)
                return;
            prewarmDirty = false;
            prewarmSavedAt = now;
            const std::string text = prewarmKept.text();
            // The lists of other shaders go first: each engine build used to leave one behind for good.
            // clang-format off
            EM_ASM({
                try {
                    var mine = UTF8ToString($0);
                    var prefix = UTF8ToString($1);
                    for (var i = localStorage.length - 1; i >= 0; i--) {
                        var k = localStorage.key(i);
                        if (k && k !== mine && k.indexOf(prefix) === 0) localStorage.removeItem(k);
                    }
                    localStorage.setItem(mine, UTF8ToString($2));
                } catch (e) {}
            }, prewarmKey.c_str(), kPrewarmStoragePrefix, text.c_str());
            // clang-format on
        }

        // Finding 830: the shipped list goes behind this browser's own (shippedPrewarm), once the page has it. The page
        // fetches it beside the engine; until it is here nothing waits for it.
        void shippedTick(PrewarmState& st)
        {
            // clang-format off
            char* raw = static_cast<char*>(EM_ASM_PTR({
                var l = globalThis.__omwGpuList;
                if (l && l.state === "loading") return 0;
                var t = "";
                if (l && l.state === "here") { t = l.variant + "\n" + l.text; l.state = "taken"; l.text = ""; }
                return stringToNewUTF8(t);
            }));
            // clang-format on
            if (!raw)
                return;
            shippedRead = true;
            const std::string text = raw;
            std::free(raw);
            const std::size_t eol = text.find('\n');
            if (eol == std::string::npos)
                return;
            const std::string variant = text.substr(0, eol);
            const std::vector<PrewarmEntry> more = shippedPrewarm(text.substr(eol + 1), variant,
                omw::wg::hasFeature(WGPUFeatureName_ClipDistances), prewarmKept.entries(),
                kPrewarmMaxEntries - std::min(kPrewarmMaxEntries, prewarmList.size()));
            std::printf("[gpu] prewarm: %zu shipped pipelines for %s\n", more.size(), variant.c_str());
            if (more.empty())
                return;
            st.inFlight = prewarmInFlightFor(variant);
            st.add(more.size(), prewarmList.empty() ? kShippedHold : 0, fallbackSet >= 0);
            prewarmList.insert(prewarmList.end(), more.begin(), more.end());
            shippedState("running");
        }

        // The page keeps a mark while the shipped list is being made (index.html omwGpuListStart): a card that is lost or
        // a tab that dies meanwhile does not get it again.
        static void shippedState(const char* state)
        {
            EM_ASM({ var l = globalThis.__omwGpuList; if (l && l.on) l.on(UTF8ToString($0)); }, state);
        }

        // Finding 830: an entry the device refuses is skipped. Without a scope of its own the error would reach the page,
        // which sends the tab to WebGL2 for a shader or a pipeline that cannot be made (index.html omwGpuErrorFatal).
        static void onPrewarmScope(
            WGPUPopErrorScopeStatus status, WGPUErrorType type, WGPUStringView message, void* self, void*)
        {
            if (status == WGPUPopErrorScopeStatus_Success && type != WGPUErrorType_NoError)
                static_cast<Impl*>(self)->logOnce("prewarm-refused",
                    "[gpu] prewarm: refused, left to the draws: " + std::string(message.data ? message.data : "",
                        message.data ? (message.length == WGPU_STRLEN ? std::strlen(message.data) : message.length) : 0));
        }

        // Once per frame: the first call reads the recorded list and starts the prewarm; each call
        // tops up the async creations (at most kPrewarmInFlight in flight).
        void prewarmTick()
        {
            PrewarmState& st = prewarmState();
            if (!prewarmLoaded)
            {
                prewarmLoaded = true;
                // clang-format off
                char* ver = static_cast<char*>(EM_ASM_PTR({ return stringToNewUTF8(String(globalThis.__ENGINE_VER || "")); }));
                std::string stamp;
                readFile(wgslRoot + "/content.hash", stamp); // wgsl-bake.mjs
                prewarmKey = prewarmStorageKey(stamp, ver ? ver : "");
                std::free(ver);
                char* raw = static_cast<char*>(EM_ASM_PTR({
                    var t = "";
                    try {
                        if (!/[?&]wgprewarm=0(&|$)/.test(location.search))
                            t = localStorage.getItem(UTF8ToString($0)) || "";
                    } catch (e) {}
                    return stringToNewUTF8(t);
                }, prewarmKey.c_str()));
                // clang-format on
                prewarmKept.load(raw ? raw : "");
                std::free(raw);
                prewarmList = prewarmKept.entries();
                if (!prewarmList.empty())
                {
                    st.begin(prewarmList.size());
                    std::printf("[gpu] prewarm: %zu recorded pipelines\n", prewarmList.size());
                }
            }
            if (!shippedRead)
                shippedTick(st);
            const std::size_t now = st.toStart(pipelineStats.asyncPending, fallbackSet >= 0);
            if (now > 0)
                wgpuDevicePushErrorScope(omw::wg::device(), WGPUErrorFilter_Validation);
            for (std::size_t n = now; n > 0; --n)
            {
                const PrewarmEntry& e = prewarmList[st.started];
                PipelineKey key;
                const std::uint64_t h = omw::wg::perf::wordHash(e.key.data(), e.key.size());
                auto& bucket = pipelines[h];
                bool have = false;
                for (const PipelineSlot& slot : bucket)
                    have = have || slot.key == e.key;
                const auto vs = have ? nullptr : loadModule(e.vertexPath);
                const auto fs = have ? nullptr : loadModule(e.fragmentPath);
                if (have || !vs || !fs || !decodePipelineKey(e.key.data(), e.key.size(), key))
                {
                    st.onSkipped();
                    continue;
                }
                const Program* prog = programFor(vs, fs);
                if (!prog || !prog->layout)
                {
                    st.onSkipped();
                    continue;
                }
                bucket.emplace_back(e.key, nullptr, false);
                st.onStarted();
                withDescriptor(key, *prog,
                    [&](const WGPURenderPipelineDescriptor& d) { startAsync(h, e.key, d, *prog, true); });
            }
            if (now > 0)
            {
                WGPUPopErrorScopeCallbackInfo cb = WGPU_POP_ERROR_SCOPE_CALLBACK_INFO_INIT;
                cb.mode = WGPUCallbackMode_AllowSpontaneous;
                cb.callback = onPrewarmScope;
                cb.userdata1 = this;
                wgpuDevicePopErrorScope(omw::wg::device(), cb);
            }
            if (shippedRead && st.phase == PrewarmState::Ready && !prewarmList.empty())
            {
                shippedState("done");
                std::printf("[gpu] prewarm: ready (%zu of %zu landed, %zu failed)\n", st.done - st.failed, st.total,
                    st.failed);
                prewarmList.clear();
            }
        }

        // ---- buffers ----------------------------------------------------------------------
        WGPUBuffer createBuffer(std::uint64_t size, WGPUBufferUsage usage, const char* label)
        {
            WGPUBufferDescriptor d = {};
            d.label = sv(label);
            d.size = alignUp64(std::max<std::uint64_t>(size, 4), 4);
            d.usage = usage | WGPUBufferUsage_CopyDst;
            return wgpuDeviceCreateBuffer(omw::wg::device(), &d);
        }

        void writeBuffer(WGPUBuffer b, std::uint64_t offset, const void* data, std::uint64_t size)
        {
            // writeBuffer sizes must be multiples of 4; pad through scratch when needed.
            ++perf.writeBuffers;
            perf.writeBufferBytes += alignUp64(size, 4);
            if (size % 4 == 0)
            {
                wgpuQueueWriteBuffer(omw::wg::queue(), b, offset, data, size);
                return;
            }
            std::vector<std::uint8_t> padded(alignUp64(size, 4), 0);
            std::memcpy(padded.data(), data, size);
            wgpuQueueWriteBuffer(omw::wg::queue(), b, offset, padded.data(), padded.size());
        }

        void ensureOcclusion()
        {
            if (occlusionSet || occlusionUnavailable)
                return;
            WGPUQuerySetDescriptor qd = {};
            qd.label = sv("omw-occlusion");
            qd.type = WGPUQueryType_Occlusion;
            qd.count = kOcclusionQueries;
            occlusionSet = wgpuDeviceCreateQuerySet(omw::wg::device(), &qd);
            occlusionResolve = createBuffer(
                std::uint64_t(kOcclusionQueries) * 8, WGPUBufferUsage_QueryResolve | WGPUBufferUsage_CopySrc, "omw-occlusion-resolve");
            for (WGPUBuffer& b : occlusionRead)
                b = createBuffer(std::uint64_t(kOcclusionQueries) * 8, WGPUBufferUsage_MapRead, "omw-occlusion-read");
            if (!occlusionSet || !occlusionResolve)
            {
                occlusionUnavailable = true;
                std::printf("[gpu] occlusion queries unavailable: no sun flash or glare\n");
                return;
            }
            std::printf("[gpu] occlusion queries: %u per frame, %zu readback slots (sun flash and glare)\n",
                kOcclusionQueries, kOcclusionSlots);
        }

        void beginGpuTiming()
        {
            const double now = emscripten_get_now();
            if (gpuTiming == GpuTiming::Unset)
            {
                gpuWindowStart = now;
                const bool off = EM_ASM_INT({ return /[?&]gputime=0(&|#|$)/.test(location.search) ? 1 : 0; }) != 0;
                gpuTiming = off ? GpuTiming::Off : GpuTiming::Estimate;
                if (!off && omw::wg::hasFeature(WGPUFeatureName_TimestampQuery))
                {
                    WGPUQuerySetDescriptor qd = {};
                    qd.label = sv("omw-gpu-time");
                    qd.type = WGPUQueryType_Timestamp;
                    qd.count = kTimeQueries;
                    timeSet = wgpuDeviceCreateQuerySet(omw::wg::device(), &qd);
                    timeResolve = createBuffer(std::uint64_t(kTimeQueries) * 8,
                        WGPUBufferUsage_QueryResolve | WGPUBufferUsage_CopySrc, "omw-gpu-time-resolve");
                    timeRead = createBuffer(std::uint64_t(kTimeQueries) * 8, WGPUBufferUsage_MapRead, "omw-gpu-time-read");
                    if (timeSet && timeResolve && timeRead)
                        gpuTiming = GpuTiming::Queries;
                }
                std::printf("[gpu] frame time: %s\n",
                    gpuTiming == GpuTiming::Queries ? "measured (one frame every half second; ?gputime=0 to stop)"
                        : gpuTiming == GpuTiming::Estimate ? "estimated (no timestamp-query on this device)"
                                                           : "off (?gputime=0)");
            }
            if (gpuTiming != GpuTiming::Off)
                gpuTime.beginFrame(now);
        }

        // The timestamps of the pass about to begin, or null: not timed.
        const WGPUPassTimestampWrites* timePass(omw::wg::gputime::Part part)
        {
            const int query = gpuTiming == GpuTiming::Queries ? gpuTime.pass(part) : -1;
            if (query < 0)
                return nullptr;
            timeWrites.querySet = timeSet;
            timeWrites.beginningOfPassWriteIndex = static_cast<std::uint32_t>(query);
            timeWrites.endOfPassWriteIndex = static_cast<std::uint32_t>(query) + 1;
            return &timeWrites;
        }

        // Finding 831: after the frame's submit, in one of its own and in an error scope: a submit with one bad command
        // is refused as a whole, and an error the page hears of counts towards WebGL2 (index.html omwGpuErrorTrip).
        void readGpuTime(std::uint32_t queries)
        {
            const std::uint64_t bytes = std::uint64_t(queries) * 8;
            wgpuDevicePushErrorScope(omw::wg::device(), WGPUErrorFilter_Validation);
            WGPUCommandEncoder enc = wgpuDeviceCreateCommandEncoder(omw::wg::device(), nullptr);
            wgpuCommandEncoderResolveQuerySet(enc, timeSet, 0, queries, timeResolve, 0);
            wgpuCommandEncoderCopyBufferToBuffer(enc, timeResolve, 0, timeRead, 0, bytes);
            WGPUCommandBuffer cmd = wgpuCommandEncoderFinish(enc, nullptr);
            wgpuQueueSubmit(omw::wg::queue(), 1, &cmd);
            wgpuCommandBufferRelease(cmd);
            wgpuCommandEncoderRelease(enc);
            WGPUBufferMapCallbackInfo cb = {};
            cb.mode = WGPUCallbackMode_AllowSpontaneous;
            cb.callback = onTimeMapped;
            cb.userdata1 = this;
            cb.userdata2 = reinterpret_cast<void*>(static_cast<std::uintptr_t>(bytes));
            wgpuBufferMapAsync(timeRead, WGPUMapMode_Read, 0, static_cast<std::size_t>(bytes), cb);
            WGPUPopErrorScopeCallbackInfo pop = WGPU_POP_ERROR_SCOPE_CALLBACK_INFO_INIT;
            pop.mode = WGPUCallbackMode_AllowSpontaneous;
            pop.callback = [](WGPUPopErrorScopeStatus status, WGPUErrorType type, WGPUStringView message, void* u1, void*) {
                if (status != WGPUPopErrorScopeStatus_Success || type == WGPUErrorType_NoError)
                    return;
                Impl& I = *static_cast<Impl*>(u1);
                I.gpuTiming = GpuTiming::Estimate; // no more queries; the submit-to-done estimate goes on
                I.logOnce("gpu-time-refused", "[gpu] frame time: not measured any more, refused: "
                        + std::string(message.data ? message.data : "",
                            message.data ? (message.length == WGPU_STRLEN ? std::strlen(message.data) : message.length) : 0));
            };
            pop.userdata1 = this;
            wgpuDevicePopErrorScope(omw::wg::device(), pop);
        }

        static void onTimeMapped(WGPUMapAsyncStatus status, WGPUStringView, void* u1, void* u2)
        {
            Impl& I = *static_cast<Impl*>(u1);
            const std::size_t bytes = reinterpret_cast<std::uintptr_t>(u2);
            const bool ok = status == WGPUMapAsyncStatus_Success;
            I.gpuWindow.add(I.gpuTime.mapped(
                ok ? static_cast<const std::uint64_t*>(wgpuBufferGetConstMappedRange(I.timeRead, 0, bytes)) : nullptr));
            if (ok)
                wgpuBufferUnmap(I.timeRead);
        }

        static void onOcclusionMapped(WGPUMapAsyncStatus status, WGPUStringView, void* u1, void* u2)
        {
            Impl& I = *static_cast<Impl*>(u1);
            const int slot = static_cast<int>(reinterpret_cast<std::intptr_t>(u2));
            WGPUBuffer b = I.occlusionRead[slot];
            const std::size_t bytes = std::size_t(kOcclusionQueries) * 8;
            const auto* v = status == WGPUMapAsyncStatus_Success
                ? static_cast<const std::uint64_t*>(wgpuBufferGetConstMappedRange(b, 0, bytes))
                : nullptr;
            std::vector<OcclusionResult> r = I.occlusion.mapped(slot, v, kOcclusionQueries, v != nullptr);
            if (status == WGPUMapAsyncStatus_Success)
                wgpuBufferUnmap(b);
            else
                I.logOnce("occlusion:map", "[gpu] occlusion readback failed status=" + std::to_string(static_cast<int>(status)));
            I.occlusionResults.insert(I.occlusionResults.end(), r.begin(), r.end());
        }

        // OT3-967: creates the buffer (and CPU mirror) of every chunk the ring has and this side
        // does not yet: chunk 0 at the first frame, a chained chunk right after the alloc that
        // added it (before its slice is written or bound).
        void syncRing(GpuRing& r)
        {
            while (r.buffers.size() < r.alloc.chunkCount())
            {
                const std::size_t i = r.buffers.size();
                const std::uint64_t cap = r.alloc.chunkCapacity(i);
                r.buffers.push_back(createBuffer(cap, r.usage, r.label));
                r.mirrors.emplace_back(cap, 0);
                if (i > 0)
                    std::printf("[gpu] %s ring full: chained buffer %llu (%llu bytes, %llu in all) mid-frame%s\n",
                        r.name, static_cast<unsigned long long>(i), static_cast<unsigned long long>(cap),
                        static_cast<unsigned long long>(r.alloc.capacity()),
                        pipelineStats.warm ? " after warm-up" : "");
            }
        }

        // Frame start: rewinds the ring; after a frame that chained, its buffers are replaced by
        // the one consolidated buffer (a uniform ring's bind groups name the old ones: dropped).
        void beginRingFrame(GpuRing& r, bool bindGroupsNameIt)
        {
            if (r.alloc.beginFrame() && !r.buffers.empty())
            {
                flushPass(); // OT3-1017: (none at a frame start) a recorded call may name one
                for (WGPUBuffer b : r.buffers)
                    bufGraveyard.drop(b, frameOpen);
                r.buffers.clear();
                r.mirrors.clear();
                if (bindGroupsNameIt)
                    dropBindGroups();
                std::printf("[gpu] %s ring grown to %llu bytes (one buffer)%s\n", r.name,
                    static_cast<unsigned long long>(r.alloc.capacity()), pipelineStats.warm ? " after warm-up" : "");
            }
            syncRing(r);
        }

        // A slice of the ring; only a slice past the cap fails (the caller skips that draw).
        std::optional<RingSlice> ringAlloc(GpuRing& r, std::uint64_t size)
        {
            const std::optional<RingSlice> s = r.alloc.alloc(size);
            if (s)
                syncRing(r);
            else
                logOnce(std::string("ringcap:") + r.name,
                    std::string("[gpu] ") + r.name + " ring at its cap (" + std::to_string(r.alloc.capacity())
                        + " bytes in " + std::to_string(r.alloc.chunkCount()) + " buffers): draws skipped");
            return s;
        }

        // Frame end: one writeBuffer per chunk this frame wrote, before the submit that reads it.
        void uploadRing(GpuRing& r)
        {
            for (std::size_t i = 0; i < r.buffers.size(); ++i)
                if (const std::uint64_t used = r.alloc.chunkUsed(i))
                    writeBuffer(r.buffers[i], 0, r.mirrors[i].data(), alignUp64(used, 4));
        }

        void ensureRings()
        {
            beginRingFrame(uniformRing, true);
            beginRingFrame(vertexRing, false);
            if (!constantAttrib)
            {
                const float c[4] = { 0.f, 0.f, 0.f, 1.f };
                constantAttrib = createBuffer(16, WGPUBufferUsage_Vertex, "omw-constant-attrib");
                writeBuffer(constantAttrib, 0, c, 16);
            }
        }

        void dropBindGroups()
        {
            flushPass(); // OT3-1017: a recorded setBindGroup may name one
            for (auto& [k, bg] : bindGroups)
                wgpuBindGroupRelease(bg);
            bindGroups.clear();
            ++bindGroupEpoch; // OT3-1023: every Program::GroupMemo is stale
            moved.all();
            releasedViews.clear();
            encState.reset();
        }

        // OT3-983: a texture is going away (forgotten, or replaced by a new version): only the bind
        // groups naming its views go, at the next bind (purgeReleasedViews). Before this every
        // release dropped every bind group, so a frame in which streaming released one texture
        // recreated all of them (thousands while walking an exterior).
        void releaseTexKeepingBindGroups(Tex& t)
        {
            if (t.view)
                releasedViews.insert(reinterpret_cast<std::uintptr_t>(t.view));
            if (t.attachView)
                releasedViews.insert(reinterpret_cast<std::uintptr_t>(t.attachView));
            releaseTex(t);
        }
        void purgeReleasedViews()
        {
            if (releasedViews.empty())
                return;
            flushPass(); // OT3-1017: a recorded setBindGroup may name a group purged here
            for (auto it = bindGroups.begin(); it != bindGroups.end();)
            {
                bool names = false;
                for (std::size_t i = 1; i < it->first.size() && !names; ++i) // [0] is the layout
                    names = releasedViews.count(it->first[i]) != 0;
                if (names)
                {
                    wgpuBindGroupRelease(it->second);
                    moved.one(it->second);
                    it = bindGroups.erase(it);
                    ++bindGroupEpoch; // OT3-1023: a Program::GroupMemo may hold it
                }
                else
                    ++it;
            }
            releasedViews.clear();
            encState.reset(); // a released group's address may come back as a new one
        }

        // Finding 1041: a buffer's GPU memory goes when it is destroyed; released only, it waited for the
        // page's garbage collector. Emptied after the frame's submit (endFrame), like texGraveyard.
        struct DestroyBuffer
        {
            void operator()(WGPUBuffer b) const
            {
                wgpuBufferDestroy(b);
                wgpuBufferRelease(b);
            }
        };
        omw::wg::Graveyard<WGPUBuffer, DestroyBuffer> bufGraveyard;

        // A vertex or index buffer the open pass may have bound is released.
        void releaseBuffer(WGPUBuffer b)
        {
            flushPass(); // OT3-1017: a recorded call may name it
            bufGraveyard.drop(b, frameOpen);
            encState.reset();
        }

        // ---- OT3-1020: geometry arenas ----------------------------------------------------------
        // `size` bytes (a multiple of 4) at a multiple of `align` in the arena, growing it when it is
        // full; nothing when the arena cannot hold them at its cap (the caller makes a buffer of the
        // geometry's own). Growth: a bigger buffer, the old contents copied into it by a copy submitted
        // at once (it runs after every writeBuffer queued so far, so their bytes are in it; later ones
        // go to the new buffer); draws recorded before still name the old buffer, released after the
        // frame's submit (retireArenas). The offsets of every range stay what they were.
        std::optional<omw::wg::arena::Range> arenaAlloc(GpuArena& a, std::uint64_t size, std::uint64_t align)
        {
            if (auto r = a.alloc.alloc(size, align))
                return r;
            const std::uint64_t cap = omw::wg::arena::grownCapacity(a.alloc.capacity(), a.alloc.used(), size, a.initial, a.max);
            if (!cap)
            {
                logOnce(std::string("arenacap:") + a.name,
                    std::string("[gpu] ") + a.name + " arena at its cap (" + std::to_string(a.alloc.capacity() >> 20)
                        + " MiB, " + std::to_string(a.alloc.used() >> 20)
                        + " MiB used): further geometry gets buffers of its own");
                return std::nullopt;
            }
            WGPUBuffer grown = createBuffer(cap, a.usage | WGPUBufferUsage_CopySrc, a.label);
            if (!grown)
                return std::nullopt;
            if (a.buffer)
            {
                WGPUCommandEncoder enc = wgpuDeviceCreateCommandEncoder(omw::wg::device(), nullptr);
                wgpuCommandEncoderCopyBufferToBuffer(enc, a.buffer, 0, grown, 0, a.alloc.capacity());
                WGPUCommandBuffer cmd = wgpuCommandEncoderFinish(enc, nullptr);
                wgpuQueueSubmit(omw::wg::queue(), 1, &cmd);
                wgpuCommandBufferRelease(cmd);
                wgpuCommandEncoderRelease(enc);
                a.retired.push_back(a.buffer);
                std::printf("[gpu] %s arena grown to %llu MiB (%llu MiB in %zu ranges)%s\n", a.name,
                    static_cast<unsigned long long>(cap >> 20), static_cast<unsigned long long>(a.alloc.used() >> 20),
                    a.alloc.allocations(), pipelineStats.warm ? " after warm-up" : "");
            }
            if (a.buffer && genListener)
                genListener->buffersMoved();
            omw::wg::lost::gTrail.made(a.label, cap); // OT3-2107
            a.buffer = grown;
            a.alloc.grow(cap);
            return a.alloc.alloc(size, align);
        }

        // After the frame's submit: ranges freed this frame are reusable, buffers a growth replaced go.
        void retireArenas()
        {
            for (GpuArena* a : { &vertexArena, &index16Arena, &index32Arena })
            {
                a->alloc.release();
                for (WGPUBuffer b : a->retired)
                    bufGraveyard.drop(b, false);
                a->retired.clear();
            }
        }

        // A cached geometry's or index list's storage goes (forgotten, re-uploaded bigger or moved):
        // an arena range is held until the frame's submit (an earlier draw of this frame may read it),
        // a buffer of its own is released as before.
        void freeVertexStorage(VertexBuf& v)
        {
            if (v.range.valid())
                vertexArena.alloc.free(v.range);
            else if (v.buffer)
                releaseBuffer(v.buffer);
            v.range = omw::wg::arena::Range();
            v.buffer = nullptr;
            v.size = 0;
        }
        void freeIndexStorage(IndexBuf& b)
        {
            if (b.range.valid())
                indexArena(b.format).alloc.free(b.range);
            else if (b.buffer)
                releaseBuffer(b.buffer);
            b.range = omw::wg::arena::Range();
            b.buffer = nullptr;
            b.size = 0;
        }
        // OT3-1029 (round 8): the record a draw of `draw` left in its geometry's VertexBuf, if one still
        // holds for it: the same modules and clip variant, the same pass formats and conventions, GL
        // state, uploaded version and primitive sets, nothing forgotten since (recordEpoch).
        bool recordPassMatches(const VertexBuf::DrawRecord& r) const
        {
            if (r.colorCount != passColorCount || r.opaqueAlpha != passOpaqueAlpha || r.samples != passSamples
                || r.depth != passDepth || r.reversedZ != passConv.reversedZ || r.flipY != passConv.flipY)
                return false;
            for (std::uint32_t i = 0; i < passColorCount; ++i)
                if (r.colors[i] != passColor[i])
                    return false;
            return true;
        }
        const VertexBuf::DrawRecord* matchRecord(const VertexBuf& v, const DrawSource& d, bool clip) const
        {
            if (v.version != d.geometryVersion || !(v.buffer || v.range.valid()))
                return nullptr; // an upload comes first
            for (const VertexBuf::DrawRecord& r : v.records)
            {
                if (!r.valid || !recordHolds(r) || r.geometryVersion != d.geometryVersion || r.vsId != d.vertex.id
                    || r.fsId != d.fragment.id || r.clip != clip || r.primCount != d.primitives.size()
                    || !recordPassMatches(r) || !sameGlState(r.gl, d.gl))
                    continue;
                bool same = true;
                for (std::size_t i = 0; i < d.primitives.size() && same; ++i)
                {
                    const PrimitiveSource& p = d.primitives[i];
                    const VertexBuf::DrawRecord::Prim& q = r.prims[i];
                    same = q.id == p.id && q.version == p.version && q.glMode == p.glMode && q.first == p.first
                        && q.count == p.count && q.instances == p.instances;
                }
                if (same)
                    return &r;
            }
            return nullptr;
        }
        // The entry a new record of `d` goes to: the one kept for the same modules, clip variant and pass
        // (a draw whose state or primitives moved replaces its own), else the older of the two.
        VertexBuf::DrawRecord& recordSlot(VertexBuf& v, const DrawSource& d, bool clip)
        {
            for (VertexBuf::DrawRecord& r : v.records)
                if (r.valid && r.vsId == d.vertex.id && r.fsId == d.fragment.id && r.clip == clip && recordPassMatches(r))
                    return r;
            VertexBuf::DrawRecord& r = v.records[v.nextRecord];
            v.nextRecord = static_cast<std::uint8_t>((v.nextRecord + 1) % v.records.size());
            return r;
        }

        // The buffer a draw binds for it: the arena's current one, or its own.
        WGPUBuffer vertexBufferOf(const VertexBuf& v) const { return v.range.valid() ? vertexArena.buffer : v.buffer; }
        WGPUBuffer indexBufferOf(const IndexBuf& b) { return b.range.valid() ? indexArena(b.format).buffer : b.buffer; }

        // ---- OT3-1017: the scene pass's encoder calls ---------------------------------------
        bool batching() const { return passBatching == 1 && pass; }

        // Replays what the open pass has recorded. Called before the pass ends, before any object
        // a recorded call names is released (its handle leaves emdawnwebgpu's table and its address
        // may come back as another object), and when the list is full.
        void flushPass()
        {
            if (passCmds.empty())
                return;
            const std::size_t calls = passCmds.commands();
            const double replayStart = emscripten_get_now(); // OT3-1020: the Blink side of the calls
            const int n = pass ? omw_wg_pass_replay_js(pass, passCmds.data(), static_cast<int>(passCmds.words())) : -2;
            perf.replayMs += emscripten_get_now() - replayStart;
            passCmds.clear();
            ++perf.passReplays;
            perf.passCommands += calls;
            if (n != static_cast<int>(calls))
            {
                passBatching = 0;
                std::printf("[gpu] pass command batching off: a replay of %zu calls returned %d "
                            "(-1 no emdawnwebgpu table, -2 no pass, -3 a call threw, -4 malformed); "
                            "direct calls from now on\n",
                    calls, n);
            }
        }
        void passSetPipeline(WGPURenderPipeline p)
        {
            if (batching())
                passCmds.setPipeline(p);
            else
                wgpuRenderPassEncoderSetPipeline(pass, p);
        }
        void passSetBindGroup(std::uint32_t g, WGPUBindGroup bg, std::size_t count, const std::uint32_t* offsets)
        {
            if (batching())
                passCmds.setBindGroup(g, bg, offsets, count);
            else
                wgpuRenderPassEncoderSetBindGroup(pass, g, bg, count, offsets);
        }
        void passSetVertexBuffer(std::uint32_t slot, WGPUBuffer b, std::uint64_t offset, std::uint64_t size)
        {
            if (batching())
                passCmds.setVertexBuffer(slot, b, offset, size);
            else
                wgpuRenderPassEncoderSetVertexBuffer(pass, slot, b, offset, size);
        }
        void passSetIndexBuffer(WGPUBuffer b, WGPUIndexFormat format, std::uint64_t offset, std::uint64_t size)
        {
            if (batching())
                passCmds.setIndexBuffer(b, static_cast<std::uint32_t>(format), offset, size);
            else
                wgpuRenderPassEncoderSetIndexBuffer(pass, b, format, offset, size);
        }
        void passDraw(std::uint32_t vertexCount, std::uint32_t instances, std::uint32_t first, std::uint32_t firstInstance)
        {
            if (batching())
                passCmds.draw(vertexCount, instances, first, firstInstance);
            else
                wgpuRenderPassEncoderDraw(pass, vertexCount, instances, first, firstInstance);
        }
        void passDrawIndexed(std::uint32_t indexCount, std::uint32_t instances, std::uint32_t firstIndex,
            std::int32_t baseVertex, std::uint32_t firstInstance)
        {
            if (batching())
                passCmds.drawIndexed(indexCount, instances, firstIndex, baseVertex, firstInstance);
            else
                wgpuRenderPassEncoderDrawIndexed(pass, indexCount, instances, firstIndex, baseVertex, firstInstance);
        }
        void passSetViewport(float x, float y, float w, float h, float minDepth, float maxDepth)
        {
            if (batching())
                passCmds.setViewport(x, y, w, h, minDepth, maxDepth);
            else
                wgpuRenderPassEncoderSetViewport(pass, x, y, w, h, minDepth, maxDepth);
        }
        void passBeginOcclusionQuery(std::uint32_t query)
        {
            if (batching())
                passCmds.beginOcclusionQuery(query);
            else
                wgpuRenderPassEncoderBeginOcclusionQuery(pass, query);
        }
        void passEndOcclusionQuery()
        {
            if (batching())
                passCmds.endOcclusionQuery();
            else
                wgpuRenderPassEncoderEndOcclusionQuery(pass);
        }

        // ---- shader modules -----------------------------------------------------------------
        // The text of a module or its .reflect, `rel` under the WGSL root: from the pack (OT3-1865), else a file of
        // its own (templates/). A damaged one is named and counts as missing.
        bool readShader(const std::string& rel, std::string& out)
        {
            using omw::wg::shaderpack::Read;
            const Read r = shaderPack(wgslRoot).read(rel, out);
            if (r == Read::Damaged)
                logOnce("pack:" + rel, "[gpu] shader pack: " + rel + " is damaged: treated as missing");
            return r == Read::Ok || (r == Read::Absent && readFile(wgslRoot + "/" + rel, out));
        }

        std::shared_ptr<Module> loadModule(const std::string& rel)
        {
            if (auto it = moduleByPath.find(rel); it != moduleByPath.end())
                return it->second;
            std::string code, reflect;
            if (!readShader(rel, code))
                return nullptr;
            auto m = std::make_shared<Module>();
            std::string error;
            if (!readShader(rel + ".reflect", reflect) || !parseReflection(reflect, m->reflection, error))
            {
                logOnce("reflect:" + rel, "[gpu] wgsl module " + rel + ": bad or missing .reflect: " + error);
                moduleByPath[rel] = nullptr;
                return nullptr;
            }
            WGPUShaderSourceWGSL wgsl = {};
            wgsl.chain.sType = WGPUSType_ShaderSourceWGSL;
            wgsl.code = sv(code);
            WGPUShaderModuleDescriptor d = {};
            d.nextInChain = &wgsl.chain;
            d.label = sv(rel);
            const double t0 = emscripten_get_now(); // OT3-1074 follow-up: pipelineMs
            m->module = wgpuDeviceCreateShaderModule(omw::wg::device(), &d);
            perf.pipelineMs += emscripten_get_now() - t0;
            m->path = rel;
            m->pathHash = fnv1a64(rel);
            for (const ReflectedUniform& u : m->reflection.uniforms)
                m->uniformIds.push_back(names.intern(u.name));
            m->uniformLogged.assign(m->reflection.uniforms.size(), 0);
            moduleByPath[rel] = m;
            return m;
        }

        std::shared_ptr<Module> moduleFor(const ShaderSource& s, bool clipDistances, bool quiet = false)
        {
            const auto cacheKey = std::make_pair(s.id, clipDistances);
            if (auto it = moduleByShader.find(cacheKey); it != moduleByShader.end())
                return it->second;
            std::shared_ptr<Module> m;
            for (const std::string& rel : wgslModuleCandidates(s.templateName, s.hash16, clipDistances, s.stage))
                if ((m = loadModule(rel)))
                    break;
            if (m && !s.key.empty())
            {
                // OT3-1801: which global define set this session's shaders come from.
                loadFallbackIndex();
                // Finding 1354: a source several sets share tells nothing once one of this session's own was seen.
                if (const int set = fallbackIdx.setOf(s.hash16); set >= 0 && (fallbackSet < 0 || fallbackIdx.oneSet(s.hash16)))
                    fallbackSet = set;
            }
            if (!m && !quiet)
                logMiss(s);
            moduleByShader[cacheKey] = m;
            return m;
        }

        void loadFallbackIndex()
        {
            if (fallbackLoaded)
                return;
            fallbackLoaded = true;
            std::string text;
            if (readFile(wgslRoot + "/fallback.idx", text))
                fallbackIdx.parse(text);
        }

        // OT3-1801: a scene program whose exact modules the bake lacks draws with the nearest baked key of
        // the same template pair and global define set (FallbackIndex::choose), logged once per key; a pair
        // with no such key is a true miss (logMiss: "[gpu] wgsl miss", which sends the page to WebGL2).
        std::pair<std::shared_ptr<Module>, std::shared_ptr<Module>> fallbackPair(
            const ShaderSource& v, const ShaderSource& f, bool clipDistances)
        {
            const auto cacheKey = std::make_tuple(v.id, f.id, clipDistances);
            if (auto it = fallbackByPair.find(cacheKey); it != fallbackByPair.end())
                return it->second;
            std::pair<std::shared_ptr<Module>, std::shared_ptr<Module>> out;
            loadFallbackIndex();
            if (const auto c = fallbackIdx.choose(v.key, f.key, fallbackSet))
            {
                ShaderSource fv = v, ff = f;
                fv.hash16 = c->vertHash;
                ff.hash16 = c->fragHash;
                std::shared_ptr<Module> vm, fm;
                for (const std::string& rel : wgslModuleCandidates(fv.templateName, fv.hash16, clipDistances, fv.stage))
                    if ((vm = loadModule(rel)))
                        break;
                for (const std::string& rel : wgslModuleCandidates(ff.templateName, ff.hash16, false, ff.stage))
                    if ((fm = loadModule(rel)))
                        break;
                if (vm && fm)
                {
                    out = { vm, fm };
                    logOnce("fallback:" + std::string(f.key),
                        "[gpu] wgsl fallback: " + std::string(f.templateName) + " " + std::string(f.hash16) + " -> "
                            + c->fragHash + (c->nearest ? " (nearest; asked: " : " (asked: ") + shortKey(f.key) + "; drawn: "
                            + shortKey(std::string("|") + c->defines) + ")");
                }
            }
            if (!out.first)
            {
                if (!moduleFor(v, clipDistances, true))
                    logMiss(v);
                if (!moduleFor(f, false, true))
                    logMiss(f);
            }
            fallbackByPair[cacheKey] = out;
            return out;
        }

        void logMiss(const ShaderSource& s)
        {
            {
                // The WG5 corpus input: what a WebGPU run asked for and the bake did not have, in
                // the omw-shaderlog/1 source shape (window.omwShaderDump can merge it).
                const std::string templateName(s.templateName), hash16(s.hash16);
                const std::string asked = shortKey(s.key); // finding 1354: the hash alone names nothing
                logOnce("miss:" + templateName + hash16,
                    "[gpu] wgsl miss: " + templateName + " " + hash16 + (asked.empty() ? "" : " (asked: " + asked + ")"));
                static const std::string empty;
                const std::string& glsl = s.glsl ? *s.glsl : empty;
                // clang-format off
                EM_ASM({
                    var list = globalThis.__omwWgslMisses || (globalThis.__omwWgslMisses = []);
                    if (list.length < 4096)
                        list.push({ template: UTF8ToString($0), hash: UTF8ToString($1), source: UTF8ToString($2) });
                }, templateName.c_str(), hash16.c_str(), glsl.c_str());
                // clang-format on
            }
        }

        // ---- programs (bind group + pipeline layouts) ---------------------------------------
        Program* programFor(const std::shared_ptr<Module>& vs, const std::shared_ptr<Module>& fs)
        {
            const auto key = std::make_pair(vs.get(), fs.get());
            if (auto it = programs.find(key); it != programs.end())
                return it->second.get();
            auto p = std::make_unique<Program>();
            p->vs = vs;
            p->fs = fs;

            std::uint32_t groupCount = 0;
            struct Vis
            {
                WGPUShaderStage stages = WGPUShaderStage_None;
            };
            std::map<std::pair<std::uint32_t, std::uint32_t>, Vis> vis;
            auto collect = [&](const Reflection& r, WGPUShaderStage stage) {
                auto touch = [&](std::uint32_t g, std::uint32_t b) {
                    groupCount = std::max(groupCount, g + 1);
                    if (p->groups.size() < groupCount)
                        p->groups.resize(groupCount);
                    vis[{ g, b }].stages |= stage;
                };
                for (const ReflectedBlock& b : r.blocks)
                {
                    touch(b.group, b.binding);
                    auto& blocks = p->groups[b.group].blocks;
                    auto it = std::find_if(blocks.begin(), blocks.end(),
                        [&](const ReflectedBlock& x) { return x.binding == b.binding; });
                    if (it == blocks.end())
                        blocks.push_back(b);
                    else
                        it->size = std::max(it->size, b.size);
                }
                for (const ReflectedTexture& t : r.textures)
                {
                    touch(t.group, t.binding);
                    auto& v = p->groups[t.group].textures;
                    if (std::none_of(v.begin(), v.end(), [&](const auto& x) { return x.binding == t.binding; }))
                        v.push_back(t);
                }
                for (const ReflectedSampler& s : r.samplers)
                {
                    touch(s.group, s.binding);
                    auto& v = p->groups[s.group].samplers;
                    if (std::none_of(v.begin(), v.end(), [&](const auto& x) { return x.binding == s.binding; }))
                        v.push_back(s);
                }
                for (const ReflectedStorageTexture& s : r.storageTextures)
                {
                    touch(s.group, s.binding);
                    auto& v = p->groups[s.group].storage;
                    if (std::none_of(v.begin(), v.end(), [&](const auto& x) { return x.binding == s.binding; }))
                        v.push_back(s);
                }
            };
            if (vs)
                collect(vs->reflection, vs->reflection.stage == "compute" ? WGPUShaderStage_Compute : WGPUShaderStage_Vertex);
            if (fs)
                collect(fs->reflection, WGPUShaderStage_Fragment);

            std::vector<WGPUBindGroupLayout> layouts;
            for (std::uint32_t g = 0; g < groupCount; ++g)
            {
                BindGroupLayoutInfo& info = p->groups[g];
                std::sort(info.blocks.begin(), info.blocks.end(),
                    [](const auto& a, const auto& b) { return a.binding < b.binding; });
                std::vector<WGPUBindGroupLayoutEntry> entries;
                for (const ReflectedBlock& b : info.blocks)
                {
                    WGPUBindGroupLayoutEntry e = {};
                    e.binding = b.binding;
                    e.visibility = vis[{ g, b.binding }].stages;
                    e.buffer.type = WGPUBufferBindingType_Uniform;
                    e.buffer.hasDynamicOffset = 1;
                    e.buffer.minBindingSize = b.size;
                    entries.push_back(e);
                }
                for (const ReflectedTexture& t : info.textures)
                {
                    WGPUBindGroupLayoutEntry e = {};
                    e.binding = t.binding;
                    e.visibility = vis[{ g, t.binding }].stages;
                    e.texture.sampleType = toWgpu(t.sample);
                    e.texture.viewDimension = toWgpu(t.dim);
                    entries.push_back(e);
                }
                for (const ReflectedSampler& s : info.samplers)
                {
                    WGPUBindGroupLayoutEntry e = {};
                    e.binding = s.binding;
                    e.visibility = vis[{ g, s.binding }].stages;
                    e.sampler.type = s.comparison ? WGPUSamplerBindingType_Comparison
                        : s.nonFiltering           ? WGPUSamplerBindingType_NonFiltering
                                                   : WGPUSamplerBindingType_Filtering;
                    entries.push_back(e);
                }
                for (const ReflectedStorageTexture& s : info.storage)
                {
                    WGPUBindGroupLayoutEntry e = {};
                    e.binding = s.binding;
                    e.visibility = vis[{ g, s.binding }].stages;
                    e.storageTexture.access = s.access == StorageAccess::Write ? WGPUStorageTextureAccess_WriteOnly
                        : s.access == StorageAccess::Read                      ? WGPUStorageTextureAccess_ReadOnly
                                                                               : WGPUStorageTextureAccess_ReadWrite;
                    e.storageTexture.format = toWgpu(s.format);
                    e.storageTexture.viewDimension = WGPUTextureViewDimension_2D;
                    entries.push_back(e);
                }
                WGPUBindGroupLayoutDescriptor d = {};
                d.entryCount = entries.size();
                d.entries = entries.data();
                info.layout = wgpuDeviceCreateBindGroupLayout(omw::wg::device(), &d);
                layouts.push_back(info.layout);
                // OT3-983: name ids and block plans, so a draw neither interns nor filters by name.
                for (const ReflectedTexture& t : info.textures)
                    info.textureIds.push_back(names.intern(t.name));
                for (const ReflectedSampler& s : info.samplers)
                    info.samplerIds.push_back(names.intern(s.name));
                std::vector<BlockPlan> plans(info.blocks.size());
                for (std::size_t bi = 0; bi < info.blocks.size(); ++bi)
                {
                    plans[bi].last.assign(info.blocks[bi].size, 0);
                    for (Module* m : { p->vs.get(), p->fs.get() })
                    {
                        if (!m)
                            continue;
                        for (std::uint32_t ui = 0; ui < m->reflection.uniforms.size(); ++ui)
                        {
                            const ReflectedUniform& u = m->reflection.uniforms[ui];
                            if (u.group == g && u.binding == info.blocks[bi].binding)
                            {
                                // OT3-1029 (round 7): a block both stages declare (wgsl-prep SHARED_BLOCKS:
                                // the matrices, the light list) is one binding visible to both; a member
                                // the vertex module already put at this offset is asked once.
                                const std::uint32_t id = m->uniformIds[ui];
                                if (std::any_of(plans[bi].members.begin(), plans[bi].members.end(),
                                        [&](const BlockPlan::Member& x) { return x.id == id && x.layout.offset == u.offset; }))
                                    continue;
                                BlockPlan::Member mem;
                                mem.m = m;
                                mem.ui = ui;
                                mem.id = m->uniformIds[ui];
                                mem.layout = omw::wg::uniforms::memberLayout(u, info.blocks[bi].size);
                                mem.webgpuOnly = uniformReadByWebGpuOnly(u.name);
                                plans[bi].members.push_back(mem);
                            }
                        }
                    }
                    if (blockScratch.size() < info.blocks[bi].size)
                        blockScratch.resize(info.blocks[bi].size); // OT3-1023: writeFloats/writeInts' scratch
                    // OT3-1029 (round 9): the block's member signature (size; each member's name id, offset,
                    // type, array count and extent, in member order): blocks of one signature hold the same
                    // bytes for the same member idents, whichever program they belong to.
                    std::string sig = std::to_string(info.blocks[bi].size);
                    for (const BlockPlan::Member& mem : plans[bi].members)
                    {
                        const ReflectedUniform& u = mem.m->reflection.uniforms[mem.ui];
                        sig += '|' + std::to_string(mem.id) + ':' + std::to_string(u.offset) + ':'
                            + std::to_string(static_cast<int>(u.type)) + ':' + std::to_string(u.arrayCount) + ':'
                            + std::to_string(mem.layout.extent);
                    }
                    plans[bi].layoutId
                        = blockLayoutIds.try_emplace(sig, static_cast<std::uint32_t>(blockLayoutIds.size() + 1)).first->second;
                    plans[bi].idents.assign(plans[bi].members.size(), omw::wg::perf::ValueIdent());
                    plans[bi].opaque.assign(plans[bi].members.size(), 0);
                }
                p->blockPlans.push_back(std::move(plans));
                p->groupMemos.emplace_back();
            }
            WGPUPipelineLayoutDescriptor pl = {};
            pl.bindGroupLayoutCount = layouts.size();
            pl.bindGroupLayouts = layouts.data();
            p->layout = wgpuDeviceCreatePipelineLayout(omw::wg::device(), &pl);
            Program* raw = p.get();
            programs[key] = std::move(p);
            return raw;
        }

        // ---- textures and samplers ----------------------------------------------------------
        WGPUSampler samplerFor(const SamplerDesc& s, bool comparison)
        {
            const std::uint32_t key = s.key() | (comparison ? 0x80000000u : 0);
            // OT3-1023: the last few keys first (an objects draw asks ~6, mostly the same ones as the
            // draw before); samplers are never released, so a remembered one stays valid.
            for (const SamplerMemo& m : samplerMemo)
                if (m.sampler && m.key == key)
                    return m.sampler;
            if (auto it = samplers.find(key); it != samplers.end())
            {
                samplerMemo[samplerMemoNext++ % std::size(samplerMemo)] = { key, it->second };
                return it->second;
            }
            WGPUSamplerDescriptor d = {};
            d.addressModeU = toWgpu(s.u);
            d.addressModeV = toWgpu(s.v);
            d.addressModeW = toWgpu(s.w);
            d.magFilter = s.mag == FilterMode::Linear ? WGPUFilterMode_Linear : WGPUFilterMode_Nearest;
            d.minFilter = s.min == FilterMode::Linear ? WGPUFilterMode_Linear : WGPUFilterMode_Nearest;
            d.mipmapFilter = s.mip == FilterMode::Linear ? WGPUMipmapFilterMode_Linear : WGPUMipmapFilterMode_Nearest;
            d.lodMinClamp = 0.f;
            d.lodMaxClamp = s.mipmapped ? 32.f : 0.f; // GL non-mip min filters read level 0 only
            d.compare = comparison ? WGPUCompareFunction_LessEqual : WGPUCompareFunction_Undefined;
            d.maxAnisotropy = s.maxAnisotropy;
            WGPUSampler smp = wgpuDeviceCreateSampler(omw::wg::device(), &d);
            samplers[key] = smp;
            return smp;
        }

        // OT3-982: this frame's names without a value, by kind, counted by name id (no string on
        // the draw path); endFrame turns them into names only when it prints the breakdown.
        MissCounts missCounts;
        // A missing texture's kind, classified (and its line logged) once per (name id, unit, source).
        MissKindCache missKinds;
        void noteMiss(bool texture, MissKind kind, std::uint32_t id)
        {
            if (id != omw::wg::perf::NameTable::kNone)
                missCounts.add(texture, kind, id);
            if (texture && noteRecord)
                noteRecord->push_back((static_cast<std::uint64_t>(kind) << 32) | id);
            std::uint64_t& n = texture ? (kind == MissKind::Missing ? stats.missingTextures
                                                 : kind == MissKind::GlDefault ? stats.glDefaultTextures
                                                                               : stats.unusedTextures)
                                       : (kind == MissKind::Missing ? stats.missingUniforms
                                                 : kind == MissKind::GlDefault ? stats.glDefaultUniforms
                                                                               : stats.unusedUniforms);
            ++n;
        }
        void clearMisses() { missCounts.clear(); }

        // OT3-1029 (round 9): the draws `plan` counted since, for each of its unused names never set: as
        // many noteMiss(false, Unused, id) as there were draws (the per-frame counts and the names'
        // counts are the same as one call a draw; the order of the calls never showed).
        void flushUnused(BlockPlan& plan)
        {
            const std::uint64_t n = plan.unusedDraws;
            if (!n)
                return;
            plan.unusedDraws = 0;
            for (const std::uint32_t id : plan.unusedLive)
                if (id != omw::wg::perf::NameTable::kNone)
                    missCounts.add(false, MissKind::Unused, id, static_cast<std::uint32_t>(n));
            stats.unusedUniforms += n * plan.unusedLive.size();
        }
        // OT3-1029 (round 9): a texture group's pending notes, `pendingDraws` times each (what noteMiss
        // did per draw: the misses by name id and the frame's texture counters).
        void flushTextureNotes(Program::TextureGroupPlan& tp)
        {
            const std::uint64_t n = tp.pendingDraws;
            if (!n)
                return;
            tp.pendingDraws = 0;
            for (const std::uint64_t note : tp.pendingNotes)
            {
                const MissKind kind = static_cast<MissKind>(note >> 32);
                const std::uint32_t id = static_cast<std::uint32_t>(note);
                if (id != omw::wg::perf::NameTable::kNone)
                    missCounts.add(true, kind, id, static_cast<std::uint32_t>(n));
                (kind == MissKind::Missing ? stats.missingTextures
                        : kind == MissKind::GlDefault ? stats.glDefaultTextures
                                                      : stats.unusedTextures)
                    += n;
            }
        }
        void flushAllUnused()
        {
            for (BlockPlan* p : unusedPlans)
                flushUnused(*p);
            unusedPlans.clear();
            for (const auto& [prog, g] : notedGroups)
            {
                Program::TextureGroupPlan& tp = prog->texturePlan(g);
                flushTextureNotes(tp);
                tp.queued = false;
            }
            notedGroups.clear();
        }

        // OT3-982: a texture replaced or forgotten while a frame is open may already be used by a
        // pass of that frame (a composite map sampled before its first compile rebuilds it with its
        // mip chain, a render target resized, an osg::Texture deleted mid-draw): destroying it then
        // makes the frame's submit fail validation ("destroyed texture used in a submit") and the
        // whole frame is lost. Its destroy waits for the submit (destroyTexGraveyard in endFrame).
        std::vector<WGPUTexture> texGraveyard;

        void releaseTex(Tex& t)
        {
            ++texGen; // OT3-1029: a kept texture group may name its view (finding 1321: its group goes, purgeReleasedViews)
            if (t.attachView && t.attachView != t.view)
                wgpuTextureViewRelease(t.attachView);
            if (t.view)
                wgpuTextureViewRelease(t.view);
            if (t.texture)
            {
                if (frameOpen)
                    texGraveyard.push_back(t.texture);
                else
                {
                    wgpuTextureDestroy(t.texture);
                    wgpuTextureRelease(t.texture);
                }
            }
            t = Tex();
        }

        void destroyTexGraveyard()
        {
            for (WGPUTexture tex : texGraveyard)
            {
                wgpuTextureDestroy(tex);
                wgpuTextureRelease(tex);
            }
            texGraveyard.clear();
        }

        Tex createTexture(TextureDim dim, TexFormat format, std::uint32_t w, std::uint32_t h, std::uint32_t layers,
            std::uint32_t mips, WGPUTextureUsage usage, const char* label,
            omw::wg::rtguard::Target guard = omw::wg::rtguard::Target::None, const void* guardKey = nullptr)
        {
            Tex t;
            WGPUTextureDescriptor d = {};
            d.label = sv(label);
            d.usage = usage;
            d.dimension = dim == TextureDim::D3 ? WGPUTextureDimension_3D : WGPUTextureDimension_2D;
            d.size = { w, h, dim == TextureDim::Cube ? 6u : std::max(1u, layers) };
            d.format = toWgpu(format);
            d.mipLevelCount = mips;
            d.sampleCount = 1;
            t.texture = omw::wg::rtguard::createTarget(guard, guardKey, d);
            WGPUTextureViewDescriptor vd = {};
            vd.format = d.format;
            vd.dimension = toWgpu(dim);
            vd.baseMipLevel = 0;
            vd.mipLevelCount = mips;
            vd.baseArrayLayer = 0;
            vd.arrayLayerCount = d.size.depthOrArrayLayers;
            if (dim == TextureDim::D3)
                vd.arrayLayerCount = 1;
            // OT3-248: a depth-stencil texture is sampled through its depth aspect only ("Multiple
            // aspects (Depth|Stencil) selected" invalidated the bind group, and with it every
            // command buffer: the retail Seyda Neen frame was black); the attachment view keeps
            // both aspects. The DepthOnly view names the aspect's format (sampledViewFormat): with
            // the texture's own format it was itself invalid, and so was every bind group and
            // command buffer that used it (s988 at 17eabffd: 42-59 lost frames per client).
            vd.aspect = hasStencil(format) ? WGPUTextureAspect_DepthOnly : WGPUTextureAspect_All;
            vd.format = toWgpu(sampledViewFormat(format));
            t.view = wgpuTextureCreateView(t.texture, &vd);
            t.attachView = t.view;
            if (dim != TextureDim::D2 || mips != 1 || hasStencil(format))
            {
                WGPUTextureViewDescriptor av = vd;
                av.format = d.format; // both aspects: the texture's own format
                av.aspect = WGPUTextureAspect_All;
                av.dimension = WGPUTextureViewDimension_2D;
                av.mipLevelCount = 1;
                av.arrayLayerCount = 1;
                t.attachView = wgpuTextureCreateView(t.texture, &av);
            }
            t.format = format;
            t.width = w;
            t.height = h;
            return t;
        }

        void writeLevel(WGPUTexture tex, TexFormat format, std::uint32_t level, std::uint32_t layer, std::uint32_t w,
            std::uint32_t h, const std::uint8_t* data, std::size_t size)
        {
            WGPUTexelCopyTextureInfo dst = {};
            dst.texture = tex;
            dst.mipLevel = level;
            dst.origin = { 0, 0, layer };
            dst.aspect = WGPUTextureAspect_All;
            WGPUTexelCopyBufferLayout layout = {};
            layout.offset = 0;
            layout.bytesPerRow = bytesPerRow(format, w);
            layout.rowsPerImage = rowsPerImage(format, h);
            // A BC mip below 4x4 is still one whole block in memory; the copy extent is the
            // level's physical size rounded to the block (WebGPU's rule for compressed copies).
            const BlockInfo b = blockInfo(format);
            WGPUExtent3D extent = { alignUp(w, b.width), alignUp(h, b.height), 1 };
            ++perf.writeTextures;
            perf.writeTextureBytes += size;
            wgpuQueueWriteTexture(omw::wg::queue(), &dst, data, size, &layout, &extent);
        }

        // Uploads one image layer per plan; returns false when the data does not fit the plan.
        // OT3-959: every level and layer of a new opaque-alpha render target cleared to (0, 0, 0, 1),
        // in a command buffer of its own submitted now: it runs before the frame's (submitted at
        // endFrame), and textureFor may be called with the frame's pass open.
        void clearOpaque(const Tex& t, TextureDim dim, std::uint32_t layers, std::uint32_t mips)
        {
            if (!t.texture || dim == TextureDim::D3)
                return;
            WGPUCommandEncoder enc = wgpuDeviceCreateCommandEncoder(omw::wg::device(), nullptr);
            if (!enc)
                return;
            for (std::uint32_t m = 0; m < mips; ++m)
                for (std::uint32_t l = 0; l < layers; ++l)
                {
                    WGPUTextureViewDescriptor vd = {};
                    vd.format = toWgpu(t.format);
                    vd.dimension = WGPUTextureViewDimension_2D;
                    vd.baseMipLevel = m;
                    vd.mipLevelCount = 1;
                    vd.baseArrayLayer = l;
                    vd.arrayLayerCount = 1;
                    vd.aspect = WGPUTextureAspect_All;
                    WGPUTextureView v = wgpuTextureCreateView(t.texture, &vd);
                    WGPURenderPassColorAttachment ca = {};
                    ca.view = v;
                    ca.depthSlice = WGPU_DEPTH_SLICE_UNDEFINED;
                    ca.loadOp = WGPULoadOp_Clear;
                    ca.storeOp = WGPUStoreOp_Store;
                    ca.clearValue = { 0.0, 0.0, 0.0, 1.0 };
                    WGPURenderPassDescriptor rp = {};
                    rp.label = sv("omw-rtt-opaque-init");
                    rp.colorAttachmentCount = 1;
                    rp.colorAttachments = &ca;
                    WGPURenderPassEncoder pass = wgpuCommandEncoderBeginRenderPass(enc, &rp);
                    wgpuRenderPassEncoderEnd(pass);
                    wgpuRenderPassEncoderRelease(pass);
                    wgpuTextureViewRelease(v);
                }
            WGPUCommandBuffer cb = wgpuCommandEncoderFinish(enc, nullptr);
            wgpuQueueSubmit(omw::wg::queue(), 1, &cb);
            wgpuCommandBufferRelease(cb);
            wgpuCommandEncoderRelease(enc);
        }

        bool uploadLayer(const Tex& t, const TextureSource& src, const UploadPlan& plan, std::uint32_t layer,
            std::uint32_t mips)
        {
            const TextureLayerData& L = src.layers[layer];
            if (L.levels.empty() || !L.levels[0].data)
                return false;
            const std::uint32_t given = static_cast<std::uint32_t>(L.levels.size());
            std::vector<std::uint8_t> rgba, next;
            for (std::uint32_t level = 0; level < mips; ++level)
            {
                const std::uint32_t w = mipExtent(src.width, level), h = mipExtent(src.height, level);
                if (level < given && L.levels[level].data)
                {
                    const TextureLevelData& d = L.levels[level];
                    if (plan.conversion == Conversion::None)
                    {
                        if (d.size < levelByteSize(plan.format, w, h))
                            return false;
                        writeLevel(t.texture, plan.format, level, layer, w, h, d.data, levelByteSize(plan.format, w, h));
                        continue;
                    }
                    rgba.resize(static_cast<std::size_t>(w) * h * 4);
                    if (!convertToRgba8(plan.conversion, d.data, d.size, w, h, rgba.data()))
                        return false;
                    if (plan.forceOpaque) // OT3-959: GL's internal format has no alpha
                        forceOpaqueAlpha8(rgba.data(), static_cast<std::size_t>(w) * h);
                }
                else if (plan.generateMips && level > 0)
                {
                    // CPU box filter from the previous level (still in `rgba` / its raw data).
                    const std::uint32_t pw = mipExtent(src.width, level - 1), ph = mipExtent(src.height, level - 1);
                    if (rgba.size() != static_cast<std::size_t>(pw) * ph * 4)
                    {
                        const TextureLevelData& prev = L.levels[level - 1];
                        rgba.assign(prev.data, prev.data + std::min(prev.size, static_cast<std::size_t>(pw) * ph * 4));
                        rgba.resize(static_cast<std::size_t>(pw) * ph * 4);
                    }
                    next.resize(static_cast<std::size_t>(w) * h * 4);
                    downsampleRgba8(rgba.data(), pw, ph, next.data());
                    rgba.swap(next);
                }
                else
                    return false;
                writeLevel(t.texture, plan.format, level, layer, w, h, rgba.data(), rgba.size());
            }
            return true;
        }

        const Tex* textureFor(const TextureSource* src)
        {
            if (!src)
                return nullptr;
            if (src >= postSrc && src < postSrc + kPostSlots) // WG10: a post target
            {
                const Tex& t = postTex[src - postSrc];
                return t.view ? &t : nullptr;
            }
            if (src == &opaqueSrc) // OT3-984: the opaque depth
                return opaqueTex.view ? &opaqueTex : nullptr;
            auto it = textures.find(src->id);
            if (it != textures.end() && it->second.version == src->version && it->second.width == src->width
                && it->second.height == src->height)
                return &it->second;

            omw::wg::gui::TextureShape want;
            want.dim = static_cast<std::uint32_t>(src->dim);
            want.width = src->width;
            want.height = src->height;
            want.layers = src->dim == TextureDim::Cube ? 6u : std::max(1u, src->depthOrLayers);
            want.renderTarget = src->renderTarget;
            want.storage = src->storage;
            UploadPlan plan{};
            if (!src->renderTarget)
            {
                const bool hasMips = !src->layers.empty() && src->layers[0].levels.size() > 1;
                const bool bcAvailable = omw::wg::hasFeature(WGPUFeatureName_TextureCompressionBC);
                // RGB DXT1 (every DXT1 DDS without DDPF_ALPHAPIXELS) goes native unless a texel of
                // some level selects the punch-through index (opaque black in GL, transparent in
                // bc1-rgba-unorm).
                bool bc1Opaque = false;
                if (bcAvailable && (isRgbDxt1(src->internalFormat) || isRgbDxt1(src->pixelFormat)))
                {
                    bc1Opaque = true;
                    for (const TextureLayerData& L : src->layers)
                        for (std::size_t level = 0; bc1Opaque && level < L.levels.size(); ++level)
                            if (bc1PunchThroughPixels(L.levels[level].data, L.levels[level].size,
                                    mipExtent(src->width, static_cast<std::uint32_t>(level)),
                                    mipExtent(src->height, static_cast<std::uint32_t>(level))))
                                bc1Opaque = false;
                }
                plan = planUpload(src->internalFormat, src->pixelFormat, src->dataType, src->width, src->height,
                    hasMips, src->wantsMips && src->sampler.mipmapped, bcAvailable, bc1Opaque);
                if (plan.conversion != Conversion::Unsupported)
                {
                    if (hasMips)
                        want.mips = std::min<std::uint32_t>(static_cast<std::uint32_t>(src->layers[0].levels.size()),
                            mipLevelCount(src->width, src->height));
                    else if (plan.generateMips)
                        want.mips = mipLevelCount(src->width, src->height);
                    want.format = static_cast<std::uint32_t>(plan.format);
                }
            }

            // WG11 (OT3-253): a dirtied image (the fog of war while exploring, any CPU-updated
            // texture) keeps its texture, views and bind groups and is rewritten in place: no
            // texture creation and no bind group flush per frame after warm-up.
            if (it != textures.end() && plan.conversion != Conversion::Unsupported
                && omw::wg::gui::textureUpdate(true, it->second.version, it->second.shape, src->version, want)
                    == omw::wg::gui::TextureUpdate::Rewrite)
            {
                for (std::uint32_t layer = 0; layer < src->layers.size(); ++layer)
                    if (!uploadLayer(it->second, *src, plan, layer, want.mips))
                    {
                        logOnce("upload", "[gpu] texture upload failed (size or format mismatch)");
                        break;
                    }
                it->second.version = src->version;
                return &it->second;
            }
            if (it != textures.end())
                releaseTexKeepingBindGroups(it->second);
            if (it != textures.end())
                textureMoved(src->id); // finding 1321: beside releaseTex's texGen: a source may get no texture below
            Tex t;
            if (src->renderTarget)
            {
                const TexFormat f = renderTargetFormat(src->internalFormat);
                if (f == TexFormat::Undefined || src->width == 0 || src->height == 0)
                {
                    // internalFormat 0: an imageless texture nobody gave a format (OSG's
                    // Texture2D::apply allocates nothing for it either: GL samples it as an
                    // incomplete texture), counted as missing.
                    logOnce("rtfmt:" + std::to_string(src->internalFormat) + src->name,
                        "[gpu] render target format 0x" + hex16(src->internalFormat).substr(12) + " unsupported: '" + src->name
                            + "' " + std::to_string(src->width) + "x" + std::to_string(src->height));
                    return nullptr;
                }
                // Depth formats cannot be copied (depth24plus); colour targets keep CopySrc for WG12.
                WGPUTextureUsage usage = WGPUTextureUsage_RenderAttachment | WGPUTextureUsage_TextureBinding
                    | (isDepth(f) ? WGPUTextureUsage_None : WGPUTextureUsage_CopySrc);
                if (src->storage && f == TexFormat::RGBA16Float)
                    usage |= WGPUTextureUsage_StorageBinding;
                const Extent e = rttExtent(src->width, src->height);
                if (e.width != src->width || e.height != src->height)
                    logOnce("rtsize", "[gpu] render target clamped to the device limit");
                // OT3-248: a terrain composite map carries its mip chain (generateMips fills it).
                const std::uint32_t mips = src->dim == TextureDim::D2 && !isDepth(f)
                    ? renderTargetMipLevels(src->fillsOwnMips, src->sampler.mipmapped, e.width, e.height)
                    : 1u;
                t = createTexture(src->dim, f, e.width, e.height, src->depthOrLayers, mips, usage,
                    mips > 1 ? "omw-rtt-mips" : "omw-rtt",
                    // OT3-1822: the water cameras are the ones with a clip plane.
                    passClip ? omw::wg::rtguard::Target::Water : omw::wg::rtguard::Target::Rtt, src->id);
                want.format = static_cast<std::uint32_t>(f);
                want.mips = mips;
                // OT3-959: GL samples an RGB-family target (MyGUI's 1x1 GL_RGB dummy, an RGB
                // RTT) as alpha 1 from the start; WebGPU zero-fills (alpha 0).
                t.opaqueAlpha = forcesOpaqueAlpha(src->internalFormat, f);
                if (t.opaqueAlpha)
                    clearOpaque(t, src->dim, want.layers, mips);
            }
            else
            {
                if (plan.conversion == Conversion::Unsupported)
                {
                    ++gTexSkipped; // OT3-1793: texSkipped= on [telemetry]
                    logOnce("fmt:" + plan.reason, "[gpu] texture skipped: " + plan.reason);
                    return nullptr;
                }
                if (plan.conversion >= Conversion::DecodeBC1 && plan.conversion <= Conversion::DecodeBC3)
                    logOnce("decode:" + plan.reason, "[gpu] BC decoded on the CPU (" + plan.reason + ")");
                else if (isCompressed(plan.format) && !plan.reason.empty())
                    logOnce("bc:" + plan.reason, "[gpu] " + plan.reason);
                t = createTexture(src->dim, plan.format, src->width, src->height, src->depthOrLayers, want.mips,
                    WGPUTextureUsage_TextureBinding | WGPUTextureUsage_CopyDst, "omw-image");
                for (std::uint32_t layer = 0; layer < src->layers.size(); ++layer)
                    if (!uploadLayer(t, *src, plan, layer, want.mips))
                    {
                        logOnce("upload", "[gpu] texture upload failed (size or format mismatch)");
                        break;
                    }
            }
            t.version = src->version;
            t.shape = want;
            Tex& slot = textures[src->id];
            slot = t;
            ++texGen; // OT3-1029: a source binds as another texture now
            textureMoved(src->id);
            return &slot;
        }

        const Tex& defaultTexture(TextureDim dim, TextureSample sample)
        {
            // OT3-1023: every draw binds a default for each sampler its GL program dropped (~4 an
            // objects draw): found in a flat table, not a std::map (defaults are never released, and
            // a std::map node never moves).
            const unsigned di = static_cast<unsigned>(dim), si = static_cast<unsigned>(sample);
            const bool flat = di < 4 && si < 5;
            if (flat && defaultFast[di][si])
                return *defaultFast[di][si];
            auto key = std::make_pair(dim, sample);
            if (auto it = defaults.find(key); it != defaults.end())
            {
                if (flat)
                    defaultFast[di][si] = &it->second;
                return it->second;
            }
            const bool depth = sample == TextureSample::Depth;
            const TexFormat f = depth ? TexFormat::Depth32Float : TexFormat::RGBA8Unorm;
            WGPUTextureUsage usage = WGPUTextureUsage_TextureBinding
                | (depth ? WGPUTextureUsage_RenderAttachment : WGPUTextureUsage_CopyDst);
            Tex t = createTexture(dim, f, 1, 1, 1, 1, usage, "omw-default");
            if (!depth)
            {
                // White: a missing texture multiplies to "no texture", never purple.
                const std::uint8_t white[4] = { 255, 255, 255, 255 };
                const std::uint32_t layers = dim == TextureDim::Cube ? 6 : 1;
                for (std::uint32_t l = 0; l < layers; ++l)
                    writeLevel(t.texture, f, 0, l, 1, 1, white, 4);
            }
            // A depth default reads 0 (never cleared): every comparison against it fails "lit"
            // for LessEqual shadows; WG9 owns shadow maps and replaces it.
            return defaults[key] = t;
        }

        // OT3-1012: (0,0,0,1), what GL (and WebGL2) samples from an incomplete texture, for a depth
        // texture WebGL2 reads as one (glReadsIncompleteDepth). RGBA8 binds under float and
        // unfilterable-float layouts alike.
        const Tex& glIncompleteTexture(TextureDim dim)
        {
            if (auto it = glIncompleteTextures.find(dim); it != glIncompleteTextures.end())
                return it->second;
            Tex t = createTexture(dim, TexFormat::RGBA8Unorm, 1, 1, 1, 1,
                WGPUTextureUsage_TextureBinding | WGPUTextureUsage_CopyDst, "omw-gl-incomplete");
            const std::uint8_t black[4] = { 0, 0, 0, 255 };
            const std::uint32_t layers = dim == TextureDim::Cube ? 6 : 1;
            for (std::uint32_t l = 0; l < layers; ++l)
                writeLevel(t.texture, TexFormat::RGBA8Unorm, 0, l, 1, 1, black, 4);
            return glIncompleteTextures[dim] = t;
        }

        // ---- shadows (WG9, OT3-251) ----------------------------------------------------------
        // A view's cascades live in one depth32float 2D array (wg_shadows.cpp ShadowMap), a layer
        // each; CascadeArrays (wg_shadows.hpp, host-tested) says which array and layer. The cascade
        // osg::Texture2Ds never get a texture of their own in `textures`.
        struct ShadowArray
        {
            omw::wg::shadows::ShadowMap map;
            // Borrowed views of `map` (never releaseTex'd): what passes and bind groups use.
            Tex layer[omw::wg::shadows::kMaxCascadeLayers];
            Tex array;
        };
        omw::wg::shadows::CascadeArrays cascades;
        std::map<int, ShadowArray> shadowArrays;
        // Arrays replaced or emptied mid-frame: this frame's commands may still use them, so they
        // are destroyed after the submit (endFrame), not at once.
        std::vector<omw::wg::shadows::ShadowMap> shadowGraveyard;
        std::map<std::uint32_t, WGPUSampler> shadowSamplers; // by GL compare function
        omw::wg::shadows::ShadowMemory shadowLogged;

        static bool cascadeEligible(const TextureSource& s)
        {
            return omw::wg::shadows::isCascadePass(s.renderTarget, s.internalFormat, s.shadowCompare, 0, s.width, s.height);
        }

        bool isCascadePassTarget(const PassTarget& t) const
        {
            return t.depth && !t.surface
                && omw::wg::shadows::isCascadePass(t.depth->renderTarget, t.depth->internalFormat, t.depth->shadowCompare,
                    t.color.size(), t.depth->width, t.depth->height);
        }

        void logShadowMemory()
        {
            const omw::wg::shadows::ShadowMemory m = omw::wg::shadows::shadowMemory(cascades);
            if (m.webgpuBytes == shadowLogged.webgpuBytes && m.arrays == shadowLogged.arrays
                && m.cascades == shadowLogged.cascades)
                return;
            shadowLogged = m;
            std::printf("[gpu] shadow maps: %d arrays, %d cascades, %llu bytes (WebGL2, same cascades: %llu bytes)\n",
                m.arrays, m.cascades, static_cast<unsigned long long>(m.webgpuBytes),
                static_cast<unsigned long long>(m.webgl2Bytes));
        }

        void retireShadowArray(int group)
        {
            auto it = shadowArrays.find(group);
            if (it == shadowArrays.end())
                return;
            if (it->second.map.texture)
                shadowGraveyard.push_back(it->second.map);
            shadowArrays.erase(it);
            ++texGen; // OT3-1029: its cascades bind as defaults now
            moved.all();
            dropBindGroups();
        }

        void destroyShadowGraveyard()
        {
            for (omw::wg::shadows::ShadowMap& m : shadowGraveyard)
                omw::wg::shadows::destroyShadowMap(m);
            shadowGraveyard.clear();
        }

        // OT3-1822: the guard's calls, between frames.
        static void dropTarget(void* user, omw::wg::rtguard::Target target, const void* key)
        {
            using omw::wg::rtguard::Target;
            Impl& I = *static_cast<Impl*>(user);
            switch (target)
            {
                case Target::Shadow:
                    I.dropShadowArrays();
                    break;
                case Target::PostScene:
                case Target::PostMsaa:
                case Target::PostPingPong:
                case Target::OpaqueDepth:
                    I.postStale = true;
                    break;
                case Target::Water:
                case Target::Rtt:
                    if (auto it = I.textures.find(key); it != I.textures.end())
                    {
                        ++I.texGen;
                        I.textureMoved(key);
                        I.releaseTexKeepingBindGroups(it->second);
                        I.textures.erase(it);
                    }
                    break;
                case Target::Depth:
                    if (auto it = I.ownedDepth.find(key); it != I.ownedDepth.end())
                    {
                        wgpuTextureViewRelease(it->second.view);
                        wgpuTextureDestroy(it->second.texture);
                        wgpuTextureRelease(it->second.texture);
                        I.ownedDepth.erase(it);
                    }
                    break;
                case Target::Surface: // omw_webgpu.cpp's
                case Target::None:
                    break;
            }
        }

        static void capsChanged(void* user)
        {
            Impl& I = *static_cast<Impl*>(user);
            const omw::wg::rtguard::Caps was = I.rtCaps;
            I.rtCaps = omw::wg::rtguard::caps();
            if (I.rtCaps.msaaOff != was.msaaOff)
                I.postStale = true;
            if (I.rtCaps.shadowsHalved != was.shadowsHalved || I.rtCaps.shadowsOff != was.shadowsOff)
                I.dropShadowArrays();
        }

        static omw::wg::rtguard::Facts rtFacts(void* user)
        {
            const Impl& I = *static_cast<Impl*>(user);
            omw::wg::rtguard::Facts f;
            f.samples = omw::wg::post::planPostScene(
                I.postCfg.requestedSamples, I.postCfg.normals, I.postCfg.reversedZ).sceneSamples;
            f.shadowArrays = static_cast<int>(I.shadowArrays.size());
            f.scenePixels = std::uint64_t(I.postCfg.width) * I.postCfg.height;
            f.hdr = renderTargetFormat(I.postCfg.colourInternalFormat) == TexFormat::RGBA16Float;
            return f;
        }

        // Every cascade array, now: the smaller ones must not be made beside them.
        void dropShadowArrays()
        {
            while (!shadowArrays.empty())
                retireShadowArray(shadowArrays.begin()->first);
            if (!frameOpen)
            {
                destroyShadowGraveyard();
                if (genListener)
                    genListener->passMapsGone();
            }
        }

        // The layer a cascade pass renders into. The group's array is (re)created when it needs
        // more layers or another size than it has (first frames, a settings change).
        const Tex* cascadeTarget(const TextureSource& src)
        {
            using namespace omw::wg::shadows;
            const int res = omw::wg::rtguard::shadowResolution(static_cast<int>(src.width), rtCaps); // OT3-1822
            CascadeSlot before;
            const bool had = cascades.find(src.id, before);
            const CascadeSlot slot = cascades.assign(src.id, res);
            if (!had || before.group != slot.group || before.layer != slot.layer)
            {
                ++texGen; // OT3-1029: the source binds another cascade layer (shadowTexture) now
                textureMoved(src.id);
            }
            // Arrays of groups that emptied (a resolution change moves every cascade) go too.
            for (auto it = shadowArrays.begin(); it != shadowArrays.end();)
            {
                const int g = it->first;
                ++it;
                if (g >= cascades.groupCount() || !cascades.live(g))
                    retireShadowArray(g);
            }
            ShadowArray& a = shadowArrays[slot.group];
            const int need = cascades.layersNeeded(slot.group);
            if (!a.map.texture || a.map.layers < need || a.map.resolution != res)
            {
                if (a.map.texture)
                    shadowGraveyard.push_back(a.map);
                ++texGen; // OT3-1029: the group's layers are other views now
                moved.all();
                a = ShadowArray();
                const std::string label = "omw-shadow-array-" + std::to_string(slot.group);
                if (!createShadowMap(a.map, res, need, label.c_str()))
                {
                    logOnce("shadowmap", "[gpu] shadow map array not created (" + std::to_string(res) + "x"
                            + std::to_string(res) + " x" + std::to_string(need) + ")");
                    shadowArrays.erase(slot.group);
                    return nullptr;
                }
                for (int i = 0; i < a.map.layers; ++i)
                {
                    Tex& t = a.layer[i];
                    t.texture = a.map.texture;
                    t.view = t.attachView = a.map.layerViews[i];
                    t.format = TexFormat::Depth32Float;
                    t.width = t.height = static_cast<std::uint32_t>(res);
                }
                a.array = a.layer[0];
                a.array.view = a.array.attachView = a.map.arrayView;
                dropBindGroups(); // they may hold the replaced array's views
                logShadowMemory();
            }
            return &a.layer[slot.layer];
        }

        // Whether a texture binding goes through the shadow path: a cascade texture under any
        // declaration, or a depth declaration (sampler2DShadow) unless what is bound is a
        // non-cascade render target (an oversized map left to the generic path).
        bool usesShadowPath(const TextureSource* src, TextureSample sample) const
        {
            if (src && cascadeEligible(*src))
                return true;
            return sample == TextureSample::Depth && !(src && src->renderTarget);
        }

        omw::wg::shadows::ShadowBinding shadowBinding(const TextureSource* src, TextureDim dim, TextureSample sample,
            omw::wg::shadows::CascadeSlot& slot) const
        {
            using namespace omw::wg::shadows;
            ShadowSource kind = ShadowSource::Missing;
            if (src && cascadeEligible(*src))
                kind = cascades.find(src->id, slot) ? ShadowSource::Cascade : ShadowSource::Unrendered;
            else if (src && !src->renderTarget)
                kind = ShadowSource::Image;
            ShadowDecl decl = ShadowDecl::Other;
            if (sample == TextureSample::Depth && dim == TextureDim::D2)
                decl = ShadowDecl::Depth2D;
            else if (sample == TextureSample::Depth && dim == TextureDim::D2Array)
                decl = ShadowDecl::Depth2DArray;
            else if (sample == TextureSample::UnfilterableFloat && dim == TextureDim::D2)
                decl = ShadowDecl::Unfilterable2D;
            return planShadowBinding(kind, decl, src ? src->shadowCompare : 0);
        }

        // The view a shadow binding gets (never null: a default when nothing fits).
        const Tex* shadowTexture(const TextureSource* src, TextureDim dim, TextureSample sample, const std::string& name)
        {
            using namespace omw::wg::shadows;
            CascadeSlot slot;
            const ShadowBinding b = shadowBinding(src, dim, sample, slot);
            if (b.view == ShadowView::Layer || b.view == ShadowView::Array)
            {
                auto it = shadowArrays.find(slot.group);
                if (it != shadowArrays.end() && slot.layer < it->second.map.layers)
                    return b.view == ShadowView::Layer ? &it->second.layer[slot.layer] : &it->second.array;
                return &defaultTexture(dim, sample); // the slot's array failed to create
            }
            if (b.view == ShadowView::DefaultDepth)
                return &defaultTexture(dim, TextureSample::Depth);
            noteMiss(true, MissKind::Missing, names.find(name));
            logOnce("shadowdecl:" + name, "[gpu] shadow map " + name + " not bindable as declared: default bound");
            return &defaultTexture(dim, sample);
        }

        WGPUSampler shadowSampler(std::uint32_t glCompare)
        {
            if (auto it = shadowSamplers.find(glCompare); it != shadowSamplers.end())
                return it->second;
            WGPUSampler smp = omw::wg::shadows::createShadowSampler(toWgpu(compareFor(glCompare)));
            shadowSamplers[glCompare] = smp;
            return smp;
        }

        // ---- WG10 post targets (OT3-252) -----------------------------------------------------
        static int postSlot(omw::wg::post::UnitSource s)
        {
            const int i = static_cast<int>(s) - static_cast<int>(omw::wg::post::UnitSource::SceneColour);
            return i >= 0 && i < kPostSlots ? i : -1;
        }

        void wrapPostTexture(omw::wg::post::UnitSource s, WGPUTexture texture, TexFormat format, bool depth)
        {
            const int i = postSlot(s);
            Tex& t = postTex[i];
            if (t.view)
                wgpuTextureViewRelease(t.view);
            t = Tex();
            TextureSource& src = postSrc[i];
            const std::uint32_t version = src.version + 1;
            src = TextureSource();
            src.id = &src;
            src.version = version;
            src.renderTarget = true;
            src.sampler.u = src.sampler.v = src.sampler.w = AddressMode::ClampToEdge;
            src.sampler.mipmapped = false;
            src.sampler.min = src.sampler.mag = depth ? FilterMode::Nearest : FilterMode::Linear;
            src.wantsMips = false;
            if (!texture)
                return;
            t.texture = texture;
            t.view = wgpuTextureCreateView(texture, nullptr);
            t.attachView = t.view;
            t.format = format;
            t.width = src.width = post.width;
            t.height = src.height = post.height;
        }

        // OT3-984: (re)wraps post.opaqueDepth (null: the targets went, or it is not created yet).
        void wrapOpaqueDepth(WGPUTexture texture)
        {
            if (opaqueTex.view)
                wgpuTextureViewRelease(opaqueTex.view);
            opaqueTex = Tex();
            const std::uint32_t version = opaqueSrc.version + 1;
            opaqueSrc = TextureSource();
            opaqueSrc.id = &opaqueSrc;
            opaqueSrc.version = version;
            opaqueSrc.name = "omw-pp-opaque-depth";
            opaqueSrc.renderTarget = true;
            opaqueSrc.sampler.u = opaqueSrc.sampler.v = opaqueSrc.sampler.w = AddressMode::ClampToEdge;
            opaqueSrc.sampler.mipmapped = false;
            opaqueSrc.sampler.min = opaqueSrc.sampler.mag = FilterMode::Nearest; // GL: NEAREST (OT3-962)
            opaqueSrc.wantsMips = false;
            if (!texture)
                return;
            opaqueTex.texture = texture;
            opaqueTex.view = wgpuTextureCreateView(texture, nullptr);
            opaqueTex.attachView = opaqueTex.view;
            opaqueTex.format = TexFormat::Depth32Float;
            opaqueTex.width = opaqueSrc.width = post.width;
            opaqueTex.height = opaqueSrc.height = post.height;
        }

        // (Re)creates the post targets when the size, sample plan, format or normals change; the
        // plan is decided by wg_post planMsaa (WebGPU: MSAA under post allowed, 1 or 4 samples).
        bool ensurePostTargets(const PostSceneConfig& cfg)
        {
            namespace post_ = omw::wg::post;
            // The scene pass keeps the engine's depth convention per draw (OT3-922: reverse-Z in
            // Chrome), so the depth resolve keeps the nearest sample under THAT convention.
            const post_::MsaaPlan plan
                = post_::planPostScene(rtCaps.msaaOff ? 1 : cfg.requestedSamples, cfg.normals, cfg.reversedZ);
            TexFormat f = renderTargetFormat(cfg.colourInternalFormat);
            if (f != TexFormat::RGBA16Float && f != TexFormat::RGBA8Unorm)
                f = TexFormat::RGBA8Unorm;
            if (post.sceneColour && postCfg == cfg && !postStale)
                return true;
            postStale = false;
            for (int i = 0; i < kPostSlots - 1; ++i) // the neutral texture stays
                wrapPostTexture(static_cast<post_::UnitSource>(static_cast<int>(post_::UnitSource::SceneColour) + i),
                    nullptr, TexFormat::Undefined, false);
            wrapOpaqueDepth(nullptr); // OT3-984: created again by the next copy, at the new size
            dropBindGroups();
            postCfg = cfg;
            if (!post_::createPostTargets(post, static_cast<int>(cfg.width), static_cast<int>(cfg.height), plan, toWgpu(f)))
                return false;
            wrapPostTexture(post_::UnitSource::SceneColour, post.sceneColour, f, false);
            wrapPostTexture(post_::UnitSource::Depth, post.depth, TexFormat::Depth32Float, true);
            wrapPostTexture(post_::UnitSource::Normals, post.normals, TexFormat::RGBA8Unorm, false);
            postFormat = f; // the ping-pong textures: ensurePostWork
            return true;
        }

        const TextureSource* neutralSource()
        {
            const int i = postSlot(omw::wg::post::UnitSource::Neutral);
            if (!postTex[i].view)
            {
                postTex[i] = createTexture(TextureDim::D2, TexFormat::RGBA8Unorm, 1, 1, 1, 1,
                    WGPUTextureUsage_TextureBinding | WGPUTextureUsage_CopyDst, "omw-post-neutral");
                const std::uint8_t black[4] = { 0, 0, 0, 255 };
                writeLevel(postTex[i].texture, TexFormat::RGBA8Unorm, 0, 0, 1, 1, black, 4);
                TextureSource& src = postSrc[i];
                src.id = &src;
                src.version = 1;
                src.width = src.height = 1;
                src.sampler.u = src.sampler.v = src.sampler.w = AddressMode::ClampToEdge;
                src.sampler.mipmapped = false;
            }
            return &postSrc[i];
        }

        // ---- render targets -----------------------------------------------------------------
        const OwnedDepth* depthFor(const void* id, TexFormat format, std::uint32_t w, std::uint32_t h)
        {
            OwnedDepth& d = ownedDepth[id];
            if (d.texture && d.width == w && d.height == h && d.format == format)
                return &d;
            if (d.texture)
            {
                wgpuTextureViewRelease(d.view);
                wgpuTextureDestroy(d.texture);
                wgpuTextureRelease(d.texture);
            }
            WGPUTextureDescriptor td = {};
            td.label = sv("omw-depth");
            td.usage = WGPUTextureUsage_RenderAttachment;
            td.dimension = WGPUTextureDimension_2D;
            td.size = { w, h, 1 };
            td.format = toWgpu(format);
            td.mipLevelCount = 1;
            td.sampleCount = 1;
            d.texture = omw::wg::rtguard::createTarget(omw::wg::rtguard::Target::Depth, id, td);
            d.view = wgpuTextureCreateView(d.texture, nullptr);
            d.width = w;
            d.height = h;
            d.format = format;
            return &d;
        }

        // ---- vertices -----------------------------------------------------------------------
        // Builds the interleaved layout of `draw` and, when `dst` is non-null, its bytes.
        bool buildGeometry(const DrawSource& draw, GeometryLayout& L, std::vector<std::uint8_t>* vertexBytes,
            std::vector<std::uint8_t>* drawBytes, std::vector<std::uint8_t>* instanceBytes, std::size_t& vertexCount)
        {
            std::vector<std::uint32_t> vSizes, dSizes, iSizes;
            std::vector<const VertexStream*> vStreams, dStreams, iStreams;
            std::vector<VertexFormatPlan> vPlans, dPlans, iPlans;
            vertexCount = 0;
            bool haveInstanced = false;
            for (const VertexStream& s : draw.streams)
            {
                const VertexFormatPlan plan = vertexFormatFor(s.glType, s.components, s.normalized);
                if (plan.format == VertexFormat::Invalid || !s.data)
                    continue;
                const StreamRate rate = streamRate(s.overall, s.divisor);
                if (rate == StreamRate::Unsupported)
                {
                    logOnce("divisor:" + std::to_string(s.divisor),
                        "[gpu] vertex attribute divisor " + std::to_string(s.divisor) + " unsupported: draw skipped");
                    return false;
                }
                if (rate == StreamRate::PerDraw)
                {
                    dStreams.push_back(&s);
                    dPlans.push_back(plan);
                    dSizes.push_back(plan.byteSize);
                }
                else if (rate == StreamRate::PerInstance)
                {
                    // OT3-248: one element per instance (glVertexAttribDivisor 1), its own buffer.
                    L.instanceCount = haveInstanced ? std::min(L.instanceCount, s.count) : s.count;
                    haveInstanced = true;
                    iStreams.push_back(&s);
                    iPlans.push_back(plan);
                    iSizes.push_back(plan.byteSize);
                }
                else
                {
                    if (s.slot == VertexSlot::Position)
                        vertexCount = s.count;
                    vStreams.push_back(&s);
                    vPlans.push_back(plan);
                    vSizes.push_back(plan.byteSize);
                }
            }
            const std::vector<std::uint32_t> vOff = interleave(vSizes, L.vertexStride);
            const std::vector<std::uint32_t> dOff = interleave(dSizes, L.drawStride);
            const std::vector<std::uint32_t> iOff = interleave(iSizes, L.instanceStride);
            auto fill = [&](const std::vector<const VertexStream*>& streams, const std::vector<VertexFormatPlan>& plans,
                            const std::vector<std::uint32_t>& offs, std::uint32_t stride, std::size_t count,
                            std::uint8_t buffer, std::vector<VertexAttributeDesc>& attrs,
                            std::vector<std::pair<VertexSlot, std::uint32_t>>& slots, std::vector<std::uint8_t>* out) {
                if (out)
                    out->assign(static_cast<std::size_t>(stride) * count, 0);
                std::vector<float> widened;
                for (std::size_t i = 0; i < streams.size(); ++i)
                {
                    const VertexStream& s = *streams[i];
                    VertexAttributeDesc a;
                    a.format = plans[i].format;
                    a.buffer = buffer;
                    a.offset = offs[i];
                    a.stride = stride;
                    attrs.push_back(a);
                    slots.emplace_back(s.slot, s.index);
                    if (!out)
                        continue;
                    const std::size_t n = std::min(count, s.count);
                    const std::uint32_t srcElem = plans[i].widenToFloat ? 0 : plans[i].byteSize;
                    const std::uint8_t* src = static_cast<const std::uint8_t*>(s.data);
                    if (plans[i].widenToFloat)
                    {
                        widened.resize(n * s.components);
                        widenToFloat(s.glType, s.components, s.normalized, s.data, n, widened.data());
                        src = reinterpret_cast<const std::uint8_t*>(widened.data());
                    }
                    const std::uint32_t elem = srcElem ? srcElem : plans[i].byteSize;
                    for (std::size_t v = 0; v < n; ++v)
                        std::memcpy(out->data() + v * stride + offs[i], src + v * elem, elem);
                }
            };
            fill(vStreams, vPlans, vOff, L.vertexStride, vertexCount, PerVertexBuffer, L.perVertex, L.perVertexSlots,
                vertexBytes);
            fill(dStreams, dPlans, dOff, L.drawStride, 1, PerDrawBuffer, L.perDraw, L.perDrawSlots, drawBytes);
            fill(iStreams, iPlans, iOff, L.instanceStride, L.instanceCount, PerInstanceBuffer, L.perInstance,
                L.perInstanceSlots, instanceBytes);
            return vertexCount > 0 && (!haveInstanced || L.instanceCount > 0);
        }

        // ---- pipelines ----------------------------------------------------------------------
        WGPURenderPipeline pipelineFor(const PipelineKey& key, const Program& prog, PipelineNeed need)
        {
            // OT3-983 (5e0d6f72 follow-up): encoded into kept capacity (a fresh vector per primitive
            // before), and a run of one material finds the previous primitive's key without the hash
            // and the map (LastBytesMemo: the encoding is canonical; pipelines are never released).
            key.encodeInto(scratchKeyBytes);
            if (const WGPURenderPipeline* last = lastPipeline.get(scratchKeyBytes))
            {
                ++perf.pipelineKeyMemo;
                return *last;
            }
            // OT3-1029 (round 7): 8 bytes a step (the map's own index; PipelineKey::hash keeps fnv1a64).
            const std::uint64_t h = omw::wg::perf::wordHash(scratchKeyBytes.data(), scratchKeyBytes.size());
            auto& bucket = pipelines[h];
            for (PipelineSlot& slot : bucket)
                if (slot.key == scratchKeyBytes)
                {
                    if (slot.pipeline == nullptr)
                    {
                        if (!slot.failed && need != PipelineNeed::Now) // OT3-1789: still in flight
                        {
                            if (!slot.wait.over(frameSerial))
                            {
                                pipelineStats.onWaitingDraw(); // OT3-2084
                                return nullptr;
                            }
                            logOnce("pipeline-overdue", "[gpu] a pipeline has not landed in "
                                    + std::to_string(kPipelineWaitFrames) + " frames: made by the draw");
                        }
                        // OT3-2084: this pass is drawn once and cannot wait for the one in flight (the
                        // prewarm's, at a load): made now; onPipelineAsync drops the late one.
                        // Finding 825: and one refused off the main thread is made here, once. A rejected
                        // promise is no WebGPU error: its draws stayed skipped for the session, and the page
                        // did not know. This one is kept, valid or not; if not, the page hears of it.
                        withDescriptor(key, prog, [&](const WGPURenderPipelineDescriptor& d) {
                            slot.pipeline = createNow(d);
                        });
                        if (slot.pipeline == nullptr)
                            return nullptr;
                    }
                    if (!slot.noted) // OT3-1836: a prewarmed one, drawn with for the first time this session
                    {
                        slot.noted = true;
                        recordPipeline(prog, scratchKeyBytes);
                    }
                    lastPipeline.remember(scratchKeyBytes, slot.pipeline);
                    return slot.pipeline;
                }

            WGPURenderPipeline p = nullptr;
            withDescriptor(key, prog, [&](const WGPURenderPipelineDescriptor& d) {
                if (!pipelineStats.createSync(need))
                {
                    const double t0 = emscripten_get_now(); // OT3-1074 follow-up: pipelineMs
                    // OT3-1789, finding 827: new in the picture, or past this frame's sync budget: compile
                    // off the main thread. The entry
                    // stays null (its draws are skipped, never recorded) until the callback fills it.
                    bucket.emplace_back(scratchKeyBytes, nullptr, true); // recorded when it lands
                    pipelineStats.onAsyncStart();
                    pipelineStats.onWaitingDraw(); // OT3-2084
                    startAsync(h, scratchKeyBytes, d, prog, false);
                    perf.pipelineMs += emscripten_get_now() - t0;
                    return;
                }
                p = createNow(d);
            });
            if (p == nullptr)
                return nullptr;
            bucket.emplace_back(scratchKeyBytes, p, true);
            lastPipeline.remember(scratchKeyBytes, p);
            recordPipeline(prog, scratchKeyBytes); // OT3-1792
            return p;
        }

        // The scene's one synchronous creation (null when the device refuses it).
        WGPURenderPipeline createNow(const WGPURenderPipelineDescriptor& d)
        {
            const double t0 = emscripten_get_now(); // OT3-1074 follow-up: pipelineMs
            WGPURenderPipeline p = wgpuDeviceCreateRenderPipeline(omw::wg::device(), &d);
            perf.pipelineMs += emscripten_get_now() - t0;
            if (p != nullptr)
            {
                pipelineStats.onSyncCreate();
                ++perf.pipelinesCreated;
            }
            return p;
        }

        // The render pipeline descriptor for a key (pipelineFor, and the OT3-1792 prewarm, which
        // rebuilds it from a recorded key): `use` sees it while its arrays are alive.
        template <class Use>
        void withDescriptor(const PipelineKey& key, const Program& prog, Use&& use)
        {
            // Vertex buffers: up to four, attributes sorted by location within each.
            std::vector<WGPUVertexAttribute> attrs[VertexBufferCount];
            std::uint64_t strides[VertexBufferCount] = { 0, 0, 16, 0 };
            for (const VertexAttributeDesc& a : key.attributes)
            {
                WGPUVertexAttribute va = {};
                va.format = toWgpu(a.format);
                va.offset = a.offset;
                va.shaderLocation = a.location;
                attrs[a.buffer].push_back(va);
                strides[a.buffer] = a.stride;
            }
            WGPUVertexBufferLayout buffers[VertexBufferCount] = {};
            for (int b = 0; b < VertexBufferCount; ++b)
            {
                buffers[b].stepMode = attrs[b].empty() ? WGPUVertexStepMode_Undefined /* empty: slot unused */
                    : b == PerVertexBuffer             ? WGPUVertexStepMode_Vertex
                                                       : WGPUVertexStepMode_Instance;
                // Per-draw (BIND_OVERALL) and constant inputs: a one-element buffer read by instance
                // 0; an instanced draw binds them with stride 0 (vertexBufferStride, OT3-248).
                buffers[b].arrayStride = attrs[b].empty() ? 0 : strides[b];
                buffers[b].attributeCount = attrs[b].size();
                buffers[b].attributes = attrs[b].data();
            }

            const PipelineState& s = key.state;
            WGPUBlendState blend = {};
            blend.color = { toWgpu(s.color.op), toWgpu(s.color.src), toWgpu(s.color.dst) };
            blend.alpha = { toWgpu(s.alpha.op), toWgpu(s.alpha.src), toWgpu(s.alpha.dst) };
            WGPUColorTargetState targets[4] = {};
            for (std::uint32_t i = 0; i < key.colorCount && i < 4; ++i)
            {
                targets[i].format = toWgpu(key.colorFormats[i]);
                targets[i].blend = s.blend ? &blend : nullptr;
                targets[i].writeMask = targetWriteMask(s.writeMask, (key.opaqueAlphaTargets >> i) & 1u); // OT3-959
            }

            WGPUFragmentState frag = {};
            frag.module = prog.fs->module;
            frag.entryPoint = sv(prog.fs->reflection.entry);
            frag.targetCount = key.colorCount;
            frag.targets = targets;

            WGPUDepthStencilState ds = {};
            if (key.depthFormat != TexFormat::Undefined)
            {
                ds.format = toWgpu(key.depthFormat);
                ds.depthWriteEnabled = s.depthWrite ? WGPUOptionalBool_True : WGPUOptionalBool_False;
                ds.depthCompare = toWgpu(s.depthCompare);
                ds.stencilFront.compare = WGPUCompareFunction_Always;
                ds.stencilFront.failOp = ds.stencilFront.depthFailOp = ds.stencilFront.passOp
                    = WGPUStencilOperation_Keep;
                ds.stencilBack = ds.stencilFront;
                ds.stencilReadMask = ds.stencilWriteMask = 0xFFFFFFFF;
                ds.depthBias = s.depthBias;
                ds.depthBiasSlopeScale = s.depthBiasSlopeScale;
                ds.depthBiasClamp = 0.f;
            }

            WGPURenderPipelineDescriptor d = {};
            d.label = sv(prog.vs->path);
            d.layout = prog.layout;
            d.vertex.module = prog.vs->module;
            d.vertex.entryPoint = sv(prog.vs->reflection.entry);
            d.vertex.bufferCount = VertexBufferCount;
            d.vertex.buffers = buffers;
            d.primitive.topology = toWgpu(key.topology);
            d.primitive.stripIndexFormat = toWgpu(key.stripIndexFormat);
            d.primitive.frontFace = s.frontFace == FrontFace::CW ? WGPUFrontFace_CW : WGPUFrontFace_CCW;
            d.primitive.cullMode = s.cull == CullMode::Front ? WGPUCullMode_Front
                : s.cull == CullMode::Back                   ? WGPUCullMode_Back
                                                             : WGPUCullMode_None;
            d.depthStencil = key.depthFormat != TexFormat::Undefined ? &ds : nullptr;
            d.multisample.count = key.sampleCount;
            d.multisample.mask = 0xFFFFFFFF;
            d.multisample.alphaToCoverageEnabled = s.alphaToCoverage ? 1 : 0;
            d.fragment = &frag;
            use(d);
        }

        // OT3-1789: createRenderPipelineAsync for one key; the callback files it under `bytes`
        // (an entry the caller already put in the bucket, null until then).
        void startAsync(std::uint64_t h, const std::vector<std::uint8_t>& bytes, const WGPURenderPipelineDescriptor& d,
            const Program& prog, bool prewarm)
        {
            auto* pend = new PendingPipeline{ this, h, bytes, d.label, prewarm, &prog };
            WGPUCreateRenderPipelineAsyncCallbackInfo cb = {};
            cb.mode = WGPUCallbackMode_AllowSpontaneous;
            cb.callback = onPipelineAsync;
            cb.userdata1 = pend;
            wgpuDeviceCreateRenderPipelineAsync(omw::wg::device(), &d, cb);
        }

        // OT3-1789: an async pipeline creation in flight (the key to file the result under).
        struct PendingPipeline
        {
            Impl* impl;
            std::uint64_t hash;
            std::vector<std::uint8_t> key;
            WGPUStringView label;
            bool prewarm = false; // OT3-1792: started by the loading-screen prewarm
            const Program* prog = nullptr; // programs are never released
        };
        static void onPipelineAsync(WGPUCreatePipelineAsyncStatus status, WGPURenderPipeline pipeline,
            WGPUStringView message, void* u1, void* /*u2*/)
        {
            std::unique_ptr<PendingPipeline> pend(static_cast<PendingPipeline*>(u1));
            Impl& I = *pend->impl;
            const bool ok = status == WGPUCreatePipelineAsyncStatus_Success && pipeline != nullptr;
            if (!ok)
            {
                if (pipeline)
                    wgpuRenderPipelineRelease(pipeline);
                pipeline = nullptr;
                std::string why = message.data && message.length != WGPU_STRLEN
                    ? std::string(message.data, message.length)
                    : std::string(message.data ? message.data : "");
                I.logOnce(pend->prewarm ? "pipeline-prewarm" : "pipeline-async",
                    std::string(pend->prewarm ? "[gpu] prewarm" : "[gpu] async") + " pipeline creation failed (" + why
                        + (pend->prewarm ? "): left to the first draw that needs it" : "): the next draw makes it"));
            }
            if (pend->prewarm)
            {
                prewarmState().onDone(ok);
                if (!ok)
                {
                    // OT3-1836: a draw with this key makes it itself (a placeholder kept here would hide the
                    // draw for the whole session), and the next boot does not try it again.
                    auto& bucket = I.pipelines[pend->hash];
                    bucket.erase(std::remove_if(bucket.begin(), bucket.end(),
                                     [&](const PipelineSlot& s) { return s.key == pend->key && !s.pipeline; }),
                        bucket.end());
                    if (status != WGPUCreatePipelineAsyncStatus_CallbackCancelled && I.prewarmKept.drop(pend->key))
                        I.prewarmDirty = true;
                    return;
                }
            }
            else
            {
                I.pipelineStats.onAsyncDone(ok);
                ++I.perf.pipelinesCreated;
                if (ok)
                    I.recordPipeline(*pend->prog, pend->key);
            }
            for (PipelineSlot& slot : I.pipelines[pend->hash])
                if (slot.key == pend->key)
                {
                    if (slot.pipeline)
                    {
                        // OT3-2084: a pass that could not wait made its own meanwhile, and draws hold it.
                        if (pipeline)
                            wgpuRenderPipelineRelease(pipeline);
                        break;
                    }
                    slot.pipeline = pipeline;
                    slot.failed = !ok;
                    break;
                }
        }

        // ---- ?wgdump=1 (OT3-248 diagnosis) ---------------------------------------------------
        void dumpDraw(const Program& prog, const DrawInputs& inputs, const PipelineKey& key,
            const std::vector<ReflectedVertexInput>& vin)
        {
            std::string line = "[gpu] dump " + std::to_string(dumpedDraws++) + ": vs=" + (prog.vs ? prog.vs->path : "-")
                + " fs=" + (prog.fs ? prog.fs->path : "-") + " const=";
            for (const ReflectedVertexInput& in : vin)
                for (const auto& a : key.attributes)
                    if (a.location == in.location && a.buffer == ConstantBuffer)
                        line += in.name + ",";
            line += " tex=";
            for (const BindGroupLayoutInfo& g : prog.groups)
                for (const ReflectedTexture& t : g.textures)
                {
                    UniformValue uv;
                    const bool set = inputs.uniform(t.name, uv) && uv.ints && uv.count >= 1;
                    const std::uint32_t unit = textureUnitFor(t.unit, set, set ? uv.ints[0] : -1);
                    const TextureSource* src = inputs.texture(unit);
                    line += t.name + "@" + std::to_string(unit) + (set ? "" : "?") + "=";
                    if (!src)
                        line += "none";
                    else
                        line += src->name + "/" + hex16(src->internalFormat).substr(12) + "/" + std::to_string(src->width)
                            + "x" + std::to_string(src->height) + (src->renderTarget ? "/rt" : "")
                            + (src->layers.empty() || src->layers[0].levels.empty() ? "/nodata" : "");
                    line += " ";
                }
            line += " u:";
            for (const char* n : { "colorMode", "osg_FrontMaterial_diffuse", "osg_FrontMaterial_ambient",
                     "osg_FrontMaterial_emission", "sun_diffuse", "sun_ambient", "sun_position", "PointLightCount",
                     "osg_Fog_color", "osg_Fog_start", "osg_Fog_end", "emissiveMult", "alphaRef" })
            {
                UniformValue v;
                line += std::string(" ") + n + "=";
                if (!inputs.uniform(n, v))
                {
                    line += "unset";
                    continue;
                }
                char buf[96];
                if (v.floats)
                    std::snprintf(buf, sizeof buf, "%.3g,%.3g,%.3g,%.3g", v.count > 0 ? v.floats[0] : 0.0,
                        v.count > 1 ? v.floats[1] : 0.0, v.count > 2 ? v.floats[2] : 0.0, v.count > 3 ? v.floats[3] : 0.0);
                else
                    std::snprintf(buf, sizeof buf, "%d", v.ints && v.count ? v.ints[0] : 0);
                line += buf;
            }
            std::printf("%s\n", line.c_str());
        }

        // ---- bind groups --------------------------------------------------------------------
        // OT3-1025: a bind group's entries from its key (bindResources: [0] the layout, then one
        // handle per block, texture, sampler and storage texture, in that order). Built only when the
        // group is created, not for every draw (~14 entries of 56 bytes an objects draw).
        static void groupEntries(const BindGroupLayoutInfo& info, const std::vector<std::uintptr_t>& key,
            std::vector<WGPUBindGroupEntry>& entries)
        {
            entries.clear();
            std::size_t k = 1;
            for (const ReflectedBlock& b : info.blocks)
            {
                WGPUBindGroupEntry e = {};
                e.binding = b.binding;
                e.buffer = reinterpret_cast<WGPUBuffer>(key[k++]);
                e.offset = 0;
                e.size = b.size;
                entries.push_back(e);
            }
            for (const ReflectedTexture& t : info.textures)
            {
                WGPUBindGroupEntry e = {};
                e.binding = t.binding;
                e.textureView = reinterpret_cast<WGPUTextureView>(key[k++]);
                entries.push_back(e);
            }
            for (const ReflectedSampler& s : info.samplers)
            {
                WGPUBindGroupEntry e = {};
                e.binding = s.binding;
                e.sampler = reinterpret_cast<WGPUSampler>(key[k++]);
                entries.push_back(e);
            }
            for (const ReflectedStorageTexture& s : info.storage)
            {
                WGPUBindGroupEntry e = {};
                e.binding = s.binding;
                e.textureView = reinterpret_cast<WGPUTextureView>(key[k++]);
                entries.push_back(e);
            }
        }

        // OT3-1025: a block's batch from its members' GL verdicts (OT3-1023's BlockPlan::Member::gl,
        // asked until the program says): members the GL compiler dropped (Inactive, not wgsl-prep's
        // own) are never asked, the others are, in member order. Rebuilt at every draw while a verdict
        // is still unknown (an unlinked program), as the per-member asks were.
        void listBlock(BlockPlan& plan, const DrawInputs& inputs)
        {
            plan.asked.clear();
            plan.asks.clear();
            plan.unused.clear();
            plan.unknown = 0;
            for (std::uint32_t i = 0; i < plan.members.size(); ++i)
            {
                BlockPlan::Member& mem = plan.members[i];
                if (mem.gl == 0)
                    mem.gl = static_cast<std::uint8_t>(inputs.glBinding(mem.m->reflection.uniforms[mem.ui].name));
                if (mem.gl == 0)
                    ++plan.unknown;
                if (mem.gl == static_cast<std::uint8_t>(GlBinding::Inactive) && !mem.webgpuOnly)
                {
                    plan.unused.push_back(mem.id);
                    continue;
                }
                plan.asked.push_back(i);
                plan.asks.push_back(UniformAsk{ mem.id, mem.m->reflection.uniforms[mem.ui].name });
            }
            if (plan.answers.size() < plan.asks.size())
            {
                plan.answers.resize(plan.asks.size());
                plan.found.reset(new bool[plan.asks.size()]());
            }
            plan.batch = UniformBatchMemo(); // the answers left in `answers` are for other asks
            plan.tracked = false;
            // OT3-1029 (round 8): only the per-draw matrices asked: they come from drawMatrices.
            plan.matrix.clear();
            for (const UniformAsk& a : plan.asks)
                plan.matrix.push_back(drawMatrixOf(a.name));
            plan.matrices = !plan.asks.empty()
                && std::all_of(plan.matrix.begin(), plan.matrix.end(), [](std::uint8_t m) { return m < 3; });
            plan.listed = true;
        }

        // OT3-1029 (round 9): member `i` of `plan` is written from `v`: its ident (wg_perf.hpp ValueIdent)
        // is the answer's source and version, else its token; an answer with neither is opaque (the block
        // is neither found nor kept while it holds it), one with no values writes nothing (the ident
        // stays: so do the bytes).
        static void noteIdent(BlockPlan& plan, std::uint32_t i, const UniformValue& v)
        {
            if (!v.floats && !v.ints)
                return;
            omw::wg::perf::ValueIdent now;
            if (v.source)
                now = omw::wg::perf::ValueIdent{ v.source, v.version };
            else if (v.token)
                now = omw::wg::perf::ValueIdent{ nullptr, v.token };
            const std::uint8_t opaque = !v.source && !v.token ? 1 : 0;
            plan.identHash ^= omw::wg::perf::identShare(i, plan.idents[i]) ^ omw::wg::perf::identShare(i, now);
            plan.idents[i] = now;
            if (opaque != plan.opaque[i])
            {
                plan.opaque[i] = opaque;
                plan.opaqueMembers += opaque ? 1u : std::uint32_t(-1);
            }
        }

        // OT3-1029 (round 8): which of DrawInputs::DrawMatrices a name is (3: none).
        static std::uint8_t drawMatrixOf(std::string_view name)
        {
            return name == "osg_ModelViewMatrix" ? 0
                : name == "osg_ModelViewProjectionMatrix" ? 1
                : name == "osg_NormalMatrix"              ? 2
                                                          : 3;
        }

        // OT3-1029 (round 7): a texture group's unit asks from its sampler verdicts (OT3-982: an
        // inactive sampler gets the default without an ask; a comparison sampler keeps the shadow
        // path, its unit always asked). Not listed while a verdict is unknown (an unlinked program):
        // the per-binding path runs, as before.
        void listTextureGroup(Program::TextureGroupPlan& plan, const Program& prog, std::uint32_t g,
            const BindGroupLayoutInfo& info, const DrawInputs& inputs)
        {
            const std::size_t n = info.textures.size();
            plan.gl.assign(n, GlBinding::Unknown);
            plan.asking.clear();
            plan.asks.clear();
            for (std::size_t ti = 0; ti < n; ++ti)
            {
                const ReflectedTexture& t = info.textures[ti];
                plan.gl[ti] = samplerVerdict(prog, g, ti, t, inputs);
                if (plan.gl[ti] == GlBinding::Unknown && t.sample != TextureSample::Depth)
                    return;
                if (plan.gl[ti] == GlBinding::Inactive)
                    continue;
                plan.asking.push_back(static_cast<std::uint32_t>(ti));
                plan.asks.push_back(UniformAsk{ info.textureIds[ti], t.name });
            }
            plan.answers.assign(plan.asks.size(), UniformValue());
            plan.found.reset(new bool[plan.asks.size() + 1]());
            plan.batch = UniformBatchMemo();
            plan.units.assign(n, 0);
            plan.srcs.assign(n, nullptr);
            plan.now.assign(plan.asks.size(), omw::wg::perf::TextureBindMemo::Source());
            plan.listed = true;
        }

        // OT3-982: the verdict a texture binding's unit is chosen by. OT3-1029 (round 7): a comparison
        // sampler the GL compiler dropped is inactive as any other (the default depth texture, no unit
        // ask: osg-bench's shadowTexture0, inactive there, was asked by name through the State's and
        // the leaf's std::map<std::string> on every draw); one GL reads keeps the shadow path with its
        // unit chosen as before (Unknown: the uniform's value, else the declaration index).
        GlBinding samplerVerdict(const Program& prog, std::uint32_t g, std::size_t ti, const ReflectedTexture& t,
            const DrawInputs& inputs) const
        {
            const GlBinding gl = prog.samplerGl.get(g, ti, [&] { return inputs.glBinding(t.name); });
            if (t.sample == TextureSample::Depth && gl != GlBinding::Inactive)
                return GlBinding::Unknown;
            return gl;
        }

        // OT3-1029 (round 7): a source whose WebGPU texture can change without a new version (a post
        // target, the frame's opaque depth copy): a texture group holding one is not kept.
        bool volatileSource(const TextureSource* src) const
        {
            return src && ((src >= postSrc && src < postSrc + kPostSlots) || src == &opaqueSrc);
        }

        // Packs every block of `prog` from `inputs` into the uniform ring and binds all groups.
        // OT3-1029 (round 11): one block of the draw being recorded for keeping (KeptDraw): what it holds and
        // what each asked member was written from. Not kept: a member answered from no source and no token
        // (nothing names its value), an unfound member some draw set (GL reads the program's last value:
        // order-dependent), a matrix block answered by a batch (a subclass's own matrices).
        void recordKeptBlock(const Program& prog, std::uint32_t g, std::size_t bi, const ReflectedBlock& b,
            const BlockPlan& plan, bool direct)
        {
            if (recordFail)
                return;
            KeptDraw& r = *recording;
            const std::uint32_t index = static_cast<std::uint32_t>(r.blocks.size());
            KeptDraw::Block& kb = r.blocks.emplace_back();
            kb.group = g;
            kb.index = static_cast<std::uint32_t>(bi);
            kb.plan = &plan;
            kb.matrices = plan.matrices;
            if (plan.matrices)
            {
                recordFail = !direct;
                recordWhy = omw::wg::perf::Unkept::Block;
                return;
            }
            bool unsetHere = false; // (round 13: a member of this block GL answers from the program's last value)
            for (std::size_t k = 0; k < plan.asked.size(); ++k)
            {
                const BlockPlan::Member& mem = plan.members[plan.asked[k]];
                if (plan.found[k])
                {
                    const UniformValue& v = plan.answers[k];
                    if ((!v.source && !v.token) || (!v.floats && !v.ints))
                    {
                        recordFail = true;
                        recordWhy = omw::wg::perf::Unkept::Value;
                        return;
                    }
                    KeptDraw::Source& src = r.sources.emplace_back();
                    src.id = mem.id;
                    src.name = mem.m->reflection.uniforms[mem.ui].name;
                    src.value = v;
                    src.block = index;
                    src.member = plan.asked[k];
                }
                else if (prog.wasSet(mem.id))
                {
                    recordFail = true;
                    noteUnkeepable(mem.id, mem.m->reflection.uniforms[mem.ui].name);
                    return;
                }
                else
                {
                    const std::uint8_t seen = mem.m->uniformLogged[mem.ui];
                    r.unset.emplace_back(mem.id, static_cast<std::uint8_t>(seen ? seen - 1 : 0));
                    unsetHere = true;
                }
            }
            if (plan.layoutId)
            {
                if (plan.opaqueMembers)
                {
                    recordFail = true;
                    recordWhy = omw::wg::perf::Unkept::Block;
                    return;
                }
                kb.layoutId = plan.layoutId;
                kb.identHash = plan.identHash;
                kb.idents = plan.idents;
                // OT3-1029 (round 13): the frame or light-list block, every member answered: it may be shared.
                kb.shareable = g == kFrameBlockGroup && (b.binding == kFrameBlockBinding || b.binding == kLightBlockBinding)
                    && !unsetHere;
            }
            kb.bytes.assign(plan.last.data(), plan.last.data() + b.size);
        }

        // OT3-1029 (round 11): a texture group of the draw being recorded, bound from (or kept in) its
        // TextureBindMemo: the bind group, the misses its memo replays, the unit asks and each read unit's source.
        void recordKeptTextures(const Program::TextureGroupPlan& tp, const BindGroupLayoutInfo& info, const void* bindGroup,
            const std::vector<std::uint64_t>& notes)
        {
            if (recordFail)
                return;
            KeptDraw& r = *recording;
            for (std::size_t k = 0; k < tp.asks.size(); ++k)
            {
                const UniformValue& v = tp.answers[k];
                if (!tp.found[k] || !v.source)
                {
                    recordFail = true;
                    recordWhy = omw::wg::perf::Unkept::Value;
                    return;
                }
                KeptDraw::Source& src = r.sources.emplace_back();
                src.id = tp.asks[k].id;
                src.name = tp.asks[k].name;
                src.value = v;
                src.texture = true;
            }
            (void)info;
            for (const std::uint32_t ti : tp.asking) // the bindings whose unit is read (inactive ones: defaults)
            {
                KeptDraw::Texture& t = r.textures.emplace_back();
                t.unit = tp.units[ti];
                t.src = tp.srcs[ti];
                if (t.src)
                {
                    t.version = t.src->version;
                    t.width = t.src->width;
                    t.height = t.src->height;
                }
            }
            KeptDraw::Group& kg = r.groups.emplace_back();
            kg.textures = true;
            kg.bindGroup = bindGroup;
            kg.notes = notes;
        }

        // OT3-1023: the bind group of `key` (built by bindResources: [0] the layout, then each entry's
        // resource): the program group's last one when the key is the same, else the device's cache, else
        // a new one. OT3-1029 (round 11): shared with Scene::drawKept.
        WGPUBindGroup bindGroupFor(const Program& prog, std::uint32_t g, const BindGroupLayoutInfo& info,
            const std::vector<std::uintptr_t>& key, std::vector<WGPUBindGroupEntry>& entries)
        {
            // Before any lookup: a view released above (textureFor replacing a version) may have
            // come back at the same address as one of this key's.
            purgeReleasedViews();
            WGPUBindGroup bg;
            // OT3-1023: the bind group this program's group had last, when the key is the same
            // (a run of one material, group 0's ring buffers): no hash of the key, no map search.
            // The memo is stale once any bind group was released (bindGroupEpoch).
            Program::GroupMemo& gm = prog.groupMemos[g];
            if (gm.bg && gm.epoch == bindGroupEpoch && gm.key.size() == key.size()
                && std::equal(key.begin(), key.end(), gm.key.begin()))
            {
                bg = gm.bg;
                ++perf.bindGroupMemo;
            }
            else if (auto it = bindGroups.find(key); it != bindGroups.end())
                bg = it->second;
            else
            {
                if (bindGroups.size() > 8192)
                    dropBindGroups(); // a crude bound; textures streaming in and out churn it
                // OT3-1025: the entries only for a new bind group, from the key (built in the
                // same order: blocks, textures, samplers, storage textures).
                groupEntries(info, key, entries);
                WGPUBindGroupDescriptor d = {};
                d.layout = info.layout;
                d.entryCount = entries.size();
                d.entries = entries.data();
                bg = wgpuDeviceCreateBindGroup(omw::wg::device(), &d);
                ++perf.bindGroupsCreated;
                bindGroups.emplace(key, bg);
            }
            if (gm.bg != bg)
            {
                gm.key.assign(key.begin(), key.end()); // capacity kept
                gm.bg = bg;
            }
            gm.epoch = bindGroupEpoch;
            return bg;
        }

        bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,
            WGPUComputePassEncoder cp)
        {
            // OT3-1514 (BR1): under the state the previous draw left (the bridge says so) with the program the
            // last full bind of this pass bound, at the same frame, bind group epoch and texture generation
            // (views released since are purged first: that moves the epoch), the blocks and texture groups
            // that full bind recorded as reusable are bound again without an ask; the rest (the per-draw
            // matrices, any answer without a token, groups resolved the slow way) as always. A draw being
            // recorded for a later frame takes the full path. Otherwise a full bind is recorded for the next.
            bool fast = false;
            if (rp && fastBind == 1 && !recording && inputs.sameStateAsPrevious())
            {
                purgeReleasedViews();
                fast = lastBind.matches(omw::wg::perf::LastBind::Key{ &prog, rp, frameSerial, bindGroupEpoch, texGen });
            }
            const bool capture = rp && !fast;
            if (capture)
                lastBind.begin(prog.groups.size());
            for (std::uint32_t g = 0; g < prog.groups.size(); ++g)
            {
                const BindGroupLayoutInfo& info = prog.groups[g];
                std::vector<BlockPlan>& plans = prog.blockPlans[g];
                std::vector<std::uint32_t>& dynamicOffsets = scratchOffsets;
                std::vector<WGPUBindGroupEntry>& entries = scratchEntries;
                std::vector<std::uintptr_t>& key = scratchBindKey;
                dynamicOffsets.clear();
                key.clear();
                key.push_back(reinterpret_cast<std::uintptr_t>(info.layout));
                // OT3-1514 (BR1): a texture group the last full bind found kept (TextureBindMemo) is bound
                // again as that hit was, its notes replayed as a hit replays them.
                if (fast)
                    if (const omw::wg::perf::LastBind::Group* lg = lastBind.textureGroup(g))
                    {
                        Program::TextureGroupPlan& t = prog.texturePlan(g);
                        if (!(t.pendingDraws && t.pendingNotes == lg->notes))
                        {
                            flushTextureNotes(t);
                            t.pendingNotes = lg->notes;
                        }
                        if (!lg->notes.empty() && t.pendingDraws++ == 0 && !t.queued)
                        {
                            t.queued = true;
                            notedGroups.emplace_back(&prog, g);
                        }
                        ++perf.textureGroupMemo;
                        ++perf.fastBindGroups;
                        WGPUBindGroup kept = static_cast<WGPUBindGroup>(const_cast<void*>(lg->bindGroup));
                        if (encState.bindGroup(g, kept, nullptr, 0))
                            passSetBindGroup(g, kept, 0, nullptr);
                        continue;
                    }
                // A block's slice bound: its dynamic offset and ring buffer in the group's key.
                auto bindSlice = [&](std::size_t bi, const ReflectedBlock& b, BlockPlan& plan, std::uint32_t chunk,
                                     std::uint64_t offset) {
#ifdef OMW_WGPU_BLOCK_SUM
                    // OT3-1029 (round 9), osg-bench only: what each draw's shaders read from each block (the
                    // bytes at its bound slice), folded in draw order: the same for two builds that bind the
                    // same contents, wherever the slices are.
                    omw::wg::perf::gBlockSum = (omw::wg::perf::gBlockSum ^ (std::uint64_t(g) << 56 | std::uint64_t(bi) << 48))
                            * 0x100000001b3ull
                        ^ omw::wg::perf::wordHash(uniformRing.mirrors[chunk].data() + offset, b.size);
                    if (omw::wg::perf::gBlockSumLog)
                        std::fprintf(omw::wg::perf::gBlockSumLog, "F %u %zu %016llx\n", g, bi,
                            (unsigned long long)omw::wg::perf::wordHash(uniformRing.mirrors[chunk].data() + offset, b.size));
                    for (const BlockPlan::Member& mem : plan.members) // round 12: by name
                        omw::wg::perf::namedMember(mem.m->reflection.uniforms[mem.ui].name,
                            uniformRing.mirrors[chunk].data() + offset + mem.layout.offset, mem.layout.extent);
#else
                    (void)bi;
                    (void)b;
                    (void)plan;
#endif
                    WGPUBuffer ringBuffer = uniformRing.buffers[chunk];
                    dynamicOffsets.push_back(static_cast<std::uint32_t>(offset));
                    key.push_back(reinterpret_cast<std::uintptr_t>(ringBuffer));
                };

                for (std::size_t bi = 0; bi < info.blocks.size(); ++bi)
                {
                    const ReflectedBlock& b = info.blocks[bi];
                    BlockPlan& plan = plans[bi];
                    // The block is the program's mirror of its last values (GL keeps a uniform per
                    // program): OT3-1023 writes each asked member straight into it (wg_uniforms.hpp)
                    // and keeps whether a byte changed, which is what comparing the whole block said.
                    std::uint8_t* block = plan.last.data();
                    bool changed = false;
                    std::vector<std::uint32_t>& pending = scratchPending; // OT3-1029 (round 9): asks to write
                    pending.clear();
                    // OT3-983: a name the GL compiler dropped is never read: not asked for at all (the
                    // block keeps its bytes), counted as unused (scene_logic skipUniformAsk).
                    // OT3-1023: the GL verdict is the member's own (asked until the program says).
                    // OT3-1025: the verdicts decide the block's batch once they are all known.
                    if (!plan.listed || plan.unknown)
                    {
                        flushUnused(plan); // (counted with the names it had)
                        plan.unusedGen = 0;
                        listBlock(plan, inputs);
                    }
                    // OT3-1029 (round 9): each draw counts the block's unused names the program never set
                    // (one noteMiss each, ~17 an objects draw); they change only when the program sets
                    // a name the first time (setGen) or the block is listed again, so the draws are
                    // counted here and added once per name (flushUnused: then, and at the frame's end).
                    if (plan.unusedGen != prog.setGen)
                    {
                        flushUnused(plan);
                        plan.unusedLive.clear();
                        for (const std::uint32_t id : plan.unused)
                            if (!prog.wasSet(id))
                                plan.unusedLive.push_back(id);
                        plan.unusedGen = prog.setGen;
                    }
                    if (!plan.unusedLive.empty() && plan.unusedDraws++ == 0)
                        unusedPlans.push_back(&plan);
                    // OT3-1514 (BR1): the slice the last full bind bound for this block, again: its asks would
                    // all find their last write's token (nothing applied since). The unfound ones are counted
                    // as member() counts them, so the misses per frame are the full path's.
                    if (fast)
                        if (const omw::wg::perf::LastBind::Block* lb = lastBind.reusableBlock(g, bi))
                        {
                            for (const std::uint32_t k : plan.unfound)
                            {
                                const BlockPlan::Member& mem = plan.members[plan.asked[k]];
                                if (prog.wasSet(mem.id))
                                    continue;
                                if (const std::uint8_t seen = mem.m->uniformLogged[mem.ui])
                                    noteMiss(false, static_cast<MissKind>(seen - 1), mem.id);
                            }
                            perf.uniformsSame += plan.foundCount;
                            ++perf.uniformBlocks;
                            ++perf.fastBindBlocks;
                            bindSlice(bi, b, plan, lb->chunk, lb->offset);
                            continue;
                        }
                    // OT3-983: every uniform by the scene's name id: the bridge resolves a name once,
                    // not per draw. OT3-1025: the block's asks in one call.
                    const std::size_t asked = plan.asked.size();
                    perf.uniformLookups += asked;
                    plan.batch.sparse = false; // OT3-1029: only an implementation that kept the batch says so
                    // OT3-1029 (round 8): the per-draw matrices' block straight from the draw's state: the
                    // answers the batch would give (each new every draw: the builtins are always asked
                    // again), without it. Its memo then holds nothing (another path's answers are in `answers`).
                    DrawInputs::DrawMatrices dm;
                    bool direct = false; // OT3-1029 (round 11): for a kept draw's record
                    if (asked && plan.matrices && inputs.drawMatrices(dm))
                    {
                        direct = true;
                        for (std::size_t k = 0; k < asked; ++k)
                        {
                            UniformValue& v = plan.answers[k];
                            const std::uint8_t which = plan.matrix[k];
                            v.floats = which == 0 ? dm.modelView : which == 1 ? dm.modelViewProjection : dm.normal;
                            v.ints = nullptr;
                            v.count = which == 2 ? 9 : 16;
                            v.token = which == 2 ? dm.normalToken : 0;
                            plan.found[k] = v.floats != nullptr;
                        }
                        plan.batch.owner = nullptr;
                        ++perf.drawBlocksDirect;
                    }
                    else if (asked)
                        inputs.uniformsId(plan.asks.data(), asked, plan.answers.data(), plan.found.get(), plan.batch);
                    // One ask of the batch: kept (its last write's token), written, or not found (the
                    // program's last value kept, its miss counted).
                    std::uint64_t same = 0, written = 0;
                    bool untokened = false; // OT3-1514: an answer every draw asks again (a builtin matrix)
                    auto member = [&](std::size_t k, bool missesToo) {
                        BlockPlan::Member& mem = plan.members[plan.asked[k]];
                        const UniformValue& v = plan.answers[k];
                        const bool found = plan.found[k];
                        if (found && v.token == 0)
                            untokened = true;
                        // OT3-1025: the values of the member's last write (its token): its bytes are
                        // already in the mirror, nothing to compare (and it was marked set then).
                        if (found && omw::wg::uniforms::sameToken(mem.token, v.token))
                        {
                            ++same;
                            return;
                        }
                        const std::uint32_t id = mem.id;
                        Module* m = mem.m;
                        const std::uint32_t ui = mem.ui;
                        const ReflectedUniform& u = m->reflection.uniforms[ui];
                        if (!found)
                        {
                            if (!missesToo)
                                return;
                            // keeps the program's last value (the mirror), as GL does
                            if (!prog.wasSet(id))
                            {
                                // OT3-982: unused by the GL program, read at GL's default by it too, or
                                // a real miss: classified (and logged) once per module uniform, the
                                // kind cached in uniformLogged (kind + 1), then counted by name id.
                                std::uint8_t& seen = m->uniformLogged[ui];
                                if (!seen)
                                {
                                    const MissKind kind = classifyMiss(inputs.glBinding(u.name));
                                    seen = static_cast<std::uint8_t>(static_cast<std::uint8_t>(kind) + 1);
                                    logOnce("uniform:" + u.name + m->path,
                                        "[gpu] uniform not found: " + u.name + " in " + m->path + " ("
                                            + (kind == MissKind::Unused ? "inactive in the GL program: unused"
                                                    : kind == MissKind::GlDefault
                                                    ? "never set on the GL program either: 0, the GL default"
                                                    : "MISSING: the GL program has a value or none could be read")
                                            + ")");
                                }
                                noteMiss(false, static_cast<MissKind>(seen - 1), id);
                            }
                            return;
                        }
                        // OT3-1029 (round 9): written below, once the frame's slices were looked at.
                        pending.push_back(static_cast<std::uint32_t>(k));
                        ++written;
                    };
                    // OT3-1029 (round 7): a sparse batch (the bridge kept it: OT3-1025/1029) is gone through
                    // at the asks it answered again (the builtins, the locations the WebGPU leaf applied)
                    // and at the unfound ones (their misses are counted every draw): every other ask is
                    // found with its last write's token, which the whole loop would only count as `same`.
                    if (asked && plan.batch.sparse && plan.tracked)
                    {
                        bool flipped = false;
                        for (std::size_t j = 0; j < plan.batch.answeredCount; ++j)
                        {
                            const std::size_t k = plan.batch.answered[j];
                            const bool found = plan.found[k];
                            if (found != (plan.wasFound[k] != 0))
                            {
                                plan.wasFound[k] = found ? 1 : 0;
                                plan.foundCount += found ? 1 : std::size_t(-1);
                                flipped = true;
                            }
                            member(k, false);
                        }
                        if (flipped)
                        {
                            plan.unfound.clear();
                            for (std::size_t k = 0; k < asked; ++k)
                                if (!plan.wasFound[k])
                                    plan.unfound.push_back(static_cast<std::uint32_t>(k));
                        }
                        for (const std::uint32_t k : plan.unfound)
                            member(k, true);
                        same = plan.foundCount - written; // the kept asks and the answered ones unchanged
                        ++perf.uniformBatchesSparse;
                    }
                    else
                    {
                        for (std::size_t k = 0; k < asked; ++k)
                            member(k, true);
                        plan.wasFound.resize(asked);
                        plan.unfound.clear();
                        plan.foundCount = 0;
                        for (std::size_t k = 0; k < asked; ++k)
                        {
                            plan.wasFound[k] = plan.found[k] ? 1 : 0;
                            if (plan.found[k])
                                ++plan.foundCount;
                            else
                                plan.unfound.push_back(static_cast<std::uint32_t>(k));
                        }
                        plan.tracked = true;
                    }
                    // OT3-1029 (round 9): what `last` holds once the asks are written, member by member; then a
                    // slice this frame already holds with the same idents (this layout's block of another
                    // program: the light list a run of several programs shares, a material drawn again) is
                    // bound and its bytes taken into the mirror, instead of writing, copying and uploading.
                    // Looked for only when this block has written something new or has no slice this frame.
                    const omw::wg::perf::BlockSliceCache::Slice* hit = nullptr;
                    if (plan.layoutId && !plan.matrices)
                        for (const std::uint32_t k : pending)
                            noteIdent(plan, plan.asked[k], plan.answers[k]);
                    if ((!pending.empty() || plan.memo.serial != frameSerial) && plan.sliceable())
                        hit = blockSlices.find(plan.layoutId, plan.identHash, plan.idents.data(), plan.idents.size(), frameSerial);
                    if (hit)
                    {
                        if (!pending.empty()) // (nothing new: the mirror already holds those bytes)
                            std::memcpy(block, uniformRing.mirrors[hit->chunk].data() + hit->offset, b.size);
                        for (const std::uint32_t k : pending)
                        {
                            BlockPlan::Member& mem = plan.members[plan.asked[k]];
                            mem.token = plan.answers[k].token; // as writeAnswer keeps it
                            prog.markSet(mem.id);
                        }
                    }
                    else
                        for (const std::uint32_t k : pending)
                        {
                            // OT3-1023: what packUniformFloats/Ints did to a copy of the block, done to the
                            // block itself; true when a byte changed. OT3-1025: and the answer's token kept.
                            BlockPlan::Member& mem = plan.members[plan.asked[k]];
                            const UniformValue& v = plan.answers[k];
                            const ReflectedUniform& u = mem.m->reflection.uniforms[mem.ui];
                            changed |= omw::wg::uniforms::writeAnswer(u, mem.layout, mem.token, v.floats, v.ints, v.count,
                                v.token, block, b.size, blockScratch.data());
                            prog.markSet(mem.id);
                        }
                    perf.uniformsSame += same;
                    ++perf.uniformBlocks;
                    // OT3-983: the same bytes this block already put in the ring this frame (a
                    // static material drawn again, the sky, the GUI, post passes): that slice again.
                    std::uint32_t chunk = 0;
                    std::uint64_t offset = 0;
                    if (hit)
                    {
                        chunk = hit->chunk;
                        offset = hit->offset;
                        plan.memo.remember(frameSerial, chunk, offset);
                        ++perf.uniformSlices;
                    }
                    else if (plan.memo.reusable(frameSerial, !changed))
                    {
                        chunk = plan.memo.chunk;
                        offset = plan.memo.offset;
                        ++perf.uniformBlocksReused;
                    }
                    else
                    {
                        // OT3-967: a full ring chains another buffer, so this fails only at the cap.
                        const std::optional<RingSlice> off = ringAlloc(uniformRing, b.size);
                        if (!off)
                        {
                            plan.memo = omw::wg::perf::BlockMemo(); // `last` moved on: no slice holds it
                            return false;
                        }
                        chunk = off->chunk;
                        offset = off->offset;
                        perf.uniformBytes += b.size;
                        std::memcpy(uniformRing.mirrors[off->chunk].data() + off->offset, block, b.size);
                        plan.memo.remember(frameSerial, chunk, offset);
                        if (plan.sliceable()) // OT3-1029 (round 9): for the frame's blocks of this layout
                            blockSlices.keep(plan.layoutId, plan.identHash, plan.idents.data(), plan.idents.size(),
                                frameSerial, chunk, offset);
                    }
                    if (recording)
                        recordKeptBlock(prog, g, bi, b, plan, direct);
                    // OT3-1514 (BR1): bound again by a same-state draw unless it holds the per-draw matrices or
                    // an answer without a token (asked again every draw), or its unfound asks are not tracked.
                    if (capture)
                        lastBind.block(g, bi, !plan.matrices && !direct && !untokened && plan.tracked, chunk, offset);
                    bindSlice(bi, b, plan, chunk, offset);
                }
#ifdef OMW_WGPU_BLOCK_SUM
                omw::wg::perf::namedFold();
#endif
                // OT3-1029 (round 7): a texture group (the scene pass's: a compute pass and a group with
                // blocks or storage textures take the path below alone) asks its units in one batch and
                // binds the bind group it found before for the same sources on them (TextureBindMemo):
                // no texture, sampler, key or bind group lookup. Otherwise it is resolved below with
                // those units and sources, and kept when nothing in it can change without a version.
                Program::TextureGroupPlan* tp = nullptr;
                bool keepGroup = false;
                if (rp && info.blocks.empty() && info.storage.empty() && !info.textures.empty())
                {
                    tp = &prog.texturePlan(g);
                    if (!tp->listed)
                        listTextureGroup(*tp, prog, g, info, inputs);
                    if (!tp->listed)
                        tp = nullptr;
                }
                if (tp)
                {
                    const std::size_t n = tp->asks.size();
                    perf.uniformLookups += n;
                    if (n)
                        inputs.uniformsId(tp->asks.data(), n, tp->answers.data(), tp->found.get(), tp->batch);
                    for (std::size_t k = 0; k < n; ++k)
                    {
                        const std::uint32_t ti = tp->asking[k];
                        const UniformValue& v = tp->answers[k];
                        const bool haveUnit = tp->found[k] && v.ints && v.count >= 1;
                        const std::uint32_t unit
                            = samplerChoice(info.textures[ti].unit, haveUnit, haveUnit ? v.ints[0] : -1, tp->gl[ti]).unit;
                        const TextureSource* src = inputs.texture(unit);
                        tp->units[ti] = unit;
                        tp->srcs[ti] = src;
                        tp->now[k] = src ? omw::wg::perf::TextureBindMemo::Source{ src, src->version, src->width, src->height }
                                         : omw::wg::perf::TextureBindMemo::Source{};
                    }
                    if (const omw::wg::perf::TextureBindMemo::Entry* e
                        = tp->memo.find(tp->now.data(), n, texGen, bindGroupEpoch))
                    {
                        // OT3-1029 (round 9): its notes replayed (the misses it counted when resolved) once per
                        // run of entries with the same notes, as many times as draws (flushTextureNotes).
                        if (!(tp->pendingDraws && tp->pendingNotes == e->notes))
                        {
                            flushTextureNotes(*tp);
                            tp->pendingNotes = e->notes;
                        }
                        if (!e->notes.empty() && tp->pendingDraws++ == 0 && !tp->queued)
                        {
                            tp->queued = true;
                            notedGroups.emplace_back(&prog, g);
                        }
                        ++perf.textureGroupMemo;
                        if (recording)
                            recordKeptTextures(*tp, info, e->bindGroup, e->notes);
                        if (capture) // OT3-1514 (BR1)
                            lastBind.textures(g, e->bindGroup, e->notes);
                        WGPUBindGroup kept = static_cast<WGPUBindGroup>(e->bindGroup);
                        if (encState.bindGroup(g, kept, nullptr, 0))
                            passSetBindGroup(g, kept, 0, nullptr);
                        continue;
                    }
                    keepGroup = true;
                    tp->notes.clear();
                    noteRecord = &tp->notes;
                }
                // OpenMW sets each map's unit per material through the GLSL sampler uniform
                // (diffuseMap = 0, normalMap = 1, ...): read it by name (WG5 contract), by id.
                auto unitOf = [&](std::uint32_t id, const std::string& name, std::uint32_t reflected) {
                    UniformValue v;
                    ++perf.uniformLookups;
                    const bool have = inputs.uniformId(id, name, v) && v.ints && v.count >= 1;
                    return textureUnitFor(reflected, have, have ? v.ints[0] : -1);
                };
                // OT3-983: a sampler named as its texture, with the same declaration index (every
                // GLSL sampler2D is both), reuses the texture's unit and source instead of asking again.
                struct UnitMemo
                {
                    std::uint32_t id;
                    std::uint32_t reflected;
                    const TextureSource* src;
                };
                UnitMemo memo[16];
                std::size_t memoCount = 0;
                for (std::size_t ti = 0; ti < info.textures.size(); ++ti)
                {
                    const ReflectedTexture& t = info.textures[ti];
                    const std::uint32_t id = info.textureIds[ti];
                    // OT3-982: the unit as GL reads it (samplerChoice): a sampler the GL compiler
                    // dropped gets the declared type's default without a lookup, an unset one unit 0.
                    // Shadow (comparison) samplers GL reads keep their own path (planShadowBinding).
                    // OT3-1029 (round 7): the verdicts listed with the group's asks when it has a plan.
                    const GlBinding gl = tp ? tp->gl[ti] : samplerVerdict(prog, g, ti, t, inputs);
                    if (gl == GlBinding::Inactive)
                    {
                        if (memoCount < 16)
                            memo[memoCount++] = { id, t.unit, nullptr };
                        else
                            keepGroup = false; // a sampler of this name would ask its own unit
                        noteMiss(true, MissKind::Unused, id);
                        key.push_back(reinterpret_cast<std::uintptr_t>(defaultTexture(t.dim, t.sample).view));
                        continue;
                    }
                    std::uint32_t unit = 0;
                    const TextureSource* src = nullptr;
                    if (tp)
                    {
                        // OT3-1029: asked in the group's batch above
                        unit = tp->units[ti];
                        src = tp->srcs[ti];
                    }
                    else
                    {
                        UniformValue unitValue;
                        ++perf.uniformLookups;
                        const bool haveUnit = inputs.uniformId(id, t.name, unitValue) && unitValue.ints && unitValue.count >= 1;
                        unit = samplerChoice(t.unit, haveUnit, haveUnit ? unitValue.ints[0] : -1, gl).unit;
                        src = inputs.texture(unit);
                    }
                    if (volatileSource(src))
                        keepGroup = false;
                    if (memoCount < 16)
                        memo[memoCount++] = { id, t.unit, src };
                    else
                        keepGroup = false;
                    // WG9: shadow maps (cascade layers, the fake/fallback maps) by planShadowBinding.
                    const Tex* tex
                        = usesShadowPath(src, t.sample) ? shadowTexture(src, t.dim, t.sample, t.name) : textureFor(src);
                    if (!tex)
                    {
                        // OT3-248: which sampler, on which unit, and why (the counter alone said 270).
                        // OT3-983: formatted only the first time this (sampler, unit, source) misses.
                        // OT3-982: and classified then (whether GL uses that sampler at all: an inactive
                        // sampler is the reflectionMap/lastShader/opaqueDepthTex lib/core/fragment.glsl
                        // declares in every scene shader), the kind cached under the same key.
                        bool firstMiss = false;
                        const MissKind kind = missKinds.get(omw::wg::perf::mixKey(
                                                                id, unit, static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(src))),
                            firstMiss, [&] {
                                UniformValue uv;
                                const bool unitSet = inputs.uniformId(id, t.name, uv) && uv.ints && uv.count >= 1;
                                return unitSet ? MissKind::Missing : classifyMiss(inputs.glBinding(t.name));
                            });
                        if (firstMiss)
                        {
                            UniformValue uv;
                            const bool unitSet = inputs.uniformId(id, t.name, uv) && uv.ints && uv.count >= 1;
                            logOnce("missingtex:" + t.name + ":" + std::to_string(unit) + (src ? src->name : std::string()),
                                "[gpu] texture missing: sampler '" + t.name + "' unit " + std::to_string(unit)
                                    + (unitSet ? " (sampler uniform set)" : " (sampler uniform unset: declaration index)")
                                    + (src ? ", bound '" + src->name + "' not uploadable" : ", nothing bound on the unit")
                                    + " [" + missKindName(kind) + "]");
                        }
                        noteMiss(true, kind, id);
                        tex = &defaultTexture(t.dim, t.sample);
                    }
                    else if (!sampleTypeAccepts(t.sample, tex->format))
                    {
                        // OT3-984: what the unit holds cannot be bound as declared -- a depth render
                        // target ("omw-rtt") under a filterable float sampler (s992 on 79e64d78, after
                        // each local map pass: binding 6 of a fragment group) -- and binding it anyway
                        // invalidates the bind group and the frame's whole command buffer. GL samples
                        // it (a depth texture reads as .r through any sampler2D), WebGPU cannot: the
                        // default is bound, counted as a miss and named once (sampler, unit, source,
                        // format, module), so the run says which binding it was.
                        UniformValue uv;
                        const bool unitSet = inputs.uniformId(id, t.name, uv) && uv.ints && uv.count >= 1;
                        const MissKind kind = unitSet ? MissKind::Missing : classifyMiss(inputs.glBinding(t.name));
                        const Module* mod = g == 2 ? prog.vs.get() : prog.fs.get();
                        logOnce("sampletype:" + t.name + ":" + std::to_string(unit) + (src ? src->name : std::string()),
                            std::string("[gpu] texture not bindable as declared: sampler '") + t.name + "' ("
                                + sampleTypeName(t.sample) + ") binding " + std::to_string(t.binding) + " unit "
                                + std::to_string(unit)
                                + (unitSet ? " (sampler uniform set)" : " (sampler uniform unset: declaration index)")
                                + ", bound '" + (src ? src->name : std::string("?")) + "' " + formatName(tex->format)
                                + (src && src->renderTarget ? " render target" : "") + " in "
                                + (mod ? mod->path : std::string("?")) + ": default bound [" + missKindName(kind) + "]");
                        noteMiss(true, kind, id);
                        tex = &defaultTexture(t.dim, t.sample);
                    }
                    else if (src && glReadsIncompleteDepth(t.sample, tex->format, src->shadowCompare, src->sampler))
                    {
                        // OT3-1012: WebGL2 reads this depth texture (LINEAR, no compare mode) as
                        // incomplete, (0,0,0,1): the water's refractionDepthMap is the far plane
                        // there, so WebGPU binds the same. Named once; GL parity, not a miss.
                        logOnce("glincomplete:" + t.name + ":" + src->name,
                            "[gpu] depth texture '" + src->name + "' under sampler '" + t.name
                                + "' is incomplete on WebGL2 (filter not NEAREST, no compare mode): bound as (0,0,0,1)");
                        tex = &glIncompleteTexture(t.dim);
                    }
                    key.push_back(reinterpret_cast<std::uintptr_t>(tex->view));
                }
                for (std::size_t si = 0; si < info.samplers.size(); ++si)
                {
                    const ReflectedSampler& s = info.samplers[si];
                    const std::uint32_t id = info.samplerIds[si];
                    const TextureSource* src = nullptr;
                    bool found = false;
                    for (std::size_t k = 0; k < memoCount && !found; ++k)
                        if (memo[k].id == id && memo[k].reflected == s.unit)
                        {
                            src = memo[k].src;
                            found = true;
                        }
                    if (!found)
                    {
                        src = inputs.texture(unitOf(id, s.name, s.unit));
                        keepGroup = false; // OT3-1029: a unit of its own, not among the group's sources
                    }
                    // OT3-1025: with nothing on its unit (a sampler the GL compiler dropped, ~4 an
                    // objects draw) a binding's sampler depends on its declaration only: found once
                    // per program group (samplers and shadow samplers are never released).
                    WGPUSampler* fixed = src ? nullptr : &prog.unboundSampler(g, si);
                    WGPUSampler smp = fixed ? *fixed : nullptr;
                    if (!smp)
                    {
                        const SamplerDesc desc = src ? src->sampler : SamplerDesc();
                        if (s.comparison && usesShadowPath(src, TextureSample::Depth))
                        {
                            omw::wg::shadows::CascadeSlot slot;
                            smp = shadowSampler(shadowBinding(src, TextureDim::D2, TextureSample::Depth, slot).compare);
                        }
                        else
                            smp = samplerFor(s.nonFiltering ? nonFilteringSampler(desc) : desc, s.comparison);
                        if (fixed)
                            *fixed = smp;
                    }
                    key.push_back(reinterpret_cast<std::uintptr_t>(smp));
                }
                for (const ReflectedStorageTexture& s : info.storage)
                {
                    const Tex* tex = textureFor(inputs.texture(s.unit));
                    if (!tex)
                        return false;
                    key.push_back(reinterpret_cast<std::uintptr_t>(tex->attachView));
                }

                const WGPUBindGroup bg = bindGroupFor(prog, g, info, key, entries);
                if (tp)
                {
                    // OT3-1029 (round 7): this bind group for these sources, at these generations (the
                    // lookups above may have moved them: a texture created, released views purged).
                    noteRecord = nullptr;
                    if (keepGroup)
                        tp->memo.keep(tp->now.data(), tp->asks.size(), texGen, bindGroupEpoch, bg, tp->notes);
                    if (capture && keepGroup) // OT3-1514 (BR1): the next draw finds it kept: bound as that hit
                        lastBind.textures(g, bg, tp->notes);
                }
                // OT3-1029 (round 11): a kept draw binds this group again as a texture group kept with its
                // sources, or as blocks only (looked up again from the frame's slices); nothing else.
                if (recording)
                {
                    if (tp && keepGroup)
                        recordKeptTextures(*tp, info, bg, tp->notes);
                    else if (!info.textures.empty() || !info.samplers.empty() || !info.storage.empty() || !rp)
                    {
                        recordFail = true;
                        recordWhy = omw::wg::perf::Unkept::Block;
                    }
                    else
                        recording->groups.emplace_back();
                }
                // Dynamic offsets go in binding order; info.blocks is sorted by binding.
                // OT3-983: a render pass skips a group it already has bound with these offsets.
                if (rp)
                {
                    // OT3-1017: rp is always the scene pass (Scene::draw): through its recorder.
                    if (encState.bindGroup(g, bg, dynamicOffsets.data(), dynamicOffsets.size()))
                        passSetBindGroup(g, bg, dynamicOffsets.size(), dynamicOffsets.data());
                }
                else
                {
                    ++perf.encoderCalls;
                    wgpuComputePassEncoderSetBindGroup(cp, g, bg, dynamicOffsets.size(), dynamicOffsets.data());
                }
            }
            // OT3-1514 (BR1): at the generations the lookups above may have moved.
            if (capture)
                lastBind.commit(omw::wg::perf::LastBind::Key{ &prog, rp, frameSerial, bindGroupEpoch, texGen });
            if (fast)
                ++perf.fastBinds;
            if (rp)
                ++omw::wg::perf::gPassBinds; // OT3-2367
            return true;
        }

        // ---- indices ------------------------------------------------------------------------
        // An index buffer for one primitive set (converted when WebGPU lacks its mode, uint8
        // widened to uint16). Null for a DrawArrays that draws natively.
        const IndexBuf* indicesFor(const PrimitiveSource& p)
        {
            const bool convert = needsIndexConversion(p.glMode);
            if (!p.indices && !convert)
                return nullptr;
            auto it = indexBuffers.find(p.id);
            if (it != indexBuffers.end() && it->second.version == p.version)
                return &it->second;

            if (it != indexBuffers.end() && genListener)
                genListener->geometryGone(p.id);
            scratchIndices.clear();
            std::vector<std::uint32_t> in;
            if (p.indices)
            {
                in.resize(p.count);
                for (std::uint32_t i = 0; i < p.count; ++i)
                    in[i] = p.glType == Gl::UNSIGNED_BYTE ? static_cast<const std::uint8_t*>(p.indices)[i]
                        : p.glType == Gl::UNSIGNED_SHORT  ? static_cast<const std::uint16_t*>(p.indices)[i]
                                                          : static_cast<const std::uint32_t*>(p.indices)[i];
            }
            convertIndices(p.glMode, p.indices ? in.data() : nullptr, p.first, p.count, scratchIndices);
            std::uint32_t maxIndex = 0;
            for (std::uint32_t i : scratchIndices)
                maxIndex = std::max(maxIndex, i);

            IndexBuf b;
            b.version = p.version;
            b.glMode = p.glMode;
            b.count = static_cast<std::uint32_t>(scratchIndices.size());
            b.format = indexFormatFor(maxIndex);
            std::vector<std::uint8_t> bytes;
            if (b.format == IndexFormat::Uint16)
            {
                bytes.resize(scratchIndices.size() * 2);
                for (std::size_t i = 0; i < scratchIndices.size(); ++i)
                {
                    const std::uint16_t v = static_cast<std::uint16_t>(scratchIndices[i]);
                    std::memcpy(bytes.data() + i * 2, &v, 2);
                }
            }
            else
            {
                bytes.resize(scratchIndices.size() * 4);
                std::memcpy(bytes.data(), scratchIndices.data(), bytes.size());
            }
            // OT3-1020: into the index arena of the format (rewritten in place when the new list fits
            // its range in the same format; else the range is freed, held until the frame's submit),
            // or a buffer of its own when the arenas are off or full.
            const std::uint64_t padded = alignUp64(std::max<std::size_t>(bytes.size(), 4), 4);
            IndexBuf* old = it != indexBuffers.end() ? &it->second : nullptr;
            if (arenaMode == 1 && padded <= indexArena(b.format).max / 4)
            {
                if (old && old->range.valid() && old->format == b.format && old->range.size >= padded)
                    b.range = old->range;
                else
                {
                    if (old)
                        freeIndexStorage(*old);
                    if (const auto r = arenaAlloc(indexArena(b.format), padded, 4))
                        b.range = *r;
                }
            }
            if (b.range.valid())
            {
                b.size = b.range.size;
                b.firstIndex = omw::wg::arena::firstIndexOf(b.range.offset, b.format == IndexFormat::Uint32 ? 4 : 2);
                if (!bytes.empty())
                    writeBuffer(indexArena(b.format).buffer, b.range.offset, bytes.data(), bytes.size());
                return &(indexBuffers[p.id] = b);
            }
            if (old && old->range.valid())
                freeIndexStorage(*old); // was in an arena: a buffer of its own now
            if (old && old->buffer && old->size >= bytes.size())
                b.buffer = old->buffer, b.size = old->size;
            else
            {
                if (old && old->buffer)
                    releaseBuffer(old->buffer);
                b.size = padded;
                b.buffer = createBuffer(b.size, WGPUBufferUsage_Index, "omw-index");
            }
            if (!bytes.empty())
                writeBuffer(b.buffer, 0, bytes.data(), bytes.size());
            return &(indexBuffers[p.id] = b);
        }
    };

    // ---- OT3-2587: the door for the new path (wgpu_scene_gen.hpp) -----------------------------------------------------
    struct Scene::Impl::Gen final : GenAccess
    {
        explicit Gen(Impl& scene)
            : I(scene)
        {
        }

        Has texture(const void* id, WGPUTextureView& view) override
        {
            const auto it = I.textures.find(id);
            if (it == I.textures.end() || !it->second.view)
                return Has::No;
            const Tex& t = it->second;
            if (t.shape.dim != static_cast<std::uint32_t>(TextureDim::D2) || t.shape.renderTarget
                || !sampleTypeAccepts(TextureSample::Float, t.format))
                return Has::Never;
            view = t.view;
            return Has::Yes;
        }
        WGPUSampler sampler(const SamplerDesc& d) override { return I.samplerFor(d, false); }

        // As bindResources resolves one texture and one sampler of a group.
        void passMap(const TextureSource* src, TextureDim dim, TextureSample sample, std::string_view name,
            WGPUTextureView& view, WGPUSampler& smp) override
        {
            const bool compares = sample == TextureSample::Depth;
            view = nullptr;
            smp = nullptr;
            const Tex* tex = nullptr;
            if (I.usesShadowPath(src, sample))
            {
                tex = I.shadowTexture(src, dim, sample, std::string(name));
                if (compares)
                {
                    omw::wg::shadows::CascadeSlot slot;
                    smp = I.shadowSampler(I.shadowBinding(src, TextureDim::D2, TextureSample::Depth, slot).compare);
                }
            }
            else
            {
                tex = I.textureFor(src);
                if (tex && !sampleTypeAccepts(sample, tex->format))
                    tex = nullptr;
                else if (tex && glReadsIncompleteDepth(sample, tex->format, src->shadowCompare, src->sampler))
                    tex = &I.glIncompleteTexture(dim);
            }
            if (!tex)
                tex = &I.defaultTexture(dim, sample);
            view = tex->view;
            if (!smp)
                smp = I.samplerFor(src ? src->sampler : SamplerDesc(), compares);
        }

        Has mesh(const void* geometry, std::uint64_t version, const void* primitive, std::uint32_t primitiveVersion,
            MeshPlace& out) override
        {
            const auto v = I.vertexBuffers.find(geometry);
            const auto n = I.indexBuffers.find(primitive);
            if (v == I.vertexBuffers.end() || n == I.indexBuffers.end())
                return Has::No;
            const VertexBuf& g = v->second;
            const IndexBuf& b = n->second;
            if (g.version != version || b.version != primitiveVersion || !(g.buffer || g.range.valid())
                || !(b.buffer || b.range.valid()))
                return Has::No;
            if (!g.layout.perInstance.empty())
                return Has::Never;
            out.vertices = I.vertexBufferOf(g);
            out.vertexStride = g.stride;
            out.drawStride = g.layout.drawStride;
            // As Scene::draw binds them.
            out.baseVertex = g.range.valid() ? omw::wg::arena::baseVertexOf(g.range.offset, g.stride) : 0;
            out.perDrawOffset = (g.range.valid() ? g.range.offset : 0) + g.perDrawAt;
            out.indices = I.indexBufferOf(b);
            out.firstIndex = b.firstIndex;
            out.indexCount = b.count;
            out.indexFormat = b.format;
            out.topology = topologyFor(b.glMode);
            out.perVertex = &g.layout.perVertex;
            out.perDraw = &g.layout.perDraw;
            out.perVertexSlots = &g.layout.perVertexSlots;
            out.perDrawSlots = &g.layout.perDrawSlots;
            return out.topology == Topology::Unsupported ? Has::Never : Has::Yes;
        }
        WGPUBuffer constantAttribute() const override { return I.constantAttrib; }

        const PassShape& mainPass() const override { return shape; }
        WGPURenderPassEncoder takePass() override
        {
            if (!I.pass || I.passMuted)
                return nullptr;
            I.flushPass();
            const bool same = shape.serial && shape.colors == I.passColor && shape.colorCount == I.passColorCount
                && shape.opaqueAlpha == I.passOpaqueAlpha && shape.samples == I.passSamples && shape.depth == I.passDepth
                && shape.conv.reversedZ == I.passConv.reversedZ && shape.conv.flipY == I.passConv.flipY;
            if (!same)
            {
                shape.colors = I.passColor;
                shape.colorCount = I.passColorCount;
                shape.opaqueAlpha = I.passOpaqueAlpha;
                shape.samples = I.passSamples;
                shape.depth = I.passDepth;
                shape.conv = I.passConv;
                ++shape.serial;
            }
            shape.width = static_cast<std::uint32_t>(I.passViewport[2]);
            shape.height = static_cast<std::uint32_t>(I.passViewport[3]);
            return I.pass;
        }
        WGPURenderPassEncoder takeDepthPass(DepthPass& out) override
        {
            if (!I.pass || I.passMuted || I.passColorCount != 0 || I.passDepth == TexFormat::Undefined)
                return nullptr;
            I.flushPass();
            out.depth = I.passDepth;
            out.samples = static_cast<std::uint8_t>(I.passSamples);
            out.conv = I.passConv;
            return I.pass;
        }
        void givePass() override
        {
            I.encState.reset();
            I.lastBind.invalidate();
        }
        void listen(Listener* l) override { I.genListener = l; }

        Impl& I;
        PassShape shape;
    };

    GenAccess* Scene::gen(bool make)
    {
        if (!mImpl->gen && make)
            mImpl->gen = std::make_unique<Impl::Gen>(*mImpl);
        return mImpl->gen.get();
    }

    WGPUVertexFormat wgpuFormat(VertexFormat f) { return toWgpu(f); }
    WGPUTextureFormat wgpuFormat(TexFormat f) { return toWgpu(f); }
    WGPUIndexFormat wgpuFormat(IndexFormat f) { return toWgpu(f); }
    WGPUCompareFunction wgpuCompare(CompareFunc c) { return toWgpu(c); }
    WGPUPrimitiveTopology wgpuTopology(Topology t) { return toWgpu(t); }
    WGPUTextureViewDimension wgpuDimension(TextureDim d) { return toWgpu(d); }
    WGPUTextureSampleType wgpuSample(TextureSample s) { return toWgpu(s); }

    // ---- Scene -----------------------------------------------------------------------------------
    Scene::Scene()
        : mImpl(std::make_unique<Impl>())
    {
    }

    Scene& Scene::instance()
    {
        static Scene s;
        return s;
    }

    bool Scene::ready() const
    {
        return omw::wg::device() != nullptr;
    }

    std::size_t Scene::prepare(std::size_t most)
    {
        if (!ready())
            return 0;
        PrewarmState& st = prewarmState();
        mImpl->prewarmTick(); // reads the lists, which sets the limit, and starts a frame's share
        const std::size_t limit = st.inFlight;
        st.inFlight = std::max(limit, most);
        mImpl->prewarmTick();
        st.inFlight = limit;
        return st.started;
    }

    bool Scene::drawTimedNext() const
    {
        return mImpl->drawTimes.timedNext();
    }

    bool Scene::inFrame() const
    {
        return mImpl->frameOpen;
    }

    void Scene::samplersChanged()
    {
        ++mImpl->texGen;
        mImpl->moved.all();
        if (mImpl->genListener)
            mImpl->genListener->samplersChanged();
    }

    bool Scene::pictureWaiting() const
    {
        return mImpl->pictureWaiting;
    }

    std::uint64_t Scene::waitingDraws() const
    {
        return mImpl->pipelineStats.waitingDraws;
    }

    std::uint64_t Scene::deferredDraws() const
    {
        return mImpl->pipelineStats.deferredDraws;
    }

    bool Scene::textureUploaded(const TextureSource& src) const
    {
        const auto it = mImpl->textures.find(src.id);
        return it != mImpl->textures.end() && it->second.version == src.version;
    }

    bool Scene::bakedNames(const std::string& glsl, std::vector<omw::wg::gllink::Name>& out) const
    {
        out.clear();
        if (!ready() || glsl.empty())
            return false;
        const std::string hash16 = sha256Hex(glsl).substr(0, 16);
        // The clip variant of a vertex shader too: it reads the plane its base may not.
        for (const char* stage : { "vert", "frag" })
        {
            bool found = false;
            for (const char* variant : { "", ".clip" })
            {
                const std::string rel = hash16 + "." + stage + variant + ".wgsl";
                std::string code, reflect, error;
                Reflection r;
                if (!mImpl->readShader(rel, code) || !mImpl->readShader(rel + ".reflect", reflect) || !parseReflection(reflect, r, error))
                    continue;
                found = true;
                namesRead(r, code, out);
            }
            if (found)
                return true;
        }
        return false;
    }

    void Scene::setWgslRoot(std::string root)
    {
        mImpl->wgslRoot = std::move(root);
    }

    void Scene::markWarm()
    {
        if (!mImpl->pipelineStats.warm)
            std::printf("[gpu] warm: %llu pipelines before warm-up\n",
                static_cast<unsigned long long>(mImpl->pipelineStats.created));
        mImpl->pipelineStats.warm = true;
    }

    const FrameStats& Scene::lastFrameStats() const
    {
        return mImpl->last;
    }

    const PipelineStats& Scene::pipelineStats() const
    {
        return mImpl->pipelineStats;
    }

    bool Scene::beginFrame(std::uint64_t frameNumber)
    {
        Impl& I = *mImpl;
        if (I.frameOpen)
            endFrame();
        if (!omw::wg::device())
            return false;
        if (!I.rtReady)
        {
            omw::wg::rtguard::setOwner({ &I, Impl::dropTarget, Impl::capsChanged, Impl::rtFacts });
            I.rtCaps = omw::wg::rtguard::caps(); // what an earlier session had to step down to
            I.rtReady = true;
        }
        if (omw::wg::rtguard::halted())
            return false; // OT3-1822: the page is reloading
        int sw = 0, sh = 0;
        if (!omw::wg::acquireSurfaceTexture(I.surfaceTexture, sw, sh))
            return false;
        I.surfaceWidth = static_cast<std::uint32_t>(sw);
        I.surfaceHeight = static_cast<std::uint32_t>(sh);
        omw::wg::rtguard::frameOpened(); // OT3-1822: before the first use of a texture that may be poisoned
        I.surfaceView = wgpuTextureCreateView(I.surfaceTexture, nullptr);
        if (!I.presentedOnce)
        {
            omw::wg::sceneOwnsSurface();
            I.presentedOnce = true;
            I.firstFrame = frameNumber;
        }
        I.frameNumber = frameNumber;
        if (I.dumpWanted < 0)
            I.dumpWanted = EM_ASM_INT({ return /[?&]wgdump=1(&|$)/.test(location.search) ? 1 : 0; });
        if (I.passBatching < 0)
        {
            // OT3-1017: on unless ?wgbatch=0 or globalThis.__omwWgpuBatch === false (the direct path).
            const int url = EM_ASM_INT({
                var m = /[?&]wgbatch=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
                return m ? (m[1] === "1" ? 1 : 0) : -1;
            });
            const int flag = EM_ASM_INT({
                var b = globalThis.__omwWgpuBatch;
                return b === true ? 1 : b === false ? 0 : -1;
            });
            I.passBatching = omw::wg::perf::passBatchingWanted(url, flag) ? 1 : 0;
            std::printf("[gpu] pass command batching: %s\n",
                I.passBatching ? "on (the scene pass's encoder calls replayed by one JS call per pass; ?wgbatch=0 for direct calls)"
                               : "off (direct emdawnwebgpu calls: ?wgbatch=0 or __omwWgpuBatch = false)");
        }
        if (I.drawTimers < 0)
        {
            // OT3-1503 (WT1): the per-draw timers cost 0.6-0.8 ms a frame in Chrome; only a reader of
            // drawMs/gatherMs/bindMs pays for them.
            const int url = EM_ASM_INT({
                var m = /[?&]wgperf=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
                return m ? (m[1] === "1" ? 1 : 0) : -1;
            });
            const int flag = EM_ASM_INT({
                var b = globalThis.__omwWgpuPerfTimers;
                return b === true ? 1 : b === false ? 0 : -1;
            });
#ifdef OMW_TEST_HOOKS
            const int testBuild = 1;
#else
            const int testBuild = 0;
#endif
            I.drawTimers = omw::wg::perf::drawTimersWanted(url, flag, testBuild) ? 1 : 0;
            I.drawTimes.enabled = I.drawTimers == 1;
            std::printf("[gpu] draw timers: %s\n",
                I.drawTimers ? "on (drawMs/gatherMs/bindMs sampled; ?wgperf=0 to stop)"
                             : "off (drawMs/gatherMs/bindMs not measured; ?wgperf=1 to time draws)");
        }
        if (I.appearLate < 0)
        {
            const int url = EM_ASM_INT({
                var m = /[?&]wgappear=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
                return m ? (m[1] === "1" ? 1 : 0) : -1;
            });
            const int flag = EM_ASM_INT({
                var b = globalThis.__omwWgpuAppear;
                return b === true ? 1 : b === false ? 0 : -1;
            });
            I.appearLate = omw::wg::perf::passBatchingWanted(url, flag) ? 1 : 0;
            std::printf("[gpu] new things: %s\n",
                I.appearLate ? "appear when their pipeline is ready (?wgappear=0 makes two a frame on the spot)"
                             : "two pipelines a frame on the spot (?wgappear=0 or __omwWgpuAppear = false)");
        }
        if (I.fastBind < 0)
        {
            // OT3-1514 (BR1): on unless ?wgfastbind=0 or globalThis.__omwWgpuFastBind === false (every draw asks all).
            const int url = EM_ASM_INT({
                var m = /[?&]wgfastbind=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
                return m ? (m[1] === "1" ? 1 : 0) : -1;
            });
            const int flag = EM_ASM_INT({
                var b = globalThis.__omwWgpuFastBind;
                return b === true ? 1 : b === false ? 0 : -1;
            });
            I.fastBind = omw::wg::perf::fastBindWanted(url, flag) ? 1 : 0;
            std::printf("[gpu] same-state bind fast path: %s\n",
                I.fastBind ? "on (a draw under the previous draw's state asks only its matrices; ?wgfastbind=0 for all)"
                           : "off (every draw asks every uniform and texture: ?wgfastbind=0 or __omwWgpuFastBind = false)");
        }
        if (I.arenaMode < 0)
        {
            // OT3-1020: on unless ?wgarena=0 or globalThis.__omwWgpuArena === false (a buffer per
            // geometry and per primitive set, as before). Read once: geometry cached under one mode
            // keeps its storage until it is uploaded again.
            const int url = EM_ASM_INT({
                var m = /[?&]wgarena=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
                return m ? (m[1] === "1" ? 1 : 0) : -1;
            });
            const int flag = EM_ASM_INT({
                var b = globalThis.__omwWgpuArena;
                return b === true ? 1 : b === false ? 0 : -1;
            });
            I.arenaMode = omw::wg::arena::arenaWanted(url, flag) ? 1 : 0;
            for (Impl::GpuArena* a : { &I.vertexArena, &I.index16Arena, &I.index32Arena })
                a->max = omw::wg::arena::arenaCap(omw::wg::maxBufferSize());
            std::printf("[gpu] geometry arenas: %s\n",
                I.arenaMode ? "on (static vertices and indices sub-allocated in shared buffers, bound once per pass; ?wgarena=0 for a buffer each)"
                            : "off (a buffer per geometry and per primitive set: ?wgarena=0 or __omwWgpuArena = false)");
        }
        I.ensureRings(); // rewinds both rings (OT3-967: consolidated after a frame that chained)
        I.ensureOcclusion();
        I.occlusion.beginFrame();
        I.encoder = wgpuDeviceCreateCommandEncoder(omw::wg::device(), nullptr);
        I.cutter.begin(omw::wg::splitFrames());
        I.beginGpuTiming(); // OT3-1893
        I.cascades.beginFrame();
        I.postSceneThisFrame = I.postDepthResolved = false;
        I.inner = Impl::InnerPass(); // OT3-963: an inner pass never spans frames
        for (Impl::BlockPlan* p : I.unusedPlans)
            p->unusedDraws = 0; // OT3-1029 (round 9): a frame that never ended: its counts go with its stats
        I.unusedPlans.clear();
        for (const auto& [prog, g] : I.notedGroups)
        {
            Impl::Program::TextureGroupPlan& tp = prog->texturePlan(g);
            tp.pendingDraws = 0;
            tp.queued = false;
        }
        I.notedGroups.clear();
        I.stats = FrameStats();
        I.perf = omw::wg::perf::FramePerf();
        I.encState.clearCounts();
        I.frameStartMs = emscripten_get_now();
        ++I.frameSerial;
        I.clearMisses(); // OT3-982: this frame's misses by name id
        I.createdAtFrameStart = I.pipelineStats.created;
        I.waitingAtFrameStart = I.pipelineStats.waitingDraws;
        I.pipelineStats.beginFrame(frameNumber);
        I.prewarmTick(); // OT3-1792
        I.frameOpen = true;
        return true;
    }

    void Scene::endFrame()
    {
        Impl& I = *mImpl;
        if (!I.frameOpen)
            return;
        endPass();
        I.flushReads(); // WG12: the last pass's render-texture reads
        const double submitStart = emscripten_get_now();
        // One upload per ring buffer written this frame, queued before the submit that reads them.
        I.uploadRing(I.uniformRing);
        I.uploadRing(I.vertexRing);
        // WG7: this frame's occlusion queries, resolved after every pass into the frame's slot.
        if (const std::uint32_t queries = I.occlusion.used(); queries && I.occlusionSet && I.occlusion.frameSlot() >= 0)
        {
            wgpuCommandEncoderResolveQuerySet(I.encoder, I.occlusionSet, 0, queries, I.occlusionResolve, 0);
            wgpuCommandEncoderCopyBufferToBuffer(I.encoder, I.occlusionResolve, 0,
                I.occlusionRead[I.occlusion.frameSlot()], 0, std::uint64_t(queries) * 8);
        }
        const bool timedFrame = I.gpuTime.timing(); // OT3-1893
        const std::uint32_t timeQueries = I.gpuTime.endFrame();
        // WG9-WG12 hooks (readback of the surface, ...) with this frame's encoder and surface.
        omw::wg::runBeforeSubmitHooks(I.encoder, I.surfaceTexture, static_cast<int>(I.surfaceWidth),
            static_cast<int>(I.surfaceHeight));
        WGPUCommandBuffer cmd = wgpuCommandEncoderFinish(I.encoder, nullptr);
        const std::size_t pieces = I.pieces.size() + 1;
        const bool watched = pieces > 1 && omw::wg::lost::gTrail.watchesNext();
        for (WGPUCommandBuffer piece : I.pieces)
        {
            wgpuQueueSubmit(omw::wg::queue(), 1, &piece);
            wgpuCommandBufferRelease(piece);
            if (watched)
                whenWorkDone(PieceWatch, [](int ok) {
                    if (ok > 0)
                        omw::wg::lost::gTrail.pieceFinished();
                });
        }
        I.pieces.clear();
        wgpuQueueSubmit(omw::wg::queue(), 1, &cmd);
        omw::wg::rtguard::frameSubmitted(); // OT3-1822
        if (omw::wg::lost::gTrail.submitted({ I.frameSerial, emscripten_get_now(), I.stats.draws, I.stats.passes,
                I.pipelineStats.created - I.createdAtFrameStart, I.perf.writeBufferBytes + I.perf.writeTextureBytes }))
        {
            omw::wg::lost::gTrail.pieces(I.pieceNames, pieces);
            whenWorkDone(FrameWatch, [](int ok) {
                if (ok > 0)
                    omw::wg::lost::gTrail.finished(emscripten_get_now());
                else if (ok < 0)
                    omw::wg::lost::gTrail.notAsked(); // finding 2582
                else
                    omw::wg::lost::gTrail.gaveUp(); // finding 1319
            });
        }
        if (const int slot = I.occlusion.submitted(); slot >= 0)
        {
            WGPUBufferMapCallbackInfo cb = {};
            cb.mode = WGPUCallbackMode_AllowSpontaneous; // no ASYNCIFY: never waited for (wg_readback.cpp)
            cb.callback = Impl::onOcclusionMapped;
            cb.userdata1 = &I;
            cb.userdata2 = reinterpret_cast<void*>(static_cast<std::intptr_t>(slot));
            wgpuBufferMapAsync(I.occlusionRead[slot], WGPUMapMode_Read, 0, std::size_t(Impl::kOcclusionQueries) * 8, cb);
        }
        if (timeQueries)
            I.readGpuTime(timeQueries);
        if (timedFrame && !I.gpuDonePending)
        {
            I.gpuDonePending = true;
            I.gpuSubmitMs = emscripten_get_now();
            whenWorkDone(GpuTimeEstimate, [](int ok) {
                Impl& scene = *Scene::instance().mImpl;
                scene.gpuDonePending = false;
                if (ok > 0)
                    scene.gpuWindow.latency(emscripten_get_now() - scene.gpuSubmitMs);
            });
        }
        omw::wg::runAfterSubmitHooks();
        I.destroyShadowGraveyard(); // WG9: arrays replaced this frame, now that its commands are queued
        I.destroyTexGraveyard(); // OT3-982: textures replaced this frame, likewise
        I.bufGraveyard.submitted(); // finding 1041: and buffers
        I.retireArenas(); // OT3-1020: arena ranges freed this frame are reusable, grown-out buffers go
        wgpuCommandBufferRelease(cmd);
        wgpuCommandEncoderRelease(I.encoder);
        I.encoder = nullptr;
        wgpuTextureViewRelease(I.surfaceView);
        wgpuTextureRelease(I.surfaceTexture);
        I.surfaceView = nullptr;
        I.surfaceTexture = nullptr;
        I.frameOpen = false;
        if (I.genListener)
            I.genListener->submitted();
        I.flushAllUnused(); // OT3-1029 (round 9): this frame's draws' unused names, before the counts are read
        I.last = I.stats;
        I.pictureWaiting = I.pipelineStats.waitingDraws != I.waitingAtFrameStart;
        I.health.addFrame(I.stats.missingModules, I.stats.missingTextures, I.stats.missingUniforms, I.stats.skipped);
        // OT3-983: the frame's cost breakdown, averaged over 5 s.
        {
            const double now = emscripten_get_now();
            I.perf.submitMs = now - submitStart;
            I.perf.frameMs = now - I.frameStartMs;
            I.perf.encoderCalls += I.encState.issued();
            I.perf.encoderSkipped += I.encState.skipped();
            // OT3-983 (b7c67860 follow-up): OSG state calls the quiet hidden context swallowed since
            // the previous frame's end (the draw traversal between: this frame's).
            const std::uint64_t glSkipped = omw::wg::hiddenGlSkippedCalls();
            I.perf.glSkipped = glSkipped - I.glSkippedSeen;
            I.glSkippedSeen = glSkipped;
            I.perf.uniformsKept = omw::wg::perf::gUniformAnswersKept - I.keptSeen;
            I.keptSeen = omw::wg::perf::gUniformAnswersKept;
            I.perf.fastLeaves = omw::wg::perf::gFastLeaves - I.leavesSeen;
            I.leavesSeen = omw::wg::perf::gFastLeaves;
            I.perf.appliedAnswers = omw::wg::perf::gAppliedAnswers - I.appliedSeen; // OT3-1029 (round 8)
            I.appliedSeen = omw::wg::perf::gAppliedAnswers;
            I.perf.sameGraphLeaves = omw::wg::perf::gSameGraphLeaves - I.sameGraphSeen; // OT3-1029 (round 9)
            I.sameGraphSeen = omw::wg::perf::gSameGraphLeaves;
            I.perf.sameMeshLeaves = omw::wg::perf::gSameMeshLeaves - I.sameMeshSeen;
            I.sameMeshSeen = omw::wg::perf::gSameMeshLeaves;
            for (std::size_t i = 0; i < I.keepMissesSeen.size(); ++i) // OT3-1029 (round 11)
            {
                I.perf.keepMisses[i] = omw::wg::perf::gKeepMisses[i] - I.keepMissesSeen[i];
                I.keepMissesSeen[i] = omw::wg::perf::gKeepMisses[i];
            }
            I.perf.keepRecords = omw::wg::perf::gKeepRecords - I.keepRecordsSeen;
            I.keepRecordsSeen = omw::wg::perf::gKeepRecords;
            // OT3-983 (5e0d6f72 follow-up): the bridge's OSG map searches since the previous frame end.
            I.perf.osgFinds = omw::wg::perf::gOsgFinds - I.osgFindsSeen;
            I.osgFindsSeen = omw::wg::perf::gOsgFinds;
            omw::wg::perf::DrawTimeSampler::scale(I.perf); // OT3-1023: the timed draws' sums, scaled
            I.perfWindow.add(I.perf);
            if (I.perfWindow.due(now))
            {
                using omw::wg::perf::FramePerf;
                const omw::wg::perf::PerfWindow& w = I.perfWindow;
                std::printf("%s\n", w.line(I.frameNumber, now).c_str());
                // OT3-2277: the leaves drawn in full, by why (with the kept draws: leaves=)
                const std::string unkept
                    = omw::wg::perf::unkeptText(I.unkeptSeen, omw::wg::perf::gUnkept, w.frames());
                I.unkeptSeen = omw::wg::perf::gUnkept;
                if (!unkept.empty())
                    std::printf("[gpu] draws not kept a frame: %s\n", unkept.c_str());
                const double v[17] = { double(I.frameNumber), double(w.frames()), w.avg(&FramePerf::draws),
                    w.avgMs(&FramePerf::drawMs), w.avgMs(&FramePerf::frameMs), w.maxFrameMs(),
                    w.avgMs(&FramePerf::submitMs), w.avg(&FramePerf::pipelinesCreated),
                    w.avg(&FramePerf::bindGroupsCreated), w.avg(&FramePerf::writeBuffers),
                    w.avg(&FramePerf::writeBufferBytes) / 1024.0, w.avg(&FramePerf::uniformBytes) / 1024.0,
                    w.avg(&FramePerf::uniformLookups), w.avg(&FramePerf::encoderCalls),
                    w.avg(&FramePerf::encoderSkipped), w.avg(&FramePerf::uniformBlocksReused),
                    w.avg(&FramePerf::opaqueDepthCopies) };
                // clang-format off
                EM_ASM({
                    globalThis.__omwWgpuPerf = ({ frame: $0, frames: $1, draws: $2, drawMs: $3, frameMs: $4,
                        maxFrameMs: $5, submitMs: $6, pipelines: $7, bindGroups: $8, writeBuffers: $9,
                        writeBufferKiB: $10, uniformKiB: $11, lookups: $12, encoder: $13, skipped: $14,
                        reused: $15 });
                }, v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9], v[10], v[11], v[12], v[13], v[14], v[15]);
                // EM_ASM takes at most 16 arguments ($0..$15): a $16 is "ReferenceError: $16 is not defined"
                // every publish (s992 on 6ad759d4), so the 17th value is set by a call of its own.
                EM_ASM({ globalThis.__omwWgpuPerf.opaqueDepth = $0; }, v[16]);
                if (I.gpuTiming != Impl::GpuTiming::Off) // OT3-1893: null = no reading in this window
                {
                    using omw::wg::gputime::Part;
                    const omw::wg::gputime::Window& t = I.gpuWindow;
                    EM_ASM(
                        {
                            var n = function(x) { return x < 0 ? null : x; };
                            Object.assign(globalThis.__omwWgpuPerf, { gpuMs: n($0), gpuMaxMs: n($1), gpuTimed: $2, gpuEstMs: n($3),
                                gpuShadow: n($4), gpuBefore: n($5), gpuScene: n($6), gpuPost: n($7), gpuCanvas: n($8) });
                        },
                        t.ms(), t.maxMs(), double(t.count()), t.estimateMs(now - I.gpuWindowStart, w.frames()),
                        t.part(Part::Shadow), t.part(Part::Before), t.part(Part::Scene), t.part(Part::Post), t.part(Part::Canvas));
                    I.gpuWindow.reset();
                    I.gpuWindowStart = now;
                }
                EM_ASM({ globalThis.__omwWgpuPerf.glSkipped = $0; }, w.avg(&FramePerf::glSkipped));
                EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { osgFinds: $0, plans: $1, keyMemo: $2 }); },
                    w.avg(&FramePerf::osgFinds), w.avg(&FramePerf::attributePlansReused),
                    w.avg(&FramePerf::pipelineKeyMemo));
                // OT3-1074 follow-up: the window's totals, for the [telemetry] line's pipelinesNew= pipelineMs=.
                EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { pipelinesNew: $0, pipelineMs: $1 }); },
                    w.sum(&FramePerf::pipelinesCreated), w.sumMs(&FramePerf::pipelineMs));
                EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { replays: $0, batched: $1, batching: $2 }); },
                    w.avg(&FramePerf::passReplays), w.avg(&FramePerf::passCommands), I.passBatching);
                EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { arena: $0, arenaDraws: $1, gatherMs: $2, bindMs: $3, replayMs: $4,
                    arenaMiB: $5 }); },
                    I.arenaMode, w.avg(&FramePerf::arenaDraws), w.avgMs(&FramePerf::gatherMs), w.avgMs(&FramePerf::bindMs),
                    w.avgMs(&FramePerf::replayMs),
                    double(I.vertexArena.alloc.used() + I.index16Arena.alloc.used() + I.index32Arena.alloc.used()) / 1048576.0);
                // OT3-1023: the timed draws a frame (drawMs, gatherMs and bindMs are scaled from them) and
                // the bind groups found by their program group's memo.
                EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { timed: $0, bgMemo: $1 }); },
                    w.avg(&FramePerf::timedDraws), w.avg(&FramePerf::bindGroupMemo));
                // OT3-1503: drawTimers 0 = drawMs/gatherMs/bindMs are not measurements, only zeros.
                EM_ASM({ globalThis.__omwWgpuPerf.drawTimers = $0; }, I.drawTimers);
                EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { same: $0, kept: $1, leaves: $2, texMemo: $3, sparse: $4 }); },
                    w.avg(&FramePerf::uniformsSame), w.avg(&FramePerf::uniformsKept), w.avg(&FramePerf::fastLeaves),
                    w.avg(&FramePerf::textureGroupMemo), w.avg(&FramePerf::uniformBatchesSparse));
                EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { applied: $0, direct: $1, records: $2 }); },
                    w.avg(&FramePerf::appliedAnswers), w.avg(&FramePerf::drawBlocksDirect), w.avg(&FramePerf::drawRecords));
                EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { slices: $0, sameGraph: $1, sameMesh: $2 }); },
                    w.avg(&FramePerf::uniformSlices), w.avg(&FramePerf::sameGraphLeaves), w.avg(&FramePerf::sameMeshLeaves));
                // OT3-1029 (round 11): kept draws, and why the others were not (wg_keep.hpp Verdict; keepScene: the
                // scene refused a checked record).
                EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { keptDraws: $0, keepMiss: $1, keepRecords: $2, keepNone: $3,
                    keepEpoch: $4, keepGeometry: $5, keepChain: $6, keepTexture: $7, keepUniform: $8, keepScene: $9, keptHeld: $10 }); },
                    w.avg(&FramePerf::keptDraws), w.keepMissesAvg(), w.avg(&FramePerf::keepRecords), w.keepMissesAvg(1),
                    w.keepMissesAvg(2), w.keepMissesAvg(3), w.keepMissesAvg(4), w.keepMissesAvg(5), w.keepMissesAvg(6),
                    w.keepMissesAvg(8), w.avg(&FramePerf::keptHeld)); // keptHeld: finding 1321
                EM_ASM({ globalThis.__omwWgpuPerf.unkept = UTF8ToString($0); }, unkept.c_str()); // OT3-2277
                EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { graphNodes: $0, graphMade: $1 }); },
                    double(omw::wg::perf::gGraphNodes), double(omw::wg::perf::gGraphMade)); // OT3-2413
                // OT3-1793: the window's health sums for [telemetry] (missModules= ... texSkipped=), not per frame.
                I.health.addTotals(I.pipelineStats.deferredDraws, I.pipelineStats.asyncFailed, gTexSkipped);
                {
                    const HealthWindow::Sums h = I.health.take();
                    EM_ASM({ Object.assign(globalThis.__omwWgpuPerf, { missModules: $0, missTextures: $1, missUniforms: $2,
                        skippedDraws: $3, keptSum: $4, pendingPipelines: $5, deferredDraws: $6, asyncFail: $7, texSkipped: $8 }); },
                        double(h.missModules), double(h.missTextures), double(h.missUniforms), double(h.skippedDraws),
                        w.sum(&FramePerf::keptDraws), double(I.pipelineStats.asyncPending), double(h.deferredDraws),
                        double(h.asyncFail), double(h.texSkipped));
                }
                // clang-format on
                I.perfWindow.restart(now);
            }
        }

        // Warm-up: the harness can call omw_wgpu_mark_warm(); otherwise 600 frames (about 10 s)
        // in a row with no new pipeline count as warm.
        I.pipelineStats.endFrame();
        I.prewarmSave(emscripten_get_now()); // OT3-1792
        if (I.pipelineStats.created == I.createdAtFrameStart)
            ++I.framesWithoutCreation;
        else
            I.framesWithoutCreation = 0;
        if (!I.pipelineStats.warm && I.framesWithoutCreation >= 600)
            markWarm();
        const double now = emscripten_get_now();
        if (now - I.lastLogTime > 1000.0)
        {
            I.lastLogTime = now;
            const std::string line = I.pipelineStats.takeLogLine();
            if (!line.empty())
                std::printf("%s\n", line.c_str());
            // OT3-248: every 600 frames, so a capture shows steady-state counters.
            // OT3-982: and when a draw misses something GL has (missing*), with the names behind every
            // count (real misses, GL defaults, GL-unused), most draws first. OT3-1841: each set of
            // names once, not once a second (a test build keeps that: the harness reads it per view).
#ifdef OMW_TEST_HOOKS
            constexpr bool everySecond = true;
#else
            constexpr bool everySecond = false;
#endif
            if (I.countersLog.due(I.frameNumber, I.last.skipped != 0, I.missCounts.missingSet(), everySecond))
            {
                std::printf("[gpu] frame %llu: draws=%llu skipped=%llu passes=%llu missingModules=%llu "
                            "missingUniforms=%llu missingTextures=%llu glDefaultUniforms=%llu unusedUniforms=%llu "
                            "glDefaultTextures=%llu unusedTextures=%llu\n",
                    static_cast<unsigned long long>(I.frameNumber), static_cast<unsigned long long>(I.last.draws),
                    static_cast<unsigned long long>(I.last.skipped), static_cast<unsigned long long>(I.last.passes),
                    static_cast<unsigned long long>(I.last.missingModules),
                    static_cast<unsigned long long>(I.last.missingUniforms),
                    static_cast<unsigned long long>(I.last.missingTextures),
                    static_cast<unsigned long long>(I.last.glDefaultUniforms),
                    static_cast<unsigned long long>(I.last.unusedUniforms),
                    static_cast<unsigned long long>(I.last.glDefaultTextures),
                    static_cast<unsigned long long>(I.last.unusedTextures));
                const std::string byName
                    = I.missCounts.tally([&](std::uint32_t id) -> const std::string& { return I.names.name(id); }).line(8);
                if (!byName.empty())
                    std::printf("[gpu] frame %llu by name: %s\n", static_cast<unsigned long long>(I.frameNumber),
                        byName.c_str());
            }
        }
    }

    void Scene::beginPass(const PassTarget& t)
    {
        Impl& I = *mImpl;
        if (!I.frameOpen)
            return;
        endPass();
        // WG12: the previous camera's render-texture reads, once its pass is over (a reopen of the
        // same target after a dispatch is the same camera: its reads wait for its real end).
        if (!I.pendingReads.empty() && I.pendingReadsPass != t.id)
            I.flushReads();

        WGPURenderPassColorAttachment colors[4] = {};
        I.passColorCount = 0;
        I.passOpaqueAlpha = 0;
        I.postScenePass = false; // WG10: beginPostScenePass sets it
        I.passMuted = false;
        I.passSamples = 1;
        I.passConv = passConvention(t);
        I.lastTarget = t;
        I.passClip = t.clipPlane;
        std::uint32_t w = t.width, h = t.height;
        if (t.surface)
        {
            w = I.surfaceWidth;
            h = I.surfaceHeight;
            colors[0].view = I.surfaceView;
            I.passColor[0] = fromWgpu(omw::wg::surfaceFormat());
            I.passColorCount = 1;
        }
        else
        {
            for (const TextureSource* c : t.color)
            {
                if (I.passColorCount == 4)
                    break;
                const Impl::Tex* tex = I.textureFor(c);
                if (!tex)
                    continue;
                colors[I.passColorCount].view = tex->attachView;
                I.passColor[I.passColorCount] = tex->format;
                if (tex->opaqueAlpha)
                    I.passOpaqueAlpha |= static_cast<std::uint8_t>(1u << I.passColorCount);
                w = tex->width;
                h = tex->height;
                ++I.passColorCount;
            }
        }
        for (std::uint32_t i = 0; i < I.passColorCount; ++i)
        {
            colors[i].depthSlice = WGPU_DEPTH_SLICE_UNDEFINED;
            colors[i].loadOp = t.clearColor ? WGPULoadOp_Clear : WGPULoadOp_Load;
            colors[i].storeOp = WGPUStoreOp_Store;
            // OT3-959: an opaque-alpha target clears to alpha 1 whatever glClearColor's alpha is.
            colors[i].clearValue = { t.clearRGBA[0], t.clearRGBA[1], t.clearRGBA[2],
                targetClearAlpha(t.clearRGBA[3], (I.passOpaqueAlpha >> i) & 1u) };
        }

        WGPURenderPassDepthStencilAttachment depth = {};
        I.passDepth = TexFormat::Undefined;
        WGPUTextureView depthView = nullptr;
        // WG9: a shadow cascade renders into its layer of the view's array; any other pass ends
        // the run of cascades that share an array.
        const bool cascade = I.isCascadePassTarget(t);
        if (!cascade)
            I.cascades.otherPass();
        if (t.depth)
        {
            if (const Impl::Tex* tex = cascade ? I.cascadeTarget(*t.depth) : I.textureFor(t.depth))
            {
                depthView = tex->attachView;
                I.passDepth = tex->format;
                if (cascade) // OT3-1822: a cascade may be smaller than the engine's texture
                {
                    w = tex->width;
                    h = tex->height;
                    I.passMuted = I.rtCaps.shadowsOff;
                }
            }
        }
        else
        {
            // The canvas and renderbuffer-depth cameras: a depth buffer the scene owns. The canvas
            // gets depth32float (standard Z: WG9 did not adopt reversed-Z, wg_shadows.hpp).
            TexFormat f = t.surface ? TexFormat::Depth32Float : renderTargetFormat(t.depthInternalFormat);
            if (f == TexFormat::Depth32FloatStencil8 && !omw::wg::hasFeature(WGPUFeatureName_Depth32FloatStencil8))
                f = TexFormat::Depth24PlusStencil8;
            if (f != TexFormat::Undefined && w && h)
            {
                depthView = I.depthFor(t.id, f, w, h)->view;
                I.passDepth = f;
            }
        }
        if (depthView)
        {
            depth.view = depthView;
            depth.depthLoadOp = t.clearDepth ? WGPULoadOp_Clear : WGPULoadOp_Load;
            depth.depthStoreOp = WGPUStoreOp_Store;
            depth.depthClearValue = I.passConv.reversedZ ? 0.f : t.clearDepthValue;
            if (hasStencil(I.passDepth))
            {
                depth.stencilLoadOp = t.clearDepth ? WGPULoadOp_Clear : WGPULoadOp_Load;
                depth.stencilStoreOp = WGPUStoreOp_Store;
            }
        }
        if (I.passColorCount == 0 && !depthView)
            return; // nothing this camera can draw into on WebGPU

        WGPURenderPassDescriptor d = {};
        d.colorAttachmentCount = I.passColorCount;
        d.colorAttachments = colors;
        d.depthStencilAttachment = depthView ? &depth : nullptr;
        d.occlusionQuerySet = I.occlusionSet; // WG7: any camera may draw the sun's queries
        d.timestampWrites = I.timePass(omw::wg::gputime::partOf(cascade, t.surface, I.postSceneThisFrame)); // OT3-1893
        I.cutPiece(cascade ? "shadows" : t.surface ? "the canvas" : t.clipPlane ? "water" : "a texture (maps, land, effects)");
        I.pass = wgpuCommandEncoderBeginRenderPass(I.encoder, &d);
        I.encState.reset(); // OT3-983: a new encoder has nothing bound
        I.lastBind.invalidate(); // OT3-1514: a pass handle may come back at an earlier one's address
        I.passQueries = I.occlusionSet != nullptr;
        ++I.stats.passes;
        I.passViewport[0] = I.passViewport[1] = 0.f;
        I.passViewport[2] = static_cast<float>(w);
        I.passViewport[3] = static_cast<float>(h);
        int vp[4] = { t.viewport[0], t.viewport[1], t.viewport[2], t.viewport[3] };
        if (cascade && I.passDepth != TexFormat::Undefined && t.depth->width != w && t.depth->width > 0)
            for (int& v : vp) // the engine's viewport, in the halved cascade
                v = static_cast<int>(std::int64_t(v) * w / t.depth->width);
        if (vp[2] > 0 && vp[3] > 0)
        {
            // GL's viewport origin is bottom-left, WebGPU's top-left. In a texture pass clip y
            // is flipped (rows keep GL order), so GL's y is already the texture's row: no flip.
            // WG11: glRectToWebGpu also keeps the rect inside the attachment (WebGPU rejects a
            // viewport past it), e.g. a global-map overlay cell (globalmap.cpp: one camera per
            // explored cell, viewport = the cell's rect in the overlay texture).
            const omw::wg::gui::Rect r = omw::wg::gui::glRectToWebGpu(vp[0], vp[1], vp[2],
                vp[3], static_cast<int>(w), static_cast<int>(h),
                t.surface ? omw::wg::Surface::Canvas : omw::wg::Surface::RenderTexture);
            if (r.w > 0 && r.h > 0)
            {
                I.passSetViewport(static_cast<float>(r.x), static_cast<float>(r.y), static_cast<float>(r.w),
                    static_cast<float>(r.h), 0.f, 1.f);
                I.passViewport[0] = static_cast<float>(r.x);
                I.passViewport[1] = static_cast<float>(r.y);
                I.passViewport[2] = static_cast<float>(r.w);
                I.passViewport[3] = static_cast<float>(r.h);
            }
        }
    }

    void Scene::generateMips(const TextureSource* target)
    {
        Impl& I = *mImpl;
        if (!I.frameOpen || !target || !target->renderTarget)
            return;
        const Impl::Tex* tex = I.textureFor(target);
        if (!tex || tex->shape.mips <= 1)
            return;
        endPass();
        if (!omw::wg::post::encodeMipmaps(I.encoder, tex->texture, toWgpu(tex->format), tex->shape.mips))
            I.logOnce("mips", "[gpu] render target mip generation unavailable: '" + target->name + "' keeps level 0 only");
    }

    void Scene::endPass()
    {
        Impl& I = *mImpl;
        if (!I.pass)
            return;
        I.flushPass(); // OT3-1017: the recorded calls, before the pass ends
        wgpuRenderPassEncoderEnd(I.pass);
        wgpuRenderPassEncoderRelease(I.pass);
        I.pass = nullptr;
        I.passQueries = false;
    }

    bool Scene::draw(const DrawSource& draw)
    {
        Impl& I = *mImpl;
        if (I.pass && I.passMuted)
            return true; // OT3-1822: shadows are off
        if (!I.pass || !draw.inputs)
        {
            ++I.stats.skipped;
            return false;
        }
        // OT3-983: the CPU time of the recording, per frame ("[gpu] perf ... drawMs"). OT3-1023: one
        // call in DrawTimeSampler::kEvery is timed (each timer is a performance.now() through JS);
        // endFrame scales the sums to the frame's calls.
        const bool timed = I.drawTimes.tick(I.perf);
        struct DrawTimer
        {
            double* sum;
            const double start;
            ~DrawTimer()
            {
                if (sum)
                    *sum += emscripten_get_now() - start;
            }
        } timer{ timed ? &I.perf.drawMs : nullptr, timed ? emscripten_get_now() : 0.0 };
        // OT3-1020: the bridge's input gathering for this draw, from its start to here (the bridge
        // stamps only the draws it is told are timed: Scene::drawTimedNext).
        if (timed && draw.gatherStartMs > 0 && timer.start >= draw.gatherStartMs)
            I.perf.gatherMs += timer.start - draw.gatherStartMs;
        auto skip = [&]() {
            ++I.stats.skipped;
            return false;
        };

        // WG8: a water RTT camera's clip plane in hardware when the adapter can (.clip variant of
        // the vertex module); otherwise the module WebGL2 uses, which discards per fragment.
        const bool clipHw = I.passClip && omw::wg::hasFeature(WGPUFeatureName_ClipDistances);
        // OT3-1029 (round 8): the geometry's kept record of a draw like this one (VertexBuf::DrawRecord):
        // its modules, program, vertex buffers read and each primitive's pipeline and index list.
        auto& cached = I.vertexBuffers[draw.geometryId];
        const Impl::VertexBuf::DrawRecord* rec = nullptr;
        const bool recordable = !draw.dynamic && !draw.occlusion.geometry && draw.vertex.id && draw.fragment.id
            && draw.primitives.size() <= std::tuple_size<decltype(Impl::VertexBuf::DrawRecord::prims)>::value
            && !I.dumping();
        if (recordable)
            rec = I.matchRecord(cached, draw, clipHw);
        // OT3-1029 (round 11): the KeptDraw this draw fills for a later frame (bindResources' blocks and
        // groups, the primitives below), left invalid when anything of it cannot be kept.
        KeptDraw* const kr = draw.record;
        using omw::wg::perf::Unkept;
        if (kr)
        {
            kr->valid = false;
            kr->refused = static_cast<std::uint8_t>(Unkept::State);
            kr->sources.clear();
            kr->textures.clear();
            kr->blocks.clear();
            kr->groups.clear();
            kr->unset.clear();
            kr->dirtyList.clear();
        }
        struct RecordingEnd
        {
            Impl& I;
            ~RecordingEnd() { I.recording = nullptr; }
        } recordingEnd{ I };
        I.recording = kr && recordable ? kr : nullptr;
        I.recordFail = false;
        I.recordWhy = Unkept::State;
        Impl::ProgramMemo& pm = I.programMemo;
        if (rec)
        {
            pm = Impl::ProgramMemo{ draw.vertex.id, draw.fragment.id, clipHw, rec->vs, rec->fs, rec->prog };
            ++I.perf.drawRecords;
        }
        else if (!(pm.prog && draw.vertex.id && draw.fragment.id && pm.vsId == draw.vertex.id && pm.fsId == draw.fragment.id
                && pm.clip == clipHw))
        {
            auto vsp = I.moduleFor(draw.vertex, clipHw, true);
            auto fsp = I.moduleFor(draw.fragment, false, true);
            if (!vsp || !fsp)
            {
                // OT3-1801: the nearest baked key before a skip (missingModules counts true misses only).
                auto fb = I.fallbackPair(draw.vertex, draw.fragment, clipHw);
                if (!fb.first)
                {
                    ++I.stats.missingModules;
                    return skip();
                }
                ++I.stats.fallbackDraws;
                vsp = std::move(fb.first);
                fsp = std::move(fb.second);
            }
            pm = Impl::ProgramMemo{ draw.vertex.id, draw.fragment.id, clipHw, vsp.get(), fsp.get(), I.programFor(vsp, fsp) };
        }
        // The caches own both modules and the program (moduleByShader / programs, until forgetObject).
        const Impl::Module* vs = pm.vs;
        const Impl::Module* fs = pm.fs;
        const Impl::Program* prog = pm.prog;
        if (I.passClip)
        {
            const ClipMode mode = chooseClipMode(true, clipHw, vs->reflection.writesClipDistances);
            const unsigned m = static_cast<unsigned>(mode) & 3u;
            if (!I.clipLogged[m])
            {
                I.clipLogged[m] = true;
                I.logOnce(std::string("clip:") + clipModeName(mode),
                    std::string("[gpu] water clip plane: ") + clipModeName(mode));
            }
        }

        // Vertices: static geometry is cached and re-uploaded when its version changes; dynamic
        // geometry is streamed through the ring every frame. OT3-983: the layout of a cached
        // geometry is kept with its buffer; only an upload (or a streamed draw) builds it.
        std::vector<std::uint8_t>& vbytes = I.scratchVertexBytes;
        std::vector<std::uint8_t>& dbytes = I.scratchDrawBytes;
        std::vector<std::uint8_t>& ibytes = I.scratchInstanceBytes;
        std::size_t vertexCount = 0;
        WGPUBuffer vbuf = nullptr, dbuf = nullptr, ibuf = nullptr;
        std::uint64_t voff = 0, doff = 0, ioff = 0;
        std::int32_t baseVertex = 0; // OT3-1020: the geometry's first vertex in the vertex arena
        // (OT3-1020: a geometry in the vertex arena has no buffer of its own, only its range.)
        const bool upload = draw.dynamic || cached.version != draw.geometryVersion || !(cached.buffer || cached.range.valid());
        if (upload && I.genListener && !draw.dynamic && (cached.buffer || cached.range.valid())) // OT3-2587
            I.genListener->geometryGone(draw.geometryId);
        if (upload)
        {
            Impl::GeometryLayout& L = draw.dynamic ? I.scratchLayout : cached.layout;
            L.clear();
            if (!I.buildGeometry(draw, L, &vbytes, &dbytes, &ibytes, vertexCount))
            {
                if (!draw.dynamic)
                    cached.version = ~draw.geometryVersion; // the next draw builds it again
                return skip();
            }
            if (!draw.dynamic)
                cached.vertexCount = vertexCount;
        }
        else
            vertexCount = cached.vertexCount;
        const Impl::GeometryLayout& layout = draw.dynamic ? I.scratchLayout : cached.layout;
        if (draw.dynamic)
        {
            // OT3-967: the three blocks may land in different ring buffers (one chained between).
            const auto o1 = I.ringAlloc(I.vertexRing, vbytes.size());
            const auto o2 = I.ringAlloc(I.vertexRing, std::max<std::size_t>(dbytes.size(), 4));
            const auto o3 = I.ringAlloc(I.vertexRing, std::max<std::size_t>(ibytes.size(), 4));
            if (!o1 || !o2 || !o3)
                return skip();
            std::memcpy(I.vertexRing.mirrors[o1->chunk].data() + o1->offset, vbytes.data(), vbytes.size());
            std::memcpy(I.vertexRing.mirrors[o2->chunk].data() + o2->offset, dbytes.data(), dbytes.size());
            std::memcpy(I.vertexRing.mirrors[o3->chunk].data() + o3->offset, ibytes.data(), ibytes.size());
            vbuf = I.vertexRing.buffers[o1->chunk];
            dbuf = I.vertexRing.buffers[o2->chunk];
            ibuf = I.vertexRing.buffers[o3->chunk];
            voff = o1->offset;
            doff = o2->offset;
            ioff = o3->offset;
        }
        else
        {
            if (upload)
            {
                // OT3-1020: into the vertex arena when it can hold it (wg_arena.hpp: not instanced, a
                // stride WebGPU addresses, not a quarter of the cap): the per-vertex bytes at a multiple
                // of the stride, the per-draw element after them. Rewritten in place when the new
                // version fits the range at the same stride; otherwise the range is freed (held until
                // the frame's submit) and a new one taken.
                const std::uint64_t vertexBytes = std::uint64_t(layout.vertexStride) * vertexCount;
                const std::uint64_t arenaPerDrawAt = alignUp64(vertexBytes, 4);
                const std::uint64_t arenaSize = alignUp64(arenaPerDrawAt + dbytes.size(), 4);
                const bool arenaFits = I.arenaMode == 1
                    && omw::wg::arena::vertexArenaEligible(false, !layout.perInstance.empty(), layout.vertexStride,
                        arenaSize, I.vertexArena.max);
                bool placed = false;
                if (arenaFits)
                {
                    if (!(cached.range.valid() && cached.stride == layout.vertexStride && cached.range.size >= arenaSize))
                    {
                        I.freeVertexStorage(cached);
                        if (const auto r = I.arenaAlloc(I.vertexArena, arenaSize, layout.vertexStride))
                            cached.range = *r;
                    }
                    if (cached.range.valid())
                    {
                        cached.stride = layout.vertexStride;
                        cached.perDrawAt = arenaPerDrawAt;
                        I.writeBuffer(I.vertexArena.buffer, cached.range.offset, vbytes.data(), vbytes.size());
                        if (!dbytes.empty())
                            I.writeBuffer(I.vertexArena.buffer, cached.range.offset + arenaPerDrawAt, dbytes.data(), dbytes.size());
                        placed = true;
                    }
                }
                if (!placed)
                {
                    if (cached.range.valid())
                        I.freeVertexStorage(cached); // was in the arena: a buffer of its own now
                    // One buffer holds all three: per-vertex bytes, then the per-draw element and the
                    // per-instance elements (OT3-248), each 256-aligned.
                    const std::uint64_t perDrawAt = alignUp64(vertexBytes, 256);
                    const std::uint64_t perInstanceAt = alignUp64(perDrawAt + std::max<std::uint32_t>(layout.drawStride, 4), 256);
                    const std::uint64_t size = layout.perInstance.empty()
                        ? perDrawAt + std::max<std::uint32_t>(layout.drawStride, 4)
                        : perInstanceAt + std::max<std::uint64_t>(std::uint64_t(layout.instanceStride) * layout.instanceCount, 4);
                    if (cached.buffer && cached.size < size)
                        I.freeVertexStorage(cached);
                    if (!cached.buffer)
                    {
                        cached.buffer = I.createBuffer(size, WGPUBufferUsage_Vertex, "omw-geometry");
                        cached.size = alignUp64(size, 4);
                    }
                    cached.stride = layout.vertexStride;
                    cached.perDrawAt = perDrawAt;
                    I.writeBuffer(cached.buffer, 0, vbytes.data(), vbytes.size());
                    if (!dbytes.empty())
                        I.writeBuffer(cached.buffer, perDrawAt, dbytes.data(), dbytes.size());
                    if (!ibytes.empty())
                        I.writeBuffer(cached.buffer, perInstanceAt, ibytes.data(), ibytes.size());
                }
                cached.version = draw.geometryVersion;
                for (Impl::VertexBuf::AttributePlan& ap : cached.plans)
                    ap.valid = false; // a new layout
                ++I.perf.geometryUploads;
            }
            vbuf = dbuf = ibuf = I.vertexBufferOf(cached);
            if (cached.range.valid())
            {
                // OT3-1020: the arena is bound from its start (one setVertexBuffer per pass), the draw
                // starts at the geometry's first vertex; its per-draw element has an offset of its own.
                voff = 0;
                baseVertex = omw::wg::arena::baseVertexOf(cached.range.offset, cached.stride);
                doff = cached.range.offset + cached.perDrawAt;
                ++I.perf.arenaDraws;
            }
            else
            {
                voff = 0;
                doff = cached.perDrawAt;
                ioff = alignUp64(cached.perDrawAt + std::max<std::uint32_t>(layout.drawStride, 4), 256);
            }
        }

        // OT3-1029 (round 8): a recorded draw has its vertex buffers read and the constant and
        // instance flags; the key below is only built for a draw without one.
        PipelineKey& key = I.scratchKey; // OT3-983: its attribute vector's capacity is kept
        bool usesConstant = false, usesInstance = false;
        std::uint32_t reads = 0;
        if (rec)
        {
            usesConstant = rec->usesConstant;
            usesInstance = rec->usesInstance;
            reads = rec->reads;
        }
        else
        {
            // OT3-248: an instanced draw (groundcover: setNumInstances on every primitive set) reads
            // its per-draw and constant inputs with stride 0, and its per-instance streams per instance.
            // (Stride 0 is valid for any instance count, so the unclamped count decides.)
            bool instanced = false;
            for (const PrimitiveSource& p : draw.primitives)
                instanced = instanced || drawInstanceCount(p.instances, false, 0) > 1;

            // Vertex attributes the shader reads, from the geometry's streams or the constant.
            key.attributes.clear();
            key.vertexModule = vs->pathHash;
            key.fragmentModule = fs->pathHash;
            // OT3-983 (5e0d6f72 follow-up): a cached geometry keeps the list per vertex module.
            Impl::VertexBuf::AttributePlan* plan = nullptr;
            if (!draw.dynamic)
                for (Impl::VertexBuf::AttributePlan& ap : cached.plans)
                    if (ap.valid && ap.vertexModule == vs->pathHash && ap.instanced == instanced)
                        plan = &ap;
            if (plan)
            {
                key.attributes = plan->attributes;
                usesConstant = plan->usesConstant;
                usesInstance = plan->usesInstance;
                ++I.perf.attributePlansReused;
            }
            else
            {
                for (const ReflectedVertexInput& in : vs->reflection.inputs)
                {
                    auto find = [&](const std::vector<std::pair<VertexSlot, std::uint32_t>>& slots,
                                    const std::vector<VertexAttributeDesc>& attrs) -> const VertexAttributeDesc* {
                        for (std::size_t i = 0; i < slots.size(); ++i)
                        {
                            const bool indexed = in.slot == VertexSlot::TexCoord || in.slot == VertexSlot::Attrib;
                            if (slots[i].first == in.slot && (!indexed || slots[i].second == in.index))
                                return &attrs[i];
                        }
                        return nullptr;
                    };
                    const VertexAttributeDesc* a = find(layout.perVertexSlots, layout.perVertex);
                    if (!a)
                        a = find(layout.perDrawSlots, layout.perDraw);
                    if (!a)
                        a = find(layout.perInstanceSlots, layout.perInstance);
                    VertexAttributeDesc d;
                    if (a)
                        d = *a;
                    else
                    {
                        d.format = VertexFormat::Float32x4;
                        d.buffer = ConstantBuffer;
                        d.offset = 0;
                        d.stride = 16;
                        usesConstant = true;
                    }
                    d.location = in.location;
                    d.stride = vertexBufferStride(d.buffer, d.stride, instanced);
                    usesInstance = usesInstance || d.buffer == PerInstanceBuffer;
                    key.attributes.push_back(d);
                }
                std::sort(key.attributes.begin(), key.attributes.end(),
                    [](const auto& a, const auto& b) { return a.location < b.location; });
                if (!draw.dynamic)
                {
                    Impl::VertexBuf::AttributePlan& ap = cached.plans[cached.nextPlan];
                    cached.nextPlan = static_cast<std::uint8_t>((cached.nextPlan + 1) % cached.plans.size());
                    ap.valid = true;
                    ap.vertexModule = vs->pathHash;
                    ap.instanced = instanced;
                    ap.attributes = key.attributes;
                    ap.usesConstant = usesConstant;
                    ap.usesInstance = usesInstance;
                }
            }
            for (std::uint32_t i = 0; i < I.passColorCount; ++i)
                key.colorFormats[i] = I.passColor[i];
            key.colorCount = I.passColorCount;
            key.opaqueAlphaTargets = I.passOpaqueAlpha;
            key.depthFormat = I.passDepth;
            key.sampleCount = I.passSamples;
            reads = vertexBuffersRead(key.attributes);
        }

        // OT3-1020: bindResources' share of drawMs (uniform asks and packing, textures, bind groups).
        const double bindStart = timed ? emscripten_get_now() : 0.0;
        const bool bound = I.bindResources(*prog, *draw.inputs, I.pass, nullptr);
        if (timed)
            I.perf.bindMs += emscripten_get_now() - bindStart;
        if (!bound)
            return skip();
        if (I.dumping())
            I.dumpDraw(*prog, *draw.inputs, key, vs->reflection.inputs);
        // OT3-983: only what the pass does not already have bound (the constant attribute, a mesh
        // drawn again in a row, the pipeline of a run of one material), and only the slots the
        // pipeline reads (b7c67860 follow-up: the per-draw slot was bound for every draw).
        if (readsVertexBuffer(reads, PerVertexBuffer) && I.encState.vertexBuffer(PerVertexBuffer, vbuf, voff, WGPU_WHOLE_SIZE))
            I.passSetVertexBuffer(PerVertexBuffer, vbuf, voff, WGPU_WHOLE_SIZE);
        if (readsVertexBuffer(reads, PerDrawBuffer) && I.encState.vertexBuffer(PerDrawBuffer, dbuf, doff, WGPU_WHOLE_SIZE))
            I.passSetVertexBuffer(PerDrawBuffer, dbuf, doff, WGPU_WHOLE_SIZE);
        if (usesConstant && I.encState.vertexBuffer(ConstantBuffer, I.constantAttrib, 0, 16))
            I.passSetVertexBuffer(ConstantBuffer, I.constantAttrib, 0, 16);
        if (usesInstance && I.encState.vertexBuffer(PerInstanceBuffer, ibuf, ioff, WGPU_WHOLE_SIZE))
            I.passSetVertexBuffer(PerInstanceBuffer, ibuf, ioff, WGPU_WHOLE_SIZE);

        // WG7: glDepthRange as the viewport's depth range for this draw (the sun's "visible"
        // occlusion query pins it to the far plane), restored after it.
        float minDepth = 0.f, maxDepth = 1.f;
        const bool depthRanged = viewportDepthRange(draw.gl.depthNear, draw.gl.depthFar, I.passConv.reversedZ, minDepth, maxDepth);
        if (depthRanged)
            I.passSetViewport(I.passViewport[0], I.passViewport[1], I.passViewport[2], I.passViewport[3], minDepth,
                maxDepth);
        const bool queried = draw.occlusion.geometry && I.passQueries;

        // Finding 827: a mesh this kind of pass has drawn is on the screen, and so is the ground (its pieces
        // take each other's place, each one a new geometry).
        const std::uint64_t passSig = rec ? 0
                                          : passSignature(I.passColor.data(), I.passColorCount, I.passOpaqueAlpha, I.passSamples,
                                              I.passDepth, I.passConv.flipY);
        const PipelineNeed need = draw.gui || I.lastTarget.syncPipelines ? PipelineNeed::Now
            : I.appearLate == 0 || cached.seen.has(passSig)
                || draw.fragment.templateName.substr(0, 21) == "compatibility/terrain"
            ? PipelineNeed::OnScreen
            : PipelineNeed::Appears;
        bool drew = false;
        bool pipelinePending = false; // OT3-1789
        // OT3-1029 (round 8): what this draw derives, kept for the next one like it (no record yet).
        Impl::VertexBuf::DrawRecord* keep = nullptr;
        if (recordable && !rec)
        {
            keep = &I.recordSlot(cached, draw, clipHw);
            keep->valid = false;
            keep->primCount = 0;
        }
        for (std::size_t pi = 0; pi < draw.primitives.size(); ++pi)
        {
            const PrimitiveSource& p = draw.primitives[pi];
            KeptDraw::Prim* const kept = I.recording ? &kr->prims[pi] : nullptr; // OT3-1029 (round 11)
            if (kept)
                *kept = KeptDraw::Prim();
            WGPURenderPipeline pipe = nullptr;
            const Impl::IndexBuf* ib = nullptr;
            std::uint32_t instances = 0;
            if (rec)
            {
                const Impl::VertexBuf::DrawRecord::Prim& rp = rec->prims[pi];
                if (rp.skip)
                    continue;
                pipe = rp.pipeline;
                ib = rp.indices;
                instances = rp.drawInstances;
            }
            else
            {
                Impl::VertexBuf::DrawRecord::Prim* kp = keep ? &keep->prims[pi] : nullptr;
                if (kp)
                {
                    *kp = Impl::VertexBuf::DrawRecord::Prim{ p.id, p.version, p.glMode, p.first, p.count, p.instances };
                    kp->skip = true;
                }
                key.topology = topologyFor(p.glMode);
                instances = drawInstanceCount(p.instances, usesInstance, layout.instanceCount);
                if (key.topology == Topology::Unsupported || p.count == 0 || instances == 0)
                    continue;
                key.state = derivePipelineState(draw.gl, key.topology, I.passDepth != TexFormat::Undefined, I.passConv);
                key.state.alphaToCoverage = omw::wg::post::alphaToCoverageAllowed(key.state.alphaToCoverage, key.sampleCount);
                if (key.state.drawsNothing)
                    continue;
                ib = I.indicesFor(p);
                key.stripIndexFormat
                    = ib && (key.topology == Topology::TriangleStrip || key.topology == Topology::LineStrip)
                    ? ib->format
                    : IndexFormat::Undefined;
                pipe = I.pipelineFor(key, *prog, need);
                if (pipe == nullptr)
                {
                    // OT3-1789: compiling off the main thread; drawn from the frame it lands. Nothing
                    // of this draw is kept, so the next frame derives it again.
                    ++I.pipelineStats.deferredDraws;
                    pipelinePending = true;
                    I.recordFail = true;
                    continue;
                }
                if (kp)
                {
                    kp->skip = false;
                    kp->pipeline = pipe;
                    kp->indices = ib;
                    kp->drawInstances = instances;
                }
            }
            if (kept)
            {
                kept->skip = false;
                kept->pipeline = pipe;
                kept->indices = ib;
                kept->count = p.count;
                kept->first = p.first;
                kept->instances = instances;
            }
            if (I.encState.pipeline(pipe))
                I.passSetPipeline(pipe);
            // WG7: one occlusion query per cell of a QueryGeometry's grid.
            const std::int32_t query = queried ? I.occlusion.allocate(draw.occlusion) : -1;
            if (query >= 0)
                I.passBeginOcclusionQuery(static_cast<std::uint32_t>(query));
            if (ib)
            {
                // OT3-1020: an index arena is bound once per pass (per format); the draw starts at
                // its first index and its geometry's first vertex.
                WGPUBuffer indices = I.indexBufferOf(*ib);
                if (I.encState.indexBuffer(indices, static_cast<std::uint32_t>(ib->format), 0, WGPU_WHOLE_SIZE))
                    I.passSetIndexBuffer(indices, toWgpu(ib->format), 0, WGPU_WHOLE_SIZE);
                I.passDrawIndexed(ib->count, instances, ib->firstIndex, baseVertex, 0);
            }
            else
                I.passDraw(p.count, instances, p.first + static_cast<std::uint32_t>(baseVertex), 0);
            ++I.perf.primitives;
            if (query >= 0)
                I.passEndOcclusionQuery();
            drew = true;
        }
        if (depthRanged)
            I.passSetViewport(I.passViewport[0], I.passViewport[1], I.passViewport[2], I.passViewport[3], 0.f, 1.f);
        if (keep && !pipelinePending) // OT3-1789: a skipped primitive must not be kept as skipped
        {
            // OT3-1029 (round 8): every primitive gone through (pipelines and index lists found or made).
            keep->primCount = static_cast<std::uint8_t>(draw.primitives.size());
            keep->epoch = I.recordEpoch;
            keep->geometryVersion = draw.geometryVersion;
            keep->vsId = draw.vertex.id;
            keep->fsId = draw.fragment.id;
            keep->clip = clipHw;
            keep->vs = pm.vs;
            keep->fs = pm.fs;
            keep->prog = pm.prog;
            keep->colors = I.passColor;
            keep->colorCount = I.passColorCount;
            keep->opaqueAlpha = I.passOpaqueAlpha;
            keep->samples = I.passSamples;
            keep->depth = I.passDepth;
            keep->reversedZ = I.passConv.reversedZ;
            keep->flipY = I.passConv.flipY;
            keep->gl = draw.gl;
            keep->reads = reads;
            keep->usesConstant = usesConstant;
            keep->usesInstance = usesInstance;
            keep->names.clear(); // finding 1321: (its geometry is what holds it)
            omw::wg::keep::Moved::name(keep->names, draw.vertex.id);
            omw::wg::keep::Moved::name(keep->names, draw.fragment.id);
            for (const PrimitiveSource& p : draw.primitives)
                omw::wg::keep::Moved::name(keep->names, p.id);
            I.moved.seal(keep->names);
            keep->valid = true;
        }
        if (I.recording) // OT3-2277: for the record this does not make
            kr->refused = static_cast<std::uint8_t>(pipelinePending ? Unkept::Pipeline : I.recordWhy);
        if (I.recording && drew && !I.recordFail && !pipelinePending && kr->groups.size() == prog->groups.size())
        {
            // OT3-1029 (round 11): what Scene::drawKept checks and binds again.
            kr->program = prog;
            kr->geometry = &cached;
            kr->geometryVersion = draw.geometryVersion;
            kr->epoch = I.recordEpoch;
            kr->bindGroupEpoch = I.bindGroupEpoch;
            kr->texGen = I.texGen;
            kr->setGen = prog->setGen;
            kr->colors = I.passColor;
            kr->colorCount = I.passColorCount;
            kr->opaqueAlpha = I.passOpaqueAlpha;
            kr->samples = I.passSamples;
            kr->depth = I.passDepth;
            kr->reversedZ = I.passConv.reversedZ;
            kr->flipY = I.passConv.flipY;
            kr->clip = clipHw;
            kr->depthNear = draw.gl.depthNear;
            kr->depthFar = draw.gl.depthFar;
            kr->reads = reads;
            kr->usesConstant = usesConstant;
            kr->usesInstance = usesInstance;
            kr->primCount = static_cast<std::uint8_t>(draw.primitives.size());
            kr->names.clear(); // finding 1321
            for (const void* id : { draw.geometryId, draw.vertex.id, draw.fragment.id })
                omw::wg::keep::Moved::name(kr->names, id);
            for (const PrimitiveSource& p : draw.primitives)
                omw::wg::keep::Moved::name(kr->names, p.id);
            for (const KeptDraw::Texture& t : kr->textures)
                omw::wg::keep::Moved::name(kr->names, t.src ? t.src->id : nullptr);
            for (const KeptDraw::Group& kg : kr->groups)
                omw::wg::keep::Moved::name(kr->names, kg.bindGroup);
            I.moved.seal(kr->names);
            kr->valid = true;
        }
        if (drew)
        {
            ++I.stats.draws;
            ++I.perf.draws;
            if (!rec && !pipelinePending)
                cached.seen.add(passSig);
        }
        if (I.passCmds.full())
            I.flushPass(); // OT3-1017: a long pass replays in pieces of ~kFlushWords
        return drew;
    }

    // OT3-1029 (round 11): a draw kept from an earlier frame (KeptDraw, wg_keep.hpp), drawn again: the bind
    // groups, buffers, pipelines and index lists its record holds, each block's bytes from the frame's
    // slices or the record's copy (with the members the bridge found moved written into it first), and
    // the per-draw matrices computed as bindResources computes them. The same calls in the same order
    // as Scene::draw makes for it, so what each draw reads is the same (OMW_WGPU_BLOCK_SUM, and
    // OMW_WGPU_DRAW_SUM: the bytes bound, the pipelines, texture groups, buffers and draw arguments);
    // the frame's miss counts and by-name lines too (the record's unset members, the blocks' unused
    // names, the texture groups' notes, as the full path counts them). Everything that can refuse is
    // checked before the first call.
    bool Scene::shareKept(const KeptDraw& k, std::uint32_t bi, KeptShared& out) const
    {
        out = KeptShared();
        if (!k.valid || bi >= k.blocks.size())
            return false;
        const KeptDraw::Block& kb = k.blocks[bi];
        if (!kb.shareable || !kb.layoutId || kb.matrices || !kb.plan || !kb.unpacked.empty()
            || kb.idents.size() != static_cast<const Impl::BlockPlan*>(kb.plan)->members.size())
            return false;
        const Impl::BlockPlan& plan = *static_cast<const Impl::BlockPlan*>(kb.plan);
        for (const KeptDraw::Source& src : k.sources)
        {
            if (src.block != bi || src.texture)
                continue;
            if (src.dirty || src.unpacked || src.member >= plan.members.size())
                return false;
            const Impl::BlockPlan::Member& mem = plan.members[src.member];
            KeptShared::Source& s = out.sources.emplace_back();
            s.value = src.value;
            s.member = src.member;
            s.uniform = mem.m->reflection.uniforms[mem.ui];
            s.layout = mem.layout;
        }
        if (out.sources.empty())
            return false;
        out.layoutId = kb.layoutId;
        out.size = static_cast<std::uint32_t>(kb.bytes.size());
        out.identHash = kb.identHash;
        out.idents = kb.idents;
        out.bytes = kb.bytes;
        out.valid = true;
        return true;
    }

    bool Scene::drawKept(KeptDraw& k, const DrawInputs& matrices)
    {
        Impl& I = *mImpl;
        I.lastBind.invalidate(); // OT3-1514 (BR1): a kept draw binds its record's groups, not the last full bind's
        if (!k.valid || !I.pass || I.passMuted || I.dumping())
            return false;
        auto refuse = [&]() {
            k.valid = false;
            ++I.perf.keptRefused;
            return false;
        };
        // A view released since may have come back at one of the kept bind groups' addresses: released
        // first, so the epochs below say whether any bind group the record names is gone.
        I.purgeReleasedViews();
        const bool clipHw = I.passClip && omw::wg::hasFeature(WGPUFeatureName_ClipDistances);
        if (!I.keptHolds(k) || k.clip != clipHw
            || k.colorCount != I.passColorCount || k.opaqueAlpha != I.passOpaqueAlpha || k.samples != I.passSamples
            || k.depth != I.passDepth || k.reversedZ != I.passConv.reversedZ || k.flipY != I.passConv.flipY)
            return refuse();
        for (std::uint32_t i = 0; i < I.passColorCount; ++i)
            if (k.colors[i] != I.passColor[i])
                return refuse();
        const Impl::Program& prog = *static_cast<const Impl::Program*>(k.program);
        if (k.groups.size() != prog.groups.size())
            return refuse();
        Impl::VertexBuf& cached = *static_cast<Impl::VertexBuf*>(const_cast<void*>(k.geometry));
        if (cached.version != k.geometryVersion || !(cached.buffer || cached.range.valid()))
            return refuse();
        for (const KeptDraw::Texture& t : k.textures)
            if (t.src && (t.src->version != t.version || t.src->width != t.width || t.src->height != t.height))
                return refuse();
        if (k.setGen != prog.setGen)
        {
            for (const auto& [id, kind] : k.unset)
                if (prog.wasSet(id))
                    return refuse(); // GL reads what that draw set now
            k.setGen = prog.setGen;
        }
        DrawInputs::DrawMatrices dm;
        bool haveMatrices = false;
        for (const KeptDraw::Block& kb : k.blocks)
            if (kb.matrices && !haveMatrices)
            {
                if (!matrices.drawMatrices(dm))
                    return refuse();
                haveMatrices = true;
            }
        // The members the bridge found moved: their blocks' idents now (the bytes are written below, unless
        // a slice of the frame already holds them). A sampler unit that moved: the full path.
        for (const std::uint32_t i : k.dirtyList)
            if (k.sources[i].texture)
                return refuse();
        for (const std::uint32_t i : k.dirtyList)
        {
            KeptDraw::Source& src = k.sources[i];
            KeptDraw::Block& kb = k.blocks[src.block];
            if (!src.unpacked)
            {
                src.unpacked = true;
                kb.unpacked.push_back(i);
            }
            if (kb.layoutId)
            {
                omw::wg::perf::ValueIdent now{ src.value.source, src.value.version };
                if (!src.value.source)
                    now = omw::wg::perf::ValueIdent{ nullptr, src.value.token };
                kb.identHash ^= omw::wg::perf::identShare(src.member, kb.idents[src.member])
                    ^ omw::wg::perf::identShare(src.member, now);
                kb.idents[src.member] = now;
            }
        }

        const bool timed = I.drawTimes.tick(I.perf);
        struct DrawTimer
        {
            double* sum;
            const double start;
            ~DrawTimer()
            {
                if (sum)
                    *sum += emscripten_get_now() - start;
            }
        } timer{ timed ? &I.perf.drawMs : nullptr, timed ? emscripten_get_now() : 0.0 };

        for (const auto& [id, kind] : k.unset)
            I.noteMiss(false, static_cast<MissKind>(kind), id);
        std::size_t nextBlock = 0;
        for (std::uint32_t g = 0; g < prog.groups.size(); ++g)
        {
            const Impl::BindGroupLayoutInfo& info = prog.groups[g];
            const KeptDraw::Group& kg = k.groups[g];
            if (kg.textures)
            {
                // As a TextureBindMemo hit: its notes once per run of the same notes, the kept bind group.
                Impl::Program::TextureGroupPlan& tp = prog.texturePlan(g);
                if (!(tp.pendingDraws && tp.pendingNotes == kg.notes))
                {
                    I.flushTextureNotes(tp);
                    tp.pendingNotes = kg.notes;
                }
                if (!kg.notes.empty() && tp.pendingDraws++ == 0 && !tp.queued)
                {
                    tp.queued = true;
                    I.notedGroups.emplace_back(&prog, g);
                }
                ++I.perf.textureGroupMemo;
                WGPUBindGroup bg = static_cast<WGPUBindGroup>(const_cast<void*>(kg.bindGroup));
                if (I.encState.bindGroup(g, bg, nullptr, 0))
                    I.passSetBindGroup(g, bg, 0, nullptr);
                continue;
            }
            std::vector<std::uint32_t>& offsets = I.keptOffsets;
            std::vector<std::uintptr_t>& key = I.keptKey;
            offsets.clear();
            key.clear();
            key.push_back(reinterpret_cast<std::uintptr_t>(info.layout));
            for (std::size_t bi = 0; bi < info.blocks.size(); ++bi)
            {
                const ReflectedBlock& b = info.blocks[bi];
                const std::size_t kbi = nextBlock++;
                if (kbi >= k.blocks.size())
                    return refuse();
                KeptDraw::Block& kb = k.blocks[kbi];
                Impl::BlockPlan& plan = *static_cast<Impl::BlockPlan*>(const_cast<void*>(kb.plan));
                // The block's unused names, counted per draw as bindResources counts them.
                if (plan.unusedGen != prog.setGen)
                {
                    I.flushUnused(plan);
                    plan.unusedLive.clear();
                    for (const std::uint32_t id : plan.unused)
                        if (!prog.wasSet(id))
                            plan.unusedLive.push_back(id);
                    plan.unusedGen = prog.setGen;
                }
                if (!plan.unusedLive.empty() && plan.unusedDraws++ == 0)
                    I.unusedPlans.push_back(&plan);
                ++I.perf.uniformBlocks;
                std::uint32_t chunk = 0;
                std::uint64_t offset = 0;
                if (kb.shared)
                {
                    // OT3-1029 (round 13): the block every kept draw sharing it binds, its slice of the frame found
                    // or written once per frame and change of its values (the bridge handed those in: moved()).
                    KeptShared& sh = *kb.shared;
                    if (!sh.valid || sh.size != b.size || sh.layoutId != kb.layoutId)
                        return refuse();
                    if (sh.sliceSerial == I.frameSerial && sh.sliceGen == sh.gen)
                    {
                        chunk = sh.chunk;
                        offset = sh.offset;
                        ++I.perf.uniformSlices;
                    }
                    else
                    {
                        if (const omw::wg::perf::BlockSliceCache::Slice* hit = I.blockSlices.find(
                                sh.layoutId, sh.identHash, sh.idents.data(), sh.idents.size(), I.frameSerial))
                        {
                            chunk = hit->chunk;
                            offset = hit->offset;
                            ++I.perf.uniformSlices;
                        }
                        else
                        {
                            for (const std::uint32_t i : sh.unpacked)
                            {
                                KeptShared::Source& src = sh.sources[i];
                                src.unpacked = false;
                                std::uint64_t token = 0;
                                omw::wg::uniforms::writeAnswer(src.uniform, src.layout, token, src.floats(),
                                    src.value.ints, src.value.count, src.value.token, sh.bytes.data(), b.size,
                                    I.blockScratch.data());
                            }
                            sh.unpacked.clear();
                            const std::optional<RingSlice> off = I.ringAlloc(I.uniformRing, b.size);
                            if (!off)
                                return refuse();
                            chunk = off->chunk;
                            offset = off->offset;
                            I.perf.uniformBytes += b.size;
                            std::memcpy(I.uniformRing.mirrors[chunk].data() + offset, sh.bytes.data(), b.size);
                            I.blockSlices.keep(sh.layoutId, sh.identHash, sh.idents.data(), sh.idents.size(), I.frameSerial,
                                chunk, offset);
                        }
                        sh.sliceSerial = I.frameSerial;
                        sh.sliceGen = sh.gen;
                        sh.chunk = chunk;
                        sh.offset = offset;
                    }
                }
                else if (kb.matrices)
                {
                    // bindResources' direct path: the three matrices into the program's mirror, a member whose
                    // answer carries its last write's token kept, the slice reused when no byte changed.
                    std::uint8_t* block = plan.last.data();
                    bool changed = false;
                    for (std::size_t q = 0; q < plan.asked.size(); ++q)
                    {
                        UniformValue& v = plan.answers[q];
                        const std::uint8_t which = plan.matrix[q];
                        v.floats = which == 0 ? dm.modelView : which == 1 ? dm.modelViewProjection : dm.normal;
                        v.ints = nullptr;
                        v.count = which == 2 ? 9 : 16;
                        v.token = which == 2 ? dm.normalToken : 0;
                        v.source = nullptr;
                        plan.found[q] = v.floats != nullptr;
                        Impl::BlockPlan::Member& mem = plan.members[plan.asked[q]];
                        if (!plan.found[q])
                            continue; // (drawMatrices answers all three)
                        if (omw::wg::uniforms::sameToken(mem.token, v.token))
                        {
                            ++I.perf.uniformsSame;
                            continue;
                        }
                        const ReflectedUniform& u = mem.m->reflection.uniforms[mem.ui];
                        changed |= omw::wg::uniforms::writeAnswer(u, mem.layout, mem.token, v.floats, v.ints, v.count,
                            v.token, block, b.size, I.blockScratch.data());
                        prog.markSet(mem.id);
                    }
                    plan.batch.owner = nullptr;
                    plan.batch.sparse = false;
                    ++I.perf.drawBlocksDirect;
                    if (plan.memo.reusable(I.frameSerial, !changed))
                    {
                        chunk = plan.memo.chunk;
                        offset = plan.memo.offset;
                        ++I.perf.uniformBlocksReused;
                    }
                    else
                    {
                        const std::optional<RingSlice> off = I.ringAlloc(I.uniformRing, b.size);
                        if (!off)
                        {
                            plan.memo = omw::wg::perf::BlockMemo();
                            return refuse();
                        }
                        chunk = off->chunk;
                        offset = off->offset;
                        I.perf.uniformBytes += b.size;
                        std::memcpy(I.uniformRing.mirrors[chunk].data() + offset, block, b.size);
                        plan.memo.remember(I.frameSerial, chunk, offset);
                    }
                }
                else
                {
                    if (kb.bytes.size() != b.size)
                        return refuse();
                    const omw::wg::perf::BlockSliceCache::Slice* hit = kb.layoutId
                        ? I.blockSlices.find(kb.layoutId, kb.identHash, kb.idents.data(), kb.idents.size(), I.frameSerial)
                        : nullptr;
                    if (hit)
                    {
                        // (the slice holds what the moved members are now; `bytes` takes them when uploaded)
                        chunk = hit->chunk;
                        offset = hit->offset;
                        ++I.perf.uniformSlices;
                    }
                    else
                    {
                        for (const std::uint32_t i : kb.unpacked)
                            {
                                KeptDraw::Source& src = k.sources[i];
                                src.unpacked = false;
                                const Impl::BlockPlan::Member& mem = plan.members[src.member];
                                const ReflectedUniform& u = mem.m->reflection.uniforms[mem.ui];
                                std::uint64_t token = 0; // (the record's own copy: the mirror's tokens untouched)
                                omw::wg::uniforms::writeAnswer(u, mem.layout, token, src.value.floats, src.value.ints,
                                    src.value.count, src.value.token, kb.bytes.data(), b.size, I.blockScratch.data());
                            }
                        kb.unpacked.clear();
                        const std::optional<RingSlice> off = I.ringAlloc(I.uniformRing, b.size);
                        if (!off)
                            return refuse();
                        chunk = off->chunk;
                        offset = off->offset;
                        I.perf.uniformBytes += b.size;
                        std::memcpy(I.uniformRing.mirrors[chunk].data() + offset, kb.bytes.data(), b.size);
                        if (kb.layoutId)
                            I.blockSlices.keep(kb.layoutId, kb.identHash, kb.idents.data(), kb.idents.size(), I.frameSerial,
                                chunk, offset);
                    }
                }
#ifdef OMW_WGPU_BLOCK_SUM
                omw::wg::perf::gBlockSum = (omw::wg::perf::gBlockSum ^ (std::uint64_t(g) << 56 | std::uint64_t(bi) << 48))
                        * 0x100000001b3ull
                    ^ omw::wg::perf::wordHash(I.uniformRing.mirrors[chunk].data() + offset, b.size);
                if (omw::wg::perf::gBlockSumLog)
                    std::fprintf(omw::wg::perf::gBlockSumLog, "K %u %zu %016llx\n", g, bi,
                        (unsigned long long)omw::wg::perf::wordHash(I.uniformRing.mirrors[chunk].data() + offset, b.size));
                for (const Impl::BlockPlan::Member& mem : plan.members) // round 12: by name
                    omw::wg::perf::namedMember(mem.m->reflection.uniforms[mem.ui].name,
                        I.uniformRing.mirrors[chunk].data() + offset + mem.layout.offset, mem.layout.extent);
#endif
                offsets.push_back(static_cast<std::uint32_t>(offset));
                key.push_back(reinterpret_cast<std::uintptr_t>(I.uniformRing.buffers[chunk]));
            }
#ifdef OMW_WGPU_BLOCK_SUM
            omw::wg::perf::namedFold();
#endif
            const WGPUBindGroup bg = I.bindGroupFor(prog, g, info, key, I.scratchEntries);
            if (I.encState.bindGroup(g, bg, offsets.data(), offsets.size()))
                I.passSetBindGroup(g, bg, offsets.size(), offsets.data());
        }
        for (const std::uint32_t i : k.dirtyList)
            k.sources[i].dirty = false;
        k.dirtyList.clear();

        // The geometry's buffers as Scene::draw binds a cached geometry.
        WGPUBuffer vbuf = I.vertexBufferOf(cached);
        WGPUBuffer dbuf = vbuf, ibuf = vbuf;
        std::uint64_t voff = 0, doff = 0, ioff = 0;
        std::int32_t baseVertex = 0;
        if (cached.range.valid())
        {
            baseVertex = omw::wg::arena::baseVertexOf(cached.range.offset, cached.stride);
            doff = cached.range.offset + cached.perDrawAt;
            ++I.perf.arenaDraws;
        }
        else
        {
            doff = cached.perDrawAt;
            ioff = alignUp64(cached.perDrawAt + std::max<std::uint32_t>(cached.layout.drawStride, 4), 256);
        }
        if (readsVertexBuffer(k.reads, PerVertexBuffer) && I.encState.vertexBuffer(PerVertexBuffer, vbuf, voff, WGPU_WHOLE_SIZE))
            I.passSetVertexBuffer(PerVertexBuffer, vbuf, voff, WGPU_WHOLE_SIZE);
        if (readsVertexBuffer(k.reads, PerDrawBuffer) && I.encState.vertexBuffer(PerDrawBuffer, dbuf, doff, WGPU_WHOLE_SIZE))
            I.passSetVertexBuffer(PerDrawBuffer, dbuf, doff, WGPU_WHOLE_SIZE);
        if (k.usesConstant && I.encState.vertexBuffer(ConstantBuffer, I.constantAttrib, 0, 16))
            I.passSetVertexBuffer(ConstantBuffer, I.constantAttrib, 0, 16);
        if (k.usesInstance && I.encState.vertexBuffer(PerInstanceBuffer, ibuf, ioff, WGPU_WHOLE_SIZE))
            I.passSetVertexBuffer(PerInstanceBuffer, ibuf, ioff, WGPU_WHOLE_SIZE);
        float minDepth = 0.f, maxDepth = 1.f;
        const bool depthRanged = viewportDepthRange(k.depthNear, k.depthFar, I.passConv.reversedZ, minDepth, maxDepth);
        if (depthRanged)
            I.passSetViewport(I.passViewport[0], I.passViewport[1], I.passViewport[2], I.passViewport[3], minDepth,
                maxDepth);
        bool drew = false;
        for (std::size_t pi = 0; pi < k.primCount; ++pi)
        {
            const KeptDraw::Prim& p = k.prims[pi];
            if (p.skip)
                continue;
            WGPURenderPipeline pipe = static_cast<WGPURenderPipeline>(const_cast<void*>(p.pipeline));
            if (I.encState.pipeline(pipe))
                I.passSetPipeline(pipe);
            if (const auto* ib = static_cast<const Impl::IndexBuf*>(p.indices))
            {
                WGPUBuffer indices = I.indexBufferOf(*ib);
                if (I.encState.indexBuffer(indices, static_cast<std::uint32_t>(ib->format), 0, WGPU_WHOLE_SIZE))
                    I.passSetIndexBuffer(indices, toWgpu(ib->format), 0, WGPU_WHOLE_SIZE);
                I.passDrawIndexed(ib->count, p.instances, ib->firstIndex, baseVertex, 0);
            }
            else
                I.passDraw(p.count, p.instances, p.first + static_cast<std::uint32_t>(baseVertex), 0);
            ++I.perf.primitives;
            drew = true;
        }
        if (depthRanged)
            I.passSetViewport(I.passViewport[0], I.passViewport[1], I.passViewport[2], I.passViewport[3], 0.f, 1.f);
        if (drew)
        {
            ++I.stats.draws;
            ++I.perf.draws;
            ++I.perf.keptDraws;
            ++omw::wg::perf::gKeptDraws;
        }
        if (I.passCmds.full())
            I.flushPass();
        return true;
    }

    bool Scene::dispatch(const ComputeSource& c)
    {
        Impl& I = *mImpl;
        if (!I.frameOpen || !c.inputs)
            return false;
        const auto m = I.moduleFor(c.shader, false);
        if (!m || m->reflection.stage != "compute")
        {
            ++I.stats.missingModules;
            return false;
        }
        const Impl::Program* prog = I.programFor(m, nullptr);
        WGPUComputePipeline& pipe = I.computePipelines[m.get()];
        if (!pipe)
        {
            WGPUComputePipelineDescriptor d = {};
            d.label = sv(m->path);
            d.layout = prog->layout;
            d.compute.module = m->module;
            d.compute.entryPoint = sv(m->reflection.entry);
            const double t0 = emscripten_get_now(); // OT3-1074 follow-up: pipelineMs
            pipe = wgpuDeviceCreateComputePipeline(omw::wg::device(), &d);
            I.perf.pipelineMs += emscripten_get_now() - t0;
            ++I.perf.pipelinesCreated;
            I.pipelineStats.onCreate();
        }
        const bool resume = I.pass != nullptr;
        const bool resumePost = resume && I.postScenePass;
        endPass();
        WGPUComputePassDescriptor cd = {};
        cd.timestampWrites = I.timePass(omw::wg::gputime::partOf(false, false, I.postSceneThisFrame)); // OT3-1893
        WGPUComputePassEncoder cp = wgpuCommandEncoderBeginComputePass(I.encoder, &cd);
        wgpuComputePassEncoderSetPipeline(cp, pipe);
        const bool bound = I.bindResources(*prog, *c.inputs, nullptr, cp);
        if (bound)
            wgpuComputePassEncoderDispatchWorkgroups(cp,
                workgroupCount(c.invocations[0], m->reflection.workgroup[0]),
                workgroupCount(c.invocations[1], m->reflection.workgroup[1]),
                workgroupCount(c.invocations[2], m->reflection.workgroup[2]));
        wgpuComputePassEncoderEnd(cp);
        wgpuComputePassEncoderRelease(cp);
        if (resume)
        {
            PassTarget again = I.lastTarget;
            again.clearColor = again.clearDepth = false;
            if (resumePost)
                beginPostScenePass(again, I.postCfg); // WG10: the scene continues on the post targets
            else
                beginPass(again);
        }
        return bound;
    }

    // ---- OT3-963: an inner render-to-texture pass ----------------------------------------------------
    bool Scene::beginInnerPass(const PassTarget& target)
    {
        Impl& I = *mImpl;
        if (!I.frameOpen || I.inner.open)
            return false;
        I.inner.open = true;
        I.inner.resume = planInnerResume(I.pass != nullptr, I.postScenePass);
        I.inner.camera = I.lastTarget;
        I.inner.camera.clearColor = I.inner.camera.clearDepth = false; // it continues
        // The camera's WG12 reads wait for its real end, not for this pass (beginPass flushes the
        // reads of a pass on another target).
        I.inner.pendingReads.swap(I.pendingReads);
        I.inner.pendingReadsPass = I.pendingReadsPass;
        beginPass(target); // ends the camera's pass
        if (!I.pass)
        {
            endInnerPass(); // nothing to draw into: the camera continues at once
            return false;
        }
        return true;
    }

    void Scene::endInnerPass()
    {
        Impl& I = *mImpl;
        if (!I.inner.open)
            return;
        I.inner.open = false;
        endPass();
        I.pendingReads.swap(I.inner.pendingReads);
        I.pendingReadsPass = I.inner.pendingReadsPass;
        I.inner.pendingReads.clear();
        if (!I.frameOpen || !I.inner.resume.reopen)
            return;
        if (I.inner.resume.postScene)
            beginPostScenePass(I.inner.camera, I.postCfg); // WG10: the scene continues on the post targets
        else
            beginPass(I.inner.camera);
    }

    // ---- OT3-984: the opaque depth ---------------------------------------------------------------------
    const TextureSource* Scene::copyOpaqueDepth()
    {
        Impl& I = *mImpl;
        const OpaqueDepthPlan plan
            = planOpaqueDepthCopy(true, I.frameOpen && I.pass != nullptr && I.postScenePass, I.inner.open);
        if (plan.logNoScene)
            I.logOnce("opaquedepth:noscene",
                "[gpu] opaque depth wanted outside the scene pass on the post targets: not written");
        if (!plan.copy)
            return nullptr;
        // The scene pass's depth attachment is always stored (wg_post sceneAttachments), so the
        // segment that continues below finds it as it was, and so does the copy.
        PassTarget again = I.lastTarget;
        again.clearColor = again.clearDepth = false;
        endPass();
        const bool written = omw::wg::post::encodeOpaqueDepth(I.encoder, I.post);
        if (written)
        {
            ++I.perf.opaqueDepthCopies;
            if (I.post.depthMs)
                ++I.stats.passes; // the resolve pass
            if (I.opaqueTex.texture != I.post.opaqueDepth)
                I.wrapOpaqueDepth(I.post.opaqueDepth); // first use (or new targets): a new view
        }
        else
            I.logOnce("opaquedepth:fail", "[gpu] opaque depth could not be written (no scene depth or texture)");
        beginPostScenePass(again, I.postCfg); // WG10: the scene continues on the post targets, with loads
        return written && I.opaqueTex.view ? &I.opaqueSrc : nullptr;
    }

    // ---- WG12 readback points (OT3-254) -------------------------------------------------------------
    bool Scene::preGuiPoint()
    {
        Impl& I = *mImpl;
        if (!I.frameOpen || !I.surfaceTexture)
            return false;
        if (!omw::wg::readback::preGuiWanted()) // also marks this frame as one that drew GUI
            return false;
        const bool resume = I.pass != nullptr;
        const bool resumePost = resume && I.postScenePass;
        endPass();
        omw::wg::readback::encodePreGui(I.encoder, I.surfaceTexture, static_cast<int>(I.surfaceWidth),
            static_cast<int>(I.surfaceHeight));
        if (resume)
        {
            PassTarget again = I.lastTarget;
            again.clearColor = again.clearDepth = false;
            if (resumePost)
                beginPostScenePass(again, I.postCfg);
            else
                beginPass(again);
        }
        return true;
    }

    void Scene::readAfterPass(const TextureSource* target)
    {
        Impl& I = *mImpl;
        if (!I.frameOpen || !target)
            return;
        if (I.pendingReadsPass != I.lastTarget.id)
            I.pendingReads.clear(); // stale: a pass that ended without a flush (none expected)
        I.pendingReadsPass = I.lastTarget.id;
        if (std::find(I.pendingReads.begin(), I.pendingReads.end(), target) == I.pendingReads.end())
            I.pendingReads.push_back(target);
    }

    // ---- WG10 post-processing (OT3-252) -----------------------------------------------------------
    void Scene::beginPostScenePass(const PassTarget& camera, const PostSceneConfig& cfg)
    {
        Impl& I = *mImpl;
        if (!I.frameOpen)
            return;
        endPass();
        I.passMuted = false;
        if (!I.ensurePostTargets(cfg))
        {
            I.logOnce("post:targets", "[gpu] post targets could not be created: the scene draws nothing this frame");
            return;
        }
        const omw::wg::post::ScenePassOps ops
            = omw::wg::post::scenePassOps(I.post.plan, camera.clearColor, camera.clearDepth);
        WGPURenderPassColorAttachment colour[2] = {};
        WGPURenderPassDepthStencilAttachment depth = {};
        WGPUTextureView views[5] = {};
        // The camera's own clear depth (setCameraClearDepth: 0 under the engine's reverse-Z, else 1).
        const std::size_t n
            = omw::wg::post::sceneAttachments(I.post, ops, camera.clearRGBA, camera.clearDepthValue, colour, depth, views);
        WGPURenderPassDescriptor d = {};
        d.label = sv("omw-post-scene");
        d.colorAttachmentCount = n;
        d.colorAttachments = colour;
        d.depthStencilAttachment = &depth;
        d.occlusionQuerySet = I.occlusionSet; // WG7: the sun's queries draw in the scene camera's pass
        d.timestampWrites = I.timePass(omw::wg::gputime::Part::Scene); // OT3-1893
        I.cutPiece("the scene");
        I.pass = wgpuCommandEncoderBeginRenderPass(I.encoder, &d);
        I.encState.reset(); // OT3-983: a new encoder has nothing bound
        I.lastBind.invalidate(); // OT3-1514: a pass handle may come back at an earlier one's address
        I.passQueries = I.occlusionSet != nullptr;
        omw::wg::post::releaseViews(views); // the pass holds its own references
        ++I.stats.passes;
        I.passViewport[0] = I.passViewport[1] = 0.f;
        I.passViewport[2] = static_cast<float>(cfg.width);
        I.passViewport[3] = static_cast<float>(cfg.height);

        I.passColorCount = static_cast<std::uint8_t>(n);
        I.passOpaqueAlpha = 0; // the post targets are RGBA8/RGBA16F (postprocessor.cpp, web)
        I.passColor[0] = fromWgpu(I.post.colourFormat);
        if (n > 1)
            I.passColor[1] = TexFormat::RGBA8Unorm;
        I.passDepth = TexFormat::Depth32Float;
        I.passSamples = static_cast<std::uint8_t>(ops.multisampled ? I.post.plan.sceneSamples : 1);
        I.passConv = PassConvention();
        I.passConv.reversedZ = false; // no bridge-imposed reverse: the engine's depth per draw (OT3-922)
        I.passConv.flipY = true; // rows in GL order: post samples them as GL does
        I.passClip = false;
        I.lastTarget = camera;
        I.postScenePass = true;
        I.postSceneThisFrame = true;
        I.postDepthResolved = false;
    }

    bool Scene::postSceneRendered() const
    {
        return mImpl->postSceneThisFrame;
    }

    void Scene::resolvePostDepth()
    {
        Impl& I = *mImpl;
        endPass();
        I.postScenePass = false;
        if (!I.frameOpen || !I.postSceneThisFrame || I.postDepthResolved)
            return;
        omw::wg::post::encodeDepthResolve(I.encoder, I.post); // no-op without MSAA
        I.postDepthResolved = true;
    }

    bool Scene::postSceneScaled() const
    {
        const Impl& I = *mImpl;
        return I.postCfg.width != I.surfaceWidth || I.postCfg.height != I.surfaceHeight;
    }

    bool Scene::presentPostScene(int target)
    {
        Impl& I = *mImpl;
        endPass();
        I.postScenePass = false;
        const WGPUTexture shown = omw::wg::post::textureFor(I.post, target);
        if (!I.frameOpen || !shown || !I.surfaceView)
            return false;
        const bool ok = omw::wg::post::encodeBlit(I.encoder, shown, I.surfaceView, omw::wg::surfaceFormat());
        if (ok)
            ++I.stats.passes;
        return ok;
    }

    void Scene::ensurePostWork(unsigned mask)
    {
        namespace post_ = omw::wg::post;
        Impl& I = *mImpl;
        // ?lazywork=0: all three at once, as before OT3-3639.
        static const bool all = std::getenv("OPENMW_ALL_WORK_PICTURES") != nullptr;
        if (all)
            mask = post_::kAllWork;
        for (int k = 0; k < 3; ++k)
            if ((mask >> k & 1) != 0 && I.post.sceneColour && !I.post.pingPong[k])
            {
                post_::createPingPong(I.post, k);
                I.wrapPostTexture(static_cast<post_::UnitSource>(static_cast<int>(post_::UnitSource::PingPong0) + k),
                    I.post.pingPong[k], I.postFormat, false);
            }
    }

    const TextureSource* Scene::postTexture(omw::wg::post::UnitSource source)
    {
        Impl& I = *mImpl;
        if (source == omw::wg::post::UnitSource::Neutral)
            return I.neutralSource();
        const int i = Impl::postSlot(source);
        if (i < 0 || !I.postTex[i].view)
            return nullptr;
        return &I.postSrc[i];
    }

    bool Scene::modulesAvailable(const ShaderSource& vertex, const ShaderSource& fragment)
    {
        Impl& I = *mImpl;
        return I.moduleFor(vertex, false) && I.moduleFor(fragment, false);
    }

    std::vector<OcclusionResult> Scene::takeOcclusionResults()
    {
        std::vector<OcclusionResult> out;
        out.swap(mImpl->occlusionResults);
        return out;
    }

    void Scene::forgetObject(const void* id)
    {
        Impl& I = *mImpl;
        if (auto it = I.textures.find(id); it != I.textures.end())
        {
            I.releaseTexKeepingBindGroups(it->second);
            I.textures.erase(it);
        }
        // OT3-1020: an arena range is held until the frame's submit, a buffer of its own released.
        if (auto it = I.vertexBuffers.find(id); it != I.vertexBuffers.end())
        {
            I.freeVertexStorage(it->second);
            I.vertexBuffers.erase(it);
        }
        if (auto it = I.indexBuffers.find(id); it != I.indexBuffers.end())
        {
            I.freeIndexStorage(it->second);
            I.indexBuffers.erase(it);
        }
        I.moduleByShader.erase({ id, false });
        I.moduleByShader.erase({ id, true });
        for (auto it = I.fallbackByPair.begin(); it != I.fallbackByPair.end();) // OT3-1801: same address rule
            it = (std::get<0>(it->first) == id || std::get<1>(it->first) == id) ? I.fallbackByPair.erase(it) : std::next(it);
        I.programMemo = Impl::ProgramMemo(); // OT3-983: a new shader may come back at this address
        ++I.recordEpoch; // OT3-1029 (round 8): no kept draw record names what went
        I.moved.one(id);
        if (I.genListener)
        {
            I.genListener->textureGone(id); // (the address says nothing about what it was)
            I.genListener->geometryGone(id);
        }
        // WG9: a cascade texture; its array goes when it held the last cascade.
        if (omw::wg::shadows::CascadeSlot slot; I.cascades.find(id, slot))
        {
            ++I.texGen; // OT3-1029: its slot may go to another source
            I.moved.all();
        }
        if (const int g = I.cascades.forget(id); g >= 0)
        {
            I.retireShadowArray(g);
            I.logShadowMemory();
        }
    }
}

extern "C"
{
    // For the harness: loading is over, count pipelines created from now on.
    EMSCRIPTEN_KEEPALIVE void omw_wgpu_mark_warm()
    {
        OmwWgpu::Scene::instance().markWarm();
    }

    // Draws recorded in the last WebGPU frame (a harness probe that the scene path runs).
    EMSCRIPTEN_KEEPALIVE double omw_wgpu_last_draws()
    {
        return static_cast<double>(OmwWgpu::Scene::instance().lastFrameStats().draws);
    }

    EMSCRIPTEN_KEEPALIVE double omw_wgpu_pipelines_after_warmup()
    {
        return static_cast<double>(OmwWgpu::Scene::instance().pipelineStats().createdAfterWarmup);
    }

    // OT3-1789: async pipeline creations still in flight, started, and draws skipped meanwhile
    // (which: 0 pending, 1 started, 2 deferred draws, 3 failed).
    EMSCRIPTEN_KEEPALIVE double omw_wgpu_pipelines_async(int which)
    {
        const auto& st = OmwWgpu::Scene::instance().pipelineStats();
        return static_cast<double>(which == 0 ? st.asyncPending
                : which == 1                  ? st.asyncStarted
                : which == 2                  ? st.deferredDraws
                                              : st.asyncFailed);
    }

    // Finding 2582: the browser's answer to omw_wg_work_done_js.
    EMSCRIPTEN_KEEPALIVE void omw_wg_work_done(int asker, int ok)
    {
        if (asker >= 0 && asker < OmwWgpu::WorkDoneAskers && OmwWgpu::gWorkDone[asker])
            OmwWgpu::gWorkDone[asker](ok);
    }

    // Finding 829: MWGui::ScreenFader keeps the screen black while the last frame left something out.
    EMSCRIPTEN_KEEPALIVE int omw_wgpu_picture_waiting()
    {
        return OmwWgpu::Scene::instance().pictureWaiting() ? 1 : 0;
    }

    // OT3-1792: the loading-screen pipeline prewarm, for the harness (which: 0 phase: 0 idle (no
    // recorded list), 1 running, 2 ready, 3 timed out; 1 recorded keys to prewarm, 2 started, 3
    // landed or skipped, 4 failed).
    EMSCRIPTEN_KEEPALIVE double omw_wgpu_prewarm(int which)
    {
        const OmwWgpu::PrewarmState& st = OmwWgpu::prewarmState();
        return static_cast<double>(which == 0 ? static_cast<std::size_t>(st.phase)
                : which == 1                  ? st.total
                : which == 2                  ? st.started
                : which == 3                  ? st.done
                                              : st.failed);
    }

    // OT3-1792: MWGui::LoadingScreen asks whether to keep the loading screen up (1) while the
    // prewarm runs; `heldMs` is how long it has held. Past kPrewarmHoldMs: 0 for good.
    EMSCRIPTEN_KEEPALIVE int omw_wgpu_prewarm_hold(double heldMs)
    {
        // OT3-3339: the end of the first load is inside main(), where nothing can land: the page's screen waits (finding 1669).
        if (omw::wg::deviceStarting())
            return 0;
        return OmwWgpu::prewarmState().holdLoadingScreen(heldMs) ? 1 : 0;
    }
}
