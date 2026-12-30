// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-248 (WG6): the device side of the WebGPU scene path.
//
// BUILT ONLY WITH OMW_WEBGPU=1. Three layers, each in its own file:
//   osg_wgpu_bridge.cpp  OSG -> plain structs (DrawSource, PassTarget, TextureSource). Knows OSG,
//                        not WebGPU. Hooks the draw traversal (see that file).
//   wgpu_scene.cpp       plain structs -> WebGPU (this interface). Knows webgpu.h, not OSG:
//                        caches of shader modules, pipelines, bind groups, textures, samplers and
//                        buffers; one render pass per OSG camera; one submit per frame.
//   scene_logic.cpp      the pure decisions both use, host unit-tested.
// omw_webgpu.cpp (WG4) owns the adapter/device/surface; this uses them through wg_device.hpp
// (omw::wg::device(), queue(), hasFeature(), acquireSurfaceTexture(), the frame hooks).
//
// Objects are identified by the OSG object's address plus a version (osg's modifiedCount): the
// scene re-uploads when the version changes and never dereferences the address. The bridge calls
// forgetObject() from the OSG objects' release path so a reused address is not mistaken for the
// old object (see the bridge for the remaining gap).

#pragma once

#include "scene_logic.hpp"
#include "wg_device.hpp"
#include "wg_moved.hpp"
#include "wg_perf.hpp"
#include "wg_post.hpp"
#include "wg_shadows.hpp"
#include "wg_uniforms.hpp"

#include <webgpu/webgpu.h>

#include <cstdint>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

namespace OmwWgpu
{
    // ---- plain inputs the bridge fills --------------------------------------------------------
    // OT3-983: views into the bridge's per-shader record (ShaderInfo, alive until the osg::Shader
    // is deleted), not copies: a draw built three std::strings per shader, the template name past
    // the small-string buffer ("compatibility/objects.vert": a heap allocation per draw).
    struct ShaderSource
    {
        std::string_view templateName; // "compatibility/objects.vert"
        // sha256(source as WebGL compiles it)[0:16], the wgsl-bake.mjs module key; empty for a
        // template with no WebGL source (looked up by template name only).
        std::string_view hash16;
        const std::string* glsl = nullptr; // that source, recorded on a miss for the WG5 corpus
        const void* id = nullptr; // the osg::Shader, for caching the lookup
        std::string_view stage; // "vert"/"frag"/"comp" from the osg::Shader type (omwfx names carry none)
        std::string_view key; // OT3-1801: ShaderManager's permutation key, for the nearest-key fallback (may be empty)
    };

    struct TextureLevelData
    {
        const std::uint8_t* data = nullptr;
        std::size_t size = 0;
    };
    struct TextureLayerData
    {
        std::vector<TextureLevelData> levels; // level 0 first; one entry if the image has no mips
    };
    struct TextureSource
    {
        const void* id = nullptr;
        std::uint32_t version = 0;
        // For log lines only: the osg::Texture's name, else its first image's file name.
        std::string name;
        TextureDim dim = TextureDim::D2;
        std::uint32_t width = 0, height = 0, depthOrLayers = 1;
        // Image-backed: GL formats as osg::Image reports them, one layer per array slice / cube face.
        std::uint32_t internalFormat = 0, pixelFormat = 0, dataType = 0;
        std::vector<TextureLayerData> layers;
        bool wantsMips = true;
        // Render target (an RTT camera attachment, or a texture with no image): allocated, not
        // uploaded, from `internalFormat`.
        bool renderTarget = false;
        bool storage = false; // also bound as a storage texture (ripples, WG8)
        // A render target the engine draws itself and then mips (terrain composite maps, OT3-248 /
        // OT3-917): allocated with the full chain when its sampler minifies with mips (level 0 is
        // the attachment); Scene::generateMips fills levels 1..n. Every other target has one level.
        bool fillsOwnMips = false;
        // WG9: osg::Texture::getShadowComparison() on: its GL compare function (GL_LEQUAL for the
        // cascade maps, GL_ALWAYS for the fake/fallback maps); 0 off. A square depth render
        // target with it is a shadow cascade: stored as a layer of a 2D array (wg_shadows.hpp).
        std::uint32_t shadowCompare = 0;
        SamplerDesc sampler;
    };

    struct VertexStream
    {
        VertexSlot slot = VertexSlot::Position;
        std::uint32_t index = 0;
        const void* data = nullptr;
        std::size_t count = 0; // elements
        std::uint32_t glType = Gl::FLOAT;
        std::uint32_t components = 3;
        bool normalized = false;
        bool overall = false; // BIND_OVERALL: one element for the whole draw
        // OT3-248: glVertexAttribDivisor of a generic attribute (the osg::VertexAttribDivisor applied
        // for its index): 1 = one element per instance (groundcover), 0 = per vertex.
        std::uint32_t divisor = 0;
    };

    struct PrimitiveSource
    {
        const void* id = nullptr; // the osg::PrimitiveSet
        std::uint32_t version = 0;
        std::uint32_t glMode = Gl::TRIANGLES;
        // DrawElements: the index data (glType UNSIGNED_BYTE/SHORT/INT). DrawArrays: null.
        const void* indices = nullptr;
        std::uint32_t glType = Gl::UNSIGNED_SHORT;
        std::uint32_t first = 0; // DrawArrays first
        std::uint32_t count = 0;
        std::uint32_t instances = 1;
    };

    // What a draw's shaders may read, asked by name/unit as the reflection lists them.
    struct UniformValue
    {
        const float* floats = nullptr;
        const std::int32_t* ints = nullptr;
        std::size_t count = 0; // scalars
        // OT3-1025: nonzero: the same values as every other answer with this token (wg_perf.hpp
        // newValueToken: one counter, never reused for other values); 0: no promise. A block member
        // whose last write came with this token keeps its bytes without a comparison.
        std::uint64_t token = 0;
        // OT3-1029 (round 9): the object the values are read from and its version (the bridge: the
        // osg::Uniform and its modified count). While the source lives, the same (source, version) is
        // the same values, whichever program or location it is answered for (a token only says "the
        // same as the last answer with this token"). Null: no source (the token, if any, names them).
        const void* source = nullptr;
        std::uint32_t version = 0;
    };
    // OT3-1025: one ask of a batch (DrawInputs::uniformsId): the scene's name id and the name.
    // (OMW_WGPU_UNIFORM_TOKENS: tools/scene-bench builds against scenes before and after this.)
#define OMW_WGPU_UNIFORM_TOKENS 1
    struct UniformAsk
    {
        std::uint32_t id = 0;
        std::string_view name;
    };
    // OT3-1025: what a DrawInputs implementation remembers about one block's batch between draws
    // (the scene keeps one per block, hands it to every uniformsId of that block and resets it
    // whenever the block's asks change; it never reads it). The bridge: whether the answers left in
    // `out` are still those of the program, and which asks must be asked again anyway (the builtin
    // matrices, the answers that came from no program value).
    struct UniformBatchMemo
    {
        static constexpr std::size_t kVolatile = 16;
        const void* owner = nullptr; // 0: nothing kept
        std::uint64_t applies = 0, epoch = 0;
        std::uint8_t volatileCount = 0; // asks to answer again; > kVolatile: all of them
        std::uint8_t volatileAsks[kVolatile] = {};
        // OT3-1029: with a batch of at most kAsks asks, the program location each answer came from
        // (-1: none) and the owner's count of the applies the WebGPU leaf made when it was answered
        // (the bridge: wg_leaf.hpp LocationGenerations): only the asks whose location it applied
        // since are answered again.
        static constexpr std::size_t kAsks = 64;
        std::uint64_t leafApplies = 0;
        bool located = false; // `location` holds this batch's
        // OT3-1029 (round 9): the clip convention the batch was answered in (the bridge: a remapped
        // projectionMatrix is kept only in the same one).
        std::uint8_t convention = 0;
        std::int16_t location[kAsks] = {};
        // OT3-1029 (round 7): `location` by location (wg_leaf.hpp LocationIndex; `indexed`: it holds),
        // so a refresh visits only the locations applied since, not every ask.
        bool indexed = false;
        std::int16_t indexKey[128] = {};
        std::uint8_t indexAsk[128] = {};
        // OT3-1029 (round 7), read by the scene: true when this call kept the batch, answering again
        // only the `answeredCount` asks in `answered`; every other entry of `out` and `found` is as
        // the previous call of this block left it. false: every ask was answered.
        bool sparse = false;
        std::uint8_t answeredCount = 0;
        std::uint8_t answered[kAsks] = {};
    };
    class DrawInputs
    {
    public:
        virtual ~DrawInputs() = default;
        virtual bool uniform(std::string_view name, UniformValue& out) const = 0;
        // OT3-983: the same ask with the scene's dense id for `name` (wg_perf.hpp NameTable: every
        // reflected uniform and sampler name has one, stable for the run; NameTable::kNone when
        // the caller has none). The scene asks every uniform of every draw this way, so an
        // implementation resolves the name once per id (the bridge: osg's name id, the builtin
        // matrices) instead of per draw. The default goes by name.
        virtual bool uniformId(std::uint32_t id, std::string_view name, UniformValue& out) const
        {
            (void)id;
            return uniform(name, out);
        }
        // OT3-1025: a block's asks in one call (an objects draw made ~37 virtual calls, two blocks):
        // found[i] and out[i] as uniformId(asks[i].id, asks[i].name, out[i]) gives them, in order.
        // `out` and `found` keep their entries between calls (the scene's per-block arrays), and
        // `memo` is this block's (UniformBatchMemo): an implementation may leave an entry as the
        // previous call of this block left it when it knows the answer is the same. The default asks
        // one by one.
        virtual void uniformsId(
            const UniformAsk* asks, std::size_t n, UniformValue* out, bool* found, UniformBatchMemo& memo) const
        {
            (void)memo;
            for (std::size_t i = 0; i < n; ++i)
            {
                out[i] = UniformValue();
                found[i] = uniformId(asks[i].id, asks[i].name, out[i]);
            }
        }
        // OT3-1029 (round 8): the per-draw matrices straight from the draw's state, for a block that
        // holds only them (wgsl-prep SHARED_BLOCKS OmwDrawUniforms): what uniformsId would answer for
        // osg_ModelViewMatrix (16 floats), osg_ModelViewProjectionMatrix (16) and osg_NormalMatrix (9,
        // with its token), without a batch. False: ask them (the default; an implementation with values
        // of its own for them, such as the composite pass's flipped model-view, says false too).
        struct DrawMatrices
        {
            const float* modelView = nullptr;
            const float* modelViewProjection = nullptr;
            const float* normal = nullptr;
            std::uint64_t normalToken = 0;
        };
        virtual bool drawMatrices(DrawMatrices& out) const
        {
            (void)out;
            return false;
        }
        // OT3-1514 (BR1): true when this draw is under exactly the state the previous draw left (the bridge's
        // leaf under the previous leaf's StateGraph, nothing applied, set or bound since: wg_perf.hpp
        // SameStateGate). The scene then binds what the previous full bind of the same program bound and
        // asks only the per-draw matrices (and any block with an answer without a token). False: ask all.
        virtual bool sameStateAsPrevious() const { return false; }
        virtual const TextureSource* texture(std::uint32_t unit) const = 0;
        // OT3-982: what the GL program of this draw says about a name uniform() had no value for
        // (scene_logic GlBinding): unused there, read at its default there, or a real miss.
        virtual GlBinding glBinding(std::string_view name) const
        {
            (void)name;
            return GlBinding::Unknown;
        }
    };

    // OT3-1029 (round 13): the frame uniform block (wgsl-prep.mjs FRAME_BLOCK: group 0, binding 4), or the light
    // list's (SHARED_BLOCKS OmwLightUniforms: binding 3), of every kept draw that reads it from the same
    // uniforms (wg_keep.hpp Shared), once for all of them: its values
    // are handed in once when they move (moved()), not once a draw, and its slice of the frame is found or
    // written once per frame and value change (sliceSerial/sliceGen), then bound by every kept draw sharing
    // it. The bridge makes one from a record's block (Scene::shareKept) and joins a record to one whose
    // members hold the same idents (sameAs).
    constexpr std::uint32_t kFrameBlockGroup = 0;
    constexpr std::uint32_t kFrameBlockBinding = 4;
    constexpr std::uint32_t kLightBlockBinding = 3;
    struct KeptShared
    {
        struct Source
        {
            UniformValue value;
            std::uint32_t member = 0; // the member (index into `idents`; the same in every block of the layout)
            ReflectedUniform uniform; // and how it is packed (copies: no program needs to outlive it)
            omw::wg::uniforms::MemberLayout layout;
            bool unpacked = false;
            // OT3-3491: a value no uniform holds (the remapped projection: no `source`) is kept here. The
            // bridge's buffer is another camera's by the time the block is written, and `value.floats` is not
            // to be read then: floats() (no pointer into this: the struct is copied, rejoinShared).
            bool held = false;
            float own[16] = {};
            const float* floats() const { return held ? own : value.floats; }
        };
        bool valid = false;
        std::uint32_t layoutId = 0, size = 0;
        std::uint64_t identHash = 0;
        std::vector<omw::wg::perf::ValueIdent> idents;
        std::vector<std::uint8_t> bytes; // but for `unpacked` (written when the block is uploaded next)
        std::vector<Source> sources;
        std::vector<std::uint32_t> unpacked;
        std::uint64_t gen = 1; // moves with every moved()
        std::uint64_t sliceSerial = ~0ull, sliceGen = 0; // the frame and gen the slice below holds
        std::uint32_t chunk = 0;
        std::uint64_t offset = 0;

        // Source `i` now holds `v` (the bridge read it from its uniform: source and version set).
        void moved(std::uint32_t i, const UniformValue& v)
        {
            Source& s = sources[i];
            s.value = v;
            s.held = !v.source && v.floats && v.count <= 16;
            if (s.held)
                for (std::size_t f = 0; f < v.count; ++f)
                    s.own[f] = v.floats[f];
            omw::wg::perf::ValueIdent now{ v.source, v.version };
            if (!v.source)
                now = omw::wg::perf::ValueIdent{ nullptr, v.token };
            identHash ^= omw::wg::perf::identShare(s.member, idents[s.member]) ^ omw::wg::perf::identShare(s.member, now);
            idents[s.member] = now;
            if (!s.unpacked)
            {
                s.unpacked = true;
                unpacked.push_back(i);
            }
            ++gen;
        }
    };

    // OT3-1029 (round 11): a draw kept from an earlier frame (wg_keep.hpp). Scene::draw fills it for a draw
    // whose every input can be checked without gathering (DrawSource::record): what its blocks hold and
    // were written from, its bind groups, buffers, pipelines and index lists. The bridge checks the
    // `sources` and `textures` against this frame's state (wg_keep.hpp check) and hands the record to
    // Scene::drawKept with the draw's matrices; a source whose uniform or version moved is handed in
    // `value` with `dirty` set, and the scene writes it into the record's copy of its block. Everything
    // below `textures` is the scene's alone.
    struct KeptDraw
    {
        struct Source
        {
            std::uint32_t id = 0; // the scene's name id (NameTable)
            std::string_view name; // the reflected name (the scene's NameTable keeps it)
            UniformValue value; // as last written (values read from the source only when dirty or unpacked)
            bool dirty = false; // set by the bridge (and listed in dirtyList): `value` holds new values
            bool unpacked = false; // the block's bytes do not hold `value` yet (Block::unpacked lists it)
            bool texture = false; // a texture group's sampler unit ask (a change refuses)
            std::uint32_t block = 0; // index into blocks (a block member)
            std::uint32_t member = 0; // index into the block plan's members
        };
        struct Texture
        {
            std::uint32_t unit = 0;
            const TextureSource* src = nullptr;
            std::uint32_t version = 0, width = 0, height = 0;
        };
        bool valid = false;
        std::uint8_t refused = 0; // OT3-2277: when not: why (wg_perf.hpp Unkept)
        std::vector<Source> sources;
        std::vector<Texture> textures;
        std::vector<std::uint32_t> dirtyList; // the sources the bridge set dirty (drawKept clears them)

        struct Block
        {
            std::uint32_t group = 0, index = 0; // the program's group and block (binding order)
            const void* plan = nullptr; // the program's BlockPlan
            bool matrices = false; // the per-draw matrix block: computed every draw
            std::uint32_t layoutId = 0;
            std::uint64_t identHash = 0;
            std::vector<omw::wg::perf::ValueIdent> idents;
            std::vector<std::uint8_t> bytes; // what the block holds (not for `matrices`), but for `unpacked`
            // Sources whose values `bytes` does not hold yet: a block bound at a slice of the frame that holds
            // them is not rewritten; they are written into `bytes` when it is uploaded next (their values stay
            // readable: the bridge holds their uniforms, and a uniform set since is dirty again).
            std::vector<std::uint32_t> unpacked;
            // OT3-1029 (round 13): the frame or the light-list block (kFrameBlockGroup, kFrameBlockBinding /
            // kLightBlockBinding) with every member answered (no unset name): it may be shared. `shared`: the one
            // it is bound from instead of the fields above (the bridge's, held for as long as the record names it).
            bool shareable = false;
            KeptShared* shared = nullptr;
        };
        struct Group
        {
            bool textures = false; // a texture group (its kept bind group), else blocks only
            const void* bindGroup = nullptr;
            std::vector<std::uint64_t> notes; // a texture group's misses, counted per draw as its memo's
        };
        struct Prim
        {
            bool skip = true;
            const void* pipeline = nullptr;
            const void* indices = nullptr; // the scene's index list (null: a DrawArrays)
            std::uint32_t count = 0, first = 0, instances = 0;
        };
        std::vector<Block> blocks;
        std::vector<Group> groups;
        std::vector<std::pair<std::uint32_t, std::uint8_t>> unset; // unfound, never set: (id, miss kind)
        const void* program = nullptr;
        const void* geometry = nullptr; // the scene's VertexBuf
        std::uint64_t geometryVersion = 0;
        std::uint64_t epoch = 0, bindGroupEpoch = 0, texGen = 0, setGen = 0;
        omw::wg::keep::Names names; // finding 1321: what it names, asked when one of the first three moved
        // the pass it was drawn in (formats and conventions)
        std::array<TexFormat, 4> colors{};
        std::uint8_t colorCount = 0, opaqueAlpha = 0, samples = 1;
        TexFormat depth = TexFormat::Undefined;
        bool reversedZ = false, flipY = false, clip = false;
        float depthNear = 0.f, depthFar = 1.f;
        const void* vbuf = nullptr;
        const void* dbuf = nullptr;
        const void* ibuf = nullptr;
        std::uint64_t voff = 0, doff = 0, ioff = 0;
        std::int32_t baseVertex = 0;
        std::uint32_t reads = 0;
        bool usesConstant = false, usesInstance = false;
        std::uint8_t primCount = 0;
        std::array<Prim, 4> prims;
    };

    // OT3-1029 (round 13): whether `sh` holds what record `k`'s block `bi` holds (the same layout and, member by
    // member, values written from the same sources: the same bytes, as BlockSliceCache relies on).
    inline bool keptSharedSameAs(const KeptShared& sh, const KeptDraw& k, std::uint32_t bi)
    {
        if (!sh.valid || bi >= k.blocks.size())
            return false;
        const KeptDraw::Block& kb = k.blocks[bi];
        return kb.layoutId && sh.layoutId == kb.layoutId && sh.size == kb.bytes.size() && sh.identHash == kb.identHash
            && sh.idents == kb.idents;
    }

    struct DrawSource
    {
        ShaderSource vertex, fragment;
        // The geometry's arrays are interleaved into one buffer cached under this id; `version`
        // changes when any array or the array set changes. `dynamic` streams it through the
        // per-frame ring instead (rewritten most frames: CPU skinning, morphs, particles).
        const void* geometryId = nullptr;
        std::uint64_t geometryVersion = 0;
        bool dynamic = false;
        std::vector<VertexStream> streams;
        std::vector<PrimitiveSource> primitives;
        GlDrawState gl;
        const DrawInputs* inputs = nullptr;
        // OT3-1020: when the bridge began gathering this draw's inputs (emscripten_get_now(); 0: not
        // timed): the perf line's gatherMs is the time from here to Scene::draw. OT3-1023: stamped
        // only when Scene::drawTimedNext() says this draw is timed.
        double gatherStartMs = 0;
        // WG7 (OT3-249): an osg::QueryGeometry (the sun's occlusion queries): each primitive is one
        // cell of the query grid (scene_logic occlusionGrid) and draws inside its own WebGPU
        // occlusion query; the results come back through takeOcclusionResults(). Null otherwise.
        OcclusionKey occlusion;
        // OT3-1029 (round 11): filled (valid) when the draw can be kept for a later frame (KeptDraw).
        KeptDraw* record = nullptr;
        // Finding 827: the interface: never drawn without a piece (PipelineNeed::Now).
        bool gui = false;
    };

    struct PassTarget
    {
        const void* id = nullptr; // the osg::Camera
        bool surface = true; // the canvas; else the attachments below
        std::vector<const TextureSource*> color;
        const TextureSource* depth = nullptr; // a depth texture the scene samples later
        std::uint32_t depthInternalFormat = 0; // a renderbuffer depth: the scene owns it
        std::uint32_t width = 0, height = 0;
        bool clearColor = false, clearDepth = false;
        float clearRGBA[4] = { 0.f, 0.f, 0.f, 1.f };
        float clearDepthValue = 1.f;
        std::int32_t viewport[4] = { 0, 0, 0, 0 }; // 0 size: the whole target
        // The camera publishes a water clip plane (`clipPlane`, water.cpp RTT cameras, WG8):
        // vertex modules get their .clip variant when the adapter has clip-distances.
        bool clipPlane = false;
        // OT3-2084: this camera draws one small program once and is then read back or switched off (the
        // world map overlay): its pipeline is made at once, past the per-frame budget (OT3-1789).
        bool syncPipelines = false;
        // Conventions (wg_conventions.hpp): a canvas pass has native rows, a texture pass has y
        // flipped; both are standard Z (WG9: reversed-Z not adopted, wg_shadows.hpp
        // sceneDepthConvention). The bridge remaps the projection matrices the same way
        // (passConvention()).
    };
    inline PassConvention passConvention(const PassTarget& t)
    {
        PassConvention c;
        c.reversedZ = t.surface && omw::wg::shadows::sceneDepthConvention().reversed;
        c.flipY = !t.surface;
        return c;
    }

    // WG8: one compute dispatch (the ripples simulation). Storage textures are looked up by
    // their reflected unit through `inputs->texture(unit)`, uniforms by name as for draws.
    struct ComputeSource
    {
        ShaderSource shader;
        const DrawInputs* inputs = nullptr;
        std::array<std::uint32_t, 3> invocations{ 1, 1, 1 }; // threads; divided by the workgroup
    };

    // WG10 (OT3-252): the post-processing targets the scene camera renders into when the engine
    // has a PostProcessor (the GL path renders into its FBO_Primary the same way, post on or off).
    struct PostSceneConfig
    {
        std::uint32_t width = 0, height = 0; // PostProcessor::renderWidth/Height (render scale applied)
        std::uint32_t colourInternalFormat = 0; // Tex_Scene's GL internal format (RGBA8, or RGBA16F with HDR)
        int requestedSamples = 0; // [Video] antialiasing; WebGPU uses 1 or 4 (wg_post planMsaa)
        bool normals = false;     // a normals attachment for omw_SamplerNormals (see docs/WEBGPU.md WG10)
        // The engine's depth convention (SceneUtil::AutoDepth::isReversed(); reverse-Z in Chrome):
        // the scene pass keeps it per draw (OT3-922), so the MSAA depth resolve keeps the largest
        // sample under it (wg_post planPostScene).
        bool reversedZ = false;
        bool operator==(const PostSceneConfig& o) const
        {
            return width == o.width && height == o.height && colourInternalFormat == o.colourInternalFormat
                && requestedSamples == o.requestedSamples && normals == o.normals && reversedZ == o.reversedZ;
        }
    };

    struct GenAccess;

    struct FrameStats
    {
        std::uint64_t draws = 0, skipped = 0, passes = 0;
        // OT3-982: missingUniforms/missingTextures count only real misses (GL has a value or nobody
        // could tell); the GL-default and GL-unused ones are counted apart and listed by name.
        std::uint64_t missingModules = 0, missingUniforms = 0, missingTextures = 0;
        std::uint64_t fallbackDraws = 0; // OT3-1801: drawn with the nearest baked key instead of skipped
        std::uint64_t glDefaultUniforms = 0, unusedUniforms = 0, glDefaultTextures = 0, unusedTextures = 0;
    };

    class Scene
    {
    public:
        static Scene& instance();

        // True once the device is running (omw::wg::device()); the bridge records only then.
        bool ready() const;
        // A frame is open between these; begin acquires the surface, end submits.
        bool beginFrame(std::uint64_t frameNumber);
        void endFrame();
        bool inFrame() const;
        // OT3-3339: starts up to `most` of the prepared pipelines outside a frame, before the engine's main(). How many.
        std::size_t prepare(std::size_t most);
        // OT3-2084: draws skipped so far whose pipeline is still compiling and will land (it only grows).
        std::uint64_t waitingDraws() const;
        // Finding 829: the last frame left such a draw out.
        bool pictureWaiting() const;
        // Draws skipped so far for want of a pipeline: those, and the ones whose pipeline failed (OT3-2100).
        std::uint64_t deferredDraws() const;
        // OT3-1653: whether the texture is on the GPU as `src` describes it (its bytes are not needed again).
        bool textureUploaded(const TextureSource& src) const;
        // OT3-2219: the uniforms and samplers the baked module of this GLSL (as WebGL would compile it) reads;
        // false when the bake does not hold it (wg_gllink.hpp Resolver).
        bool bakedNames(const std::string& glsl, std::vector<omw::wg::gllink::Name>& out) const;
        // OT3-2095: TextureSource::sampler of textures already drawn was changed: whatever was bound with the
        // old ones is looked up again.
        void samplersChanged();

        void beginPass(const PassTarget& target);
        void endPass();
        bool draw(const DrawSource& draw);
        // OT3-1029 (round 11): `kept` drawn again with this draw's matrices (`matrices`: drawMatrices).
        // False, with nothing drawn or bound, when the scene's side of it no longer holds (another pass
        // format, a cache dropped, the geometry uploaded again, a texture rebound): the caller then draws
        // in full (and `kept` is no longer valid).
        bool drawKept(KeptDraw& kept, const DrawInputs& matrices);
        // OT3-1029 (round 13): `out` made from record `kept`'s block `block` (shareable, as recorded: no
        // member moved since), its sources in the order of kept.sources. False when that block cannot be shared.
        bool shareKept(const KeptDraw& kept, std::uint32_t block, KeptShared& out) const;
        // OT3-1023: whether the next draw() is one the perf line times (one in
        // perf::DrawTimeSampler::kEvery): the bridge stamps DrawSource::gatherStartMs only then.
        bool drawTimedNext() const;
        // OT3-248: ends the open render pass and rebuilds levels 1..n of a fillsOwnMips render
        // target from its level 0 (a linear 2x2 box per level, as glGenerateMipmap). No-op for a
        // one-level texture.
        void generateMips(const TextureSource* target);
        // ---- WG12 readback points (OT3-254) ----
        // The first MyGUI batch of a frame: if a pre-GUI canvas grab is queued (the save
        // thumbnail's, wg_readback.cpp), ends the open pass, copies the canvas as it is before any
        // GUI, and reopens the same target with load ops. True when it did.
        bool preGuiPoint();
        // A reader waits for `target` (a render texture of the open pass, e.g. the global map's
        // overlay): once that pass is over (the next pass on another target, or the frame's end),
        // the queued reads of it are encoded (readback::requestTexture).
        void readAfterPass(const TextureSource* target);

        // Ends the open render pass (if any), runs the dispatch in a compute pass, and reopens
        // the same target with load ops so the camera's drawing continues where it was.
        bool dispatch(const ComputeSource& compute);
        // OT3-963: a render-to-texture pass inside the open camera pass (MWRender::DistortionCallback's
        // bin into Tex_Distortion): ends the open pass and opens `target`; endInnerPass ends it and
        // reopens the camera's target with load ops (on the post targets when it was the post scene
        // pass; scene_logic planInnerResume). False (nothing changed) outside a frame, while another
        // inner pass is open, or when `target` gives nothing to draw into (the camera's pass is then
        // reopened at once).
        bool beginInnerPass(const PassTarget& target);
        void endInnerPass();
        // OT3-984: GL's opaque depth copy (TransparentDepthBinCallback's blit into Tex_OpaqueDepth,
        // before the transparent bin): ends the open scene pass, writes its depth so far into the
        // opaque-depth texture (wg_post encodeOpaqueDepth: a copy, or the nearest-sample resolve
        // under MSAA) and reopens the scene pass on the post targets with load ops. Returns that
        // texture as a bindable source (depth32float, sampled unfilterable as GL's opaqueDepthTex),
        // or null with nothing changed (scene_logic planOpaqueDepthCopy: no scene pass on the post
        // targets open, an inner pass open) or nothing written.
        const TextureSource* copyOpaqueDepth();

        // ---- WG10 post-processing (OT3-252) ----
        // Opens the scene camera's pass on the post targets (created or resized for `cfg`): the
        // engine's own depth convention per draw (OT3-922; cfg.reversedZ says which), rows in GL
        // order (a texture pass), multisampled when cfg asks, colour resolved at the end of each
        // segment. `camera` gives the clears; Scene::dispatch reopens it with loads.
        void beginPostScenePass(const PassTarget& camera, const PostSceneConfig& cfg);
        // True once the scene camera rendered into the post targets this frame.
        bool postSceneRendered() const;
        // Ends the open pass and resolves the multisampled depth into the sampled one (once a frame).
        void resolvePostDepth();
        // Ends the open pass and copies the scene colour to the canvas (encodeBlit): post off, every
        // technique masked, or an omwfx module missing. False without post targets. OT3-3672: `target` (a wg_post
        // Target) copies a ping-pong target instead, the picture whose edges are smooth already.
        bool presentPostScene(int target = omw::wg::post::Scene);
        // OT3-3672: the post targets have another size than the canvas.
        bool postSceneScaled() const;
        // OT3-3639: makes the ping-pong textures of `mask` (wg_post workMask) that are not there yet, before the chain's passes.
        void ensurePostWork(unsigned mask);
        // A post target (or the neutral 1x1) as a bindable source / colour attachment; null for
        // UnitSource::State and ::White (and Normals when there is no normals target).
        const TextureSource* postTexture(omw::wg::post::UnitSource source);
        // Both modules of a program exist (a miss is logged and recorded as for draws).
        bool modulesAvailable(const ShaderSource& vertex, const ShaderSource& fragment);

        // WG7 (OT3-249): the occlusion results whose readback finished since the last call (per
        // QueryGeometry and camera: cells with a sample passing / cells queried).
        std::vector<OcclusionResult> takeOcclusionResults();

        // OT3-2587: the new path's door (wgpu_scene_gen.hpp); null until somebody made it (?wgen=1 alone does).
        GenAccess* gen(bool make = false);

        // The OSG object at `id` is going away: drop what is cached for it.
        void forgetObject(const void* id);
        // The harness (or an in-world signal) says loading is over: count pipelines from now.
        void markWarm();
        const FrameStats& lastFrameStats() const;
        const PipelineStats& pipelineStats() const;
        // Where the WG5 bake puts modules in the engine's virtual file system.
        void setWgslRoot(std::string root);

        struct Impl;

    private:
        Scene();
        std::unique_ptr<Impl> mImpl;
    };
}
