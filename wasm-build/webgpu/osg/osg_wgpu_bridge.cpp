// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-248 (WG6): the OSG side of the WebGPU scene path. OSG state -> plain structs -> wgpu_scene.
//
// BUILT ONLY WITH OMW_WEBGPU=1, by its own line in link-openmw.sh (it needs the OSG and OpenMW
// headers and C++20, unlike the files one directory up). UNBUILT AND UNRUN when written: its OSG
// use was syntax-checked with the host g++ against deps/wasm64/include; it has never drawn a frame.
//
// How it hooks in, without changing the default engine (nothing under openmw/ calls this):
//   - omw_webgpu_start() calls omw::wg::installSceneBridge() before main() creates the viewer,
//     which makes osgUtil::CullVisitor::prototype() a RecordingCullVisitor. Every SceneView the
//     viewer creates clones it.
//   - Its apply(osg::Drawable&) gives each drawable it culls a RecorderCallback draw callback
//     (wrapping any callback it had). OSG then calls that callback in the draw traversal, in the
//     final sorted bin order, AFTER osg::State has applied the drawable's state to GL: so the
//     state this file reads (State::getLastApplied*, the uniform map) is exactly the state the
//     WebGL2 path would draw with. The GL state calls still happen on the hidden GL canvas; the
//     draw call itself does not (WebGPU replaces it).
//   - The first recorded draw of an OSG frame opens a WebGPU frame; the GraphicsContext's swap
//     (a SwapCallback, chained) closes and submits it. A change of osg::RenderInfo's current
//     camera closes one render pass and opens the next (one pass per camera).
//
// Terrain composite maps (OT3-248): CompositeMapRenderer is drawn through its own
// drawImplementation (the GL renderer's per-frame time budget and queues), whose compile() hands
// each map to Terrain::WebGpu::compileCompositeMap (the OMW_WEBGPU hook in
// components/terrain/compositemaprenderer.cpp): the layer passes are recorded into the map's WebGPU
// texture, and its mip chain is rebuilt once the map is finished (OT3-917's glGenerateMipmap).
//
// Sky and weather (WG7, OT3-249): every osgParticle system (rain, snow, ash, blight, NIF emitters)
// is rebuilt as osgParticle's drawImplementation would (recordParticles); the sun's two
// osg::QueryGeometry draws (skyutil.cpp, the sun flash and glare) become grids of WebGPU occlusion
// queries whose cell counts are written back where OcclusionCallback::getVisibleRatio reads them
// (QueryGeometry::getNumPixels). skyutil.cpp and sky.cpp are untouched.
//
// Not handled yet (each logged once, by class, as "[gpu] not recorded: <class>"): any other
// drawable that overrides drawImplementation with raw GL. Debug::DebugCustomDraw is skipped on
// purpose (see record()). See docs/WEBGPU.md WG6 "remaining".
//
// Post-processing (WG10, OT3-252): when the viewer's camera carries the PostProcessor (its user
// data), its pass renders into the scene's post targets instead of the canvas (as GL renders into
// FBO_Primary), and the PingPongCanvas drawable is recorded by recordPostCanvas: the omwfx passes
// PingPongCanvas::drawImplementation would draw, as scene draws with the WG5-baked modules, into
// the ping-pong / render-target textures and the canvas (wg_post planPingPong), or a plain copy of
// the scene (post off, every technique masked, a module missing).
//
// MyGUI (WG11, OT3-253) is the one openmw/ hook: the engine is compiled with -DOMW_WEBGPU in the
// opt-in bake (configure-openmw.sh), which adds MyGUIPlatform::WebGpu::draw() at the end of
// myguirendermanager.cpp. record() calls it for the GUI drawable instead of its GL draw; it
// applies each batch's OSG state exactly as the GL path does and hands the batch's vertices to
// drawBatch() (below). The default engine has neither.
//
// Readback (WG12, OT3-254): the save thumbnail's reader runs between readback::begin/
// endThumbnailRead so glReadPixels serves it the pre-GUI grab, which Scene::preGuiPoint takes at
// the first MyGUI batch of a frame (recordGuiBatch). The global map's cpuCopy (an osg::Image
// attached to an overlay camera beside its texture, which globalmap.cpp's copyResult copies into the
// saved overlay two update traversals after the camera drew) is filled from a WebGPU readback of
// the overlay texture at the end of the camera's pass (watchCpuCopy); the camera's update callback
// is held until that read lands, and glReadPixels leaves OSG's own FBO read of the image alone.
//
// OpenMW's own `projectionMatrix` uniform (lib/core/vertex.glsl: the clip-space projection of
// every scene shader, the local-map top-down camera, the character preview, sky, precipitation
// occlusion) is remapped per pass like osg_ProjectionMatrix (WG11: the local map RTT).

#include "../wg_api.hpp"
#include "../wg_device.hpp"
#include "../wg_gllink.hpp"
#include "../wg_glquiet.hpp"
#include "../wg_gui.hpp"
#include "../wg_keep.hpp"
#include "../wg_leaf.hpp"
#include "../wg_perf.hpp"
#include "../wg_post.hpp"
#include "../wg_shadows.hpp"
#include "../wgpu_scene.hpp"
#include "gen_bridge.hpp"
#include "../gen/wg_count.hpp"
#include "fast_uniforms.hpp"

#include <osg/AlphaFunc>
#include <osg/BlendEquation>
#include <osg/BlendFunc>
#include <osg/Camera>
#include <osg/ClipControl>
#include <osg/ColorMask>
#include <osg/CullFace>
#include <osg/Depth>
#include <osg/FrontFace>
#include <osg/GLExtensions>
#include <osg/Geometry>
#include <osg/GraphicsContext>
#include <osg/OcclusionQueryNode>
#include <osg/Image>
#include <osg/Observer>
#include <osg/observer_ptr>
#include <osg/PolygonOffset>
#include <osg/Program>
#include <osg/ValueObject>
#include <osg/State>
#include <osg/Texture2D>
#include <osg/Texture2DArray>
#include <osg/VertexAttribDivisor>
#include <osg/TextureCubeMap>
#include <osgParticle/ParticleSystem>
#include <osgUtil/CullVisitor>
#include <osgUtil/RenderBin>
#include <osgUtil/RenderLeaf>
#include <osgUtil/RenderStage>
#include <osgUtil/StateGraph>
#include <osg/View>
#include <OpenThreads/ScopedLock>

#include <emscripten/emscripten.h> // OT3-1020: emscripten_get_now (the perf line's gatherMs)

#include <apps/openmw/mwrender/pingpongcanvas.hpp>
#include <apps/openmw/mwrender/postprocessor.hpp>
#include <apps/openmw/mwrender/ripples.hpp>
#include <apps/openmw/mwrender/vismask.hpp>
#include <components/fx/technique.hpp>
#include <components/resource/imagemanager.hpp>
#include <components/settings/settings.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/myguiplatform/myguiwebgpu.hpp>
#include <components/nifosg/leastsize.hpp>
#include <components/nifosg/particle.hpp>
#include <components/terrain/compositemaprenderer.hpp>
#include <components/terrain/terraindrawable.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <list>
#include <map>
#include <memory>
#include <mutex>
#include <set>
#include <string>
#include <type_traits>
#include <typeinfo>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

#ifndef GL_SAMPLE_ALPHA_TO_COVERAGE
#define GL_SAMPLE_ALPHA_TO_COVERAGE 0x809E
#endif

namespace
{
    using namespace OmwWgpu;

    // ---- private members of OpenMW classes, without editing openmw/ ----------------------------
    // The default engine must stay byte-identical, so no accessor is added to OpenMW headers.
    // An explicit template instantiation may name a private member ([temp.spec.general]/6:
    // access is not checked there), and a friend defined in it hands the pointer out.
    template <typename Tag, typename Tag::type M>
    struct Expose
    {
        friend typename Tag::type get(Tag) { return M; }
    };
    // WG8: RipplesSurface's per-frame state (mState[frame % 2]: paused flag + the stateset with
    // positions/positionCount/offset) and its ping-pong textures. Deduced types, so the private
    // nested State type is never named.
    template <typename Tag, auto M>
    struct ExposeAuto
    {
        friend auto get(Tag) { return M; }
    };
    struct RipplesStateTag
    {
        friend auto get(RipplesStateTag);
    };
    struct RipplesTexturesTag
    {
        friend auto get(RipplesTexturesTag);
    };
    // OT3-248: what the GL program last received per uniform location (fast_uniforms.hpp appliedListOf,
    // defined in fast_uniforms.cpp: UA1 step 2).
    using omw::fastuniforms::appliedListOf;
    // WG7 (OT3-249): NifOsg::ParticleSystem's constant normal (0.3, 0.3, 0.3), which its
    // drawImplementation binds BIND_OVERALL before osgParticle draws: without it the lit particle
    // shaders normalize a zero normal.
    struct NifParticleNormalTag
    {
        friend auto get(NifParticleNormalTag);
    };
    // WG7: where QueryGeometry::getNumPixels reads a camera's last result (protected members).
    struct QueryResultsTag
    {
        friend auto get(QueryResultsTag);
    };
    struct QueryMutexTag
    {
        friend auto get(QueryMutexTag);
    };
    template struct ExposeAuto<NifParticleNormalTag, &NifOsg::ParticleSystem::mNormalArray>;
    template struct ExposeAuto<QueryResultsTag, &osg::QueryGeometry::_results>;
    template struct ExposeAuto<QueryMutexTag, &osg::QueryGeometry::_mapMutex>;
    template struct ExposeAuto<RipplesStateTag, &MWRender::RipplesSurface::mState>;
    template struct ExposeAuto<RipplesTexturesTag, &MWRender::RipplesSurface::mTextures>;
    // WG10: PingPongCanvas's per-frame switches and the render targets PostProcessor marked dirty
    // (drawImplementation, which WebGPU replaces, consumes them on GL).
    struct CanvasPostprocessingTag
    {
        friend auto get(CanvasPostprocessingTag);
    };
    struct CanvasMaskTag
    {
        friend auto get(CanvasMaskTag);
    };
    struct CanvasDirtyAttachmentsTag
    {
        friend auto get(CanvasDirtyAttachmentsTag);
    };
    template struct ExposeAuto<CanvasPostprocessingTag, &MWRender::PingPongCanvas::mPostprocessing>;
    template struct ExposeAuto<CanvasMaskTag, &MWRender::PingPongCanvas::mMask>;
    template struct ExposeAuto<CanvasDirtyAttachmentsTag, &MWRender::PingPongCanvas::mDirtyAttachments>;

    // ---- object lifetime: drop GPU copies when OSG deletes the object ----------------------------
    class ForgetObserver : public osg::Observer
    {
    public:
        void objectDeleted(void* object) override
        {
            Scene::instance().forgetObject(object);
            mWatched.erase(object);
            if (const void*& recent = mRecent[recentSlot(object)]; recent == object)
                recent = nullptr; // OT3-1023: a new object at this address is not watched yet
            onDeleted(object);
        }

        void watch(const osg::Referenced* r)
        {
            // OT3-1023: watch runs per draw for the geometry and each primitive set (and per new
            // texture record): an object found in its recent slot is in mWatched (objectDeleted
            // clears the slot with the entry), so the hash set is searched only on a slot miss.
            const void*& recent = mRecent[recentSlot(r)];
            if (recent == r)
                return;
            if (mWatched.insert(r).second)
                r->addObserver(this);
            recent = r;
        }

        // The bridge's own caches keyed by the same address.
        void (*onDeleted)(void* object) = [](void*) {};

    private:
        // OT3-983: hashed (watch runs per draw for the geometry and each primitive set: a std::set
        // of every watched object was a tree walk of cache misses each time).
        std::unordered_set<const void*> mWatched;
        // OT3-1029: 4096 (1024 missed for ~1/3 of an exterior's geometries and primitive sets, a hash
        // set insert each: osg-bench, 1.7% of the frame). Round 7: 65536 (512 KiB): an exterior's
        // ~3000 geometries and primitive sets direct-mapped into 4096 slots still collided for about a
        // third of them (osg-bench: the hash set insert 1.6% of the frame); at 65536 a few percent.
        static constexpr std::size_t kRecent = 65536;
        static std::size_t recentSlot(const void* p) { return (reinterpret_cast<std::uintptr_t>(p) >> 4) & (kRecent - 1); }
        std::array<const void*, kRecent> mRecent{}; // OT3-1023: objects known to be in mWatched
    };

    ForgetObserver& observer()
    {
        static ForgetObserver* o = new ForgetObserver; // never destroyed: observers outlive the scene
        return *o;
    }

    void logOnce(const std::string& key, const std::string& line)
    {
        static std::set<std::string> seen;
        if (seen.insert(key).second)
            std::printf("%s\n", line.c_str());
    }

    // ---- the draw's leaf StateSet (OT3-248) ------------------------------------------------------
    // osgUtil::RenderLeaf::render moves osg::State to the leaf's PARENT StateGraph (pushed: its
    // uniforms and defines are in State::getUniformMap() and the define map) and then applies the
    // leaf StateSet with State::apply(const StateSet*), which uploads its uniforms and defines to
    // GL WITHOUT keeping them (deps/src/osg State.cpp: applyUniformList on a temporary merge,
    // popDefineList at the end). Read after that, the uniform map lacks exactly the uniforms
    // ShaderVisitor puts on the drawable's own StateSet (osg_FrontMaterial_*, colorMode, the
    // sampler units diffuseMap/normalMap/...): the first world capture drew every object black
    // with diffuseMap read at its declaration index. RecordingCullVisitor stores each drawable's
    // leaf StateSet on its RecorderCallback; record() publishes it here for the draw.
    const osg::StateSet* gLeaf = nullptr;

    // osg::State::applyUniformList's choice for one name: the leaf's uniform unless the stacked
    // one is OVERRIDE and the leaf's is not PROTECTED.
    const osg::Uniform* leafUniform(const osg::State& state, const std::string& name, bool& fromLeaf)
    {
        fromLeaf = false;
        const auto& map = state.getUniformMap();
        const auto it = map.find(name);
        const bool stacked = it != map.end() && !it->second.uniformVec.empty();
        if (gLeaf)
        {
            const auto& list = gLeaf->getUniformList();
            const auto l = list.find(name);
            if (l != list.end() && l->second.first.valid())
            {
                const bool overridden = stacked && (it->second.uniformVec.back().second & osg::StateAttribute::OVERRIDE)
                    && !(l->second.second & osg::StateAttribute::PROTECTED);
                if (!overridden)
                {
                    fromLeaf = true;
                    return l->second.first.get();
                }
            }
        }
        return stacked ? it->second.uniformVec.back().first : nullptr;
    }

    // OT3-983: what the bridge needs to know about a uniform name, resolved once per name (per
    // scene name id, DrawInputs::uniformId) instead of once per draw: the name itself (for the
    // string-keyed state maps, without building a std::string), OSG's name id (the program's
    // location map is keyed by it; osg::Uniform::getNameID takes a global mutex and searches a
    // std::map<std::string> of every uniform name), and whether it is a builtin the bridge feeds.
    enum class BuiltinUniform : std::uint8_t
    {
        None,
        ModelView,
        Projection,
        ModelViewProjection,
        Normal,
    };
    struct UniformName
    {
        std::string name;
        unsigned osgId = 0;
        BuiltinUniform builtin = BuiltinUniform::None;
        bool projectionUniform = false; // OpenMW's own "projectionMatrix" (remapped per pass)
        // OT3-983 (5e0d6f72 follow-up): the scene's name id (NameTable::kNone when asked by name):
        // the key of the per-program slots (gPcpUniforms) that replace the two std::map searches.
        std::uint32_t sceneId = omw::wg::perf::NameTable::kNone;
    };
    UniformName makeUniformName(std::string_view name)
    {
        UniformName n;
        n.name = std::string(name);
        n.osgId = osg::Uniform::getNameID(n.name);
        n.builtin = name == "osg_ModelViewMatrix" ? BuiltinUniform::ModelView
            : name == "osg_ProjectionMatrix"      ? BuiltinUniform::Projection
            : name == "osg_ModelViewProjectionMatrix" ? BuiltinUniform::ModelViewProjection
            : name == "osg_NormalMatrix"          ? BuiltinUniform::Normal
                                                  : BuiltinUniform::None;
        n.projectionUniform = name == "projectionMatrix";
        return n;
    }
    // By the scene's name id; the ids are dense and stable for the run (wg_perf.hpp NameTable).
    omw::wg::perf::IdSlots<UniformName> gUniformNames;

    // ---- OT3-983 (5e0d6f72 follow-up): a uniform ask without OSG's two std::map searches --------
    // Every ask of a draw (~36 at an exterior after skipUniformAsk) searched the program's location
    // map (PerContextProgram::getUniformLocation: std::map<nameID>) and then its last-applied list
    // (std::map<location>): ~70 tree walks a draw. Per (PerContextProgram, scene name id) the
    // location is now found once and the last-applied entry's node kept (wg_perf.hpp OwnerSlots,
    // FindMemo: the list only grows between links), both started over whenever any program links
    // (the epoch: wg_glquiet.hpp LinkCounter on the context's GLExtensions, installed at the first
    // recorded frame; the GL path's resetAppliedUniforms moves it too, RecorderCallback). Until the
    // counter is installed, and for an ask by name, the searches run as before.
    using omw::fastuniforms::AppliedUniformList;
    struct PcpUniform
    {
        GLint location = -1;
        omw::wg::perf::FindMemo<AppliedUniformList> applied;
        // OT3-1025: the value token of the uniform last found here (wg_perf.hpp SourceToken: a new
        // one when the osg::Uniform or its modified count differs; the uniform is held, so a new one
        // can never come back at a remembered address).
        omw::wg::perf::SourceToken<osg::ref_ptr<const osg::Uniform>> token;
    };
    omw::wg::perf::OwnerSlots<PcpUniform> gPcpUniforms;
    omw::wg::glquiet::LinkCounter<osg::GLExtensions> gLinkCounter;
    // OT3-1029: per program, which locations the WebGPU leaf applied (WgRenderLeaf, wg_leaf.hpp
    // LocationGenerations), and the share of gUniformApplies it made: what moved the counter beyond
    // it came from elsewhere (OSG's own State::apply), and then a block keeps nothing.
    omw::wg::leaf::PerOwner<omw::wg::leaf::LocationGenerations> gLocationGens;
    std::uint64_t gLeafUniformApplies = 0;

    // OT3-1025: a draw's asks share one program: its slots are found once for all of them
    // (uniformsId), not per ask. `slots` is null when the asks go by name (no counter installed).
    struct ProgramAsks
    {
        const osg::Program::PerContextProgram* pcp = nullptr;
        omw::wg::perf::OwnerSlots<PcpUniform>::Owner* slots = nullptr;
    };
    ProgramAsks programAsks(const osg::State& state)
    {
        ProgramAsks a;
        a.pcp = state.getLastAppliedProgramObject();
        if (a.pcp && gLinkCounter.installed())
            a.slots = gPcpUniforms.of(a.pcp, gLinkCounter.links());
        return a;
    }

    // The slot path of programUniform: the uniform OSG last applied at the name's location in the
    // program of `a`, and (OT3-1025) its value token in `token`.
    const osg::Uniform* slotUniform(const ProgramAsks& a, const UniformName& name, std::uint64_t& token, int* location = nullptr)
    {
        bool fresh = false;
        PcpUniform& slot = gPcpUniforms.in(a.slots, name.sceneId, fresh);
        if (fresh)
        {
            slot.location = a.pcp->getUniformLocation(name.osgId);
            ++omw::wg::perf::gOsgFinds;
        }
        if (slot.location < 0)
            return nullptr;
        const auto* entry
            = slot.applied.find(appliedListOf(a.pcp), static_cast<unsigned int>(slot.location));
        const osg::Uniform* u = entry ? entry->first.get() : nullptr;
        if (location && u)
            *location = slot.location; // OT3-1029: where the answer came from
        // The uniform's own modified count, not the entry's: the values read below are its current
        // ones, as before.
        token = u ? slot.token.of(u, u->getModifiedCount()) : 0;
        return u;
    }

    // The value the current GL program holds for `name`: the osg::Uniform OSG last applied to
    // that program's location (from this draw's leaf StateSet, a parent, or an earlier draw: GL
    // keeps uniform values per program). Null when the program has no such active uniform or never
    // received one.
    const osg::Uniform* programUniform(const osg::State& state, const UniformName& name)
    {
        const osg::Program::PerContextProgram* pcp = state.getLastAppliedProgramObject();
        if (!pcp)
            return nullptr;
        if (name.sceneId != omw::wg::perf::NameTable::kNone && gLinkCounter.installed())
        {
            std::uint64_t token = 0;
            return slotUniform(ProgramAsks{ pcp, gPcpUniforms.of(pcp, gLinkCounter.links()) }, name, token);
        }
        const GLint location = pcp->getUniformLocation(name.osgId);
        if (location < 0)
            return nullptr;
        const auto& applied = appliedListOf(pcp);
        const auto it = applied.find(static_cast<unsigned int>(location));
        return it != applied.end() ? it->second.first.get() : nullptr;
    }

    // State's define list push/pop are protected; the define string the GL compile used includes
    // the leaf's defines (State::apply pushes them around the program apply).
    struct DefineAccess : osg::State
    {
        static std::string defineString(osg::State& s, const osg::ShaderDefines& defines)
        {
            DefineAccess& a = static_cast<DefineAccess&>(s);
            if (!gLeaf || gLeaf->getDefineList().empty())
                return s.getDefineString(defines);
            a.pushDefineList(a._defineMap, gLeaf->getDefineList());
            std::string out = s.getDefineString(defines);
            a.popDefineList(a._defineMap, gLeaf->getDefineList());
            return out;
        }
    };

    // ---- shaders ---------------------------------------------------------------------------------
    struct ShaderInfo
    {
        std::string templateName;
        std::string hash16;
        std::string key; // OT3-1801: ShaderManager's permutation key (user value "omwKey"), empty for others
        std::string source; // as WebGL compiles it (for the miss record)
        const void* id = nullptr; // the module cache key: the osg::Shader, or this entry for a define variant
        std::string stage; // from the shader type: omwfx passes are named "main", no extension
    };
    // Per osg::Shader, one entry per StateSet define string it was drawn with ("" for none; OSG
    // compiles one PerContextShader per define string, Shader.cpp getPCS).
    std::unordered_map<const osg::Shader*, std::map<std::string, ShaderInfo>> gShaders;

    // The key wgsl-bake.mjs uses is the sha256 of the source the browser's shaderSource() saw:
    // osg::Shader's source after OSG's own builtin conversion (gl_Vertex -> osg_Vertex, ...),
    // then, for a shader that imports StateSet defines (#pragma import_defines: objects.frag's
    // FORCE_OPAQUE in the character preview, DISTORTION in the distortion bin), OSG's define
    // insertion with the define string of the current state (withShaderDefines, OT3-248).
    // Verified against a ?shaderlog=1 capture (2026-11-24): every recorded hash equals the
    // sha256 of a captured source.
    // `state`: the one the scene is drawn with (its aliasing rewrites the source).
    const ShaderInfo& shaderInfoFor(const osg::Shader* sh, const osg::State& state, const std::string& defineStr)
    {
        auto& variants = gShaders[sh];
        auto it = variants.find(defineStr);
        if (it != variants.end())
            return it->second;
        ShaderInfo& info = variants[defineStr];
        info.templateName = templateNameFromShaderName(sh->getName());
        info.stage = sh->getType() == osg::Shader::VERTEX ? "vert"
            : sh->getType() == osg::Shader::FRAGMENT     ? "frag"
            : sh->getType() == osg::Shader::COMPUTE      ? "comp"
                                                         : "";
        info.source = sh->getShaderSource();
        // As OSG compiles it (deps/src/osg Shader.cpp compileShader): the conversion runs on EVERY
        // stage, its stage/aliasing check is commented out there. wgsl-bake hashes that string
        // (tools/shader_expand.cpp applies it to every stage too).
        state.convertVertexShaderSourceToOsgBuiltIns(info.source);
        info.source = withShaderDefines(std::move(info.source), defineStr);
        if (!info.source.empty())
            info.hash16 = sha256Hex(info.source).substr(0, 16);
        // A StateSet define variant (FORCE_OPAQUE, DISTORTION) has a key of its own: the permutation's, then
        // "|#FORCE_OPAQUE=1" (finding 1354; permutations.mjs keyIndex writes the same).
        sh->getUserValue("omwKey", info.key);
        if (!info.key.empty())
            info.key += variantKey(defineStr);
        // std::map nodes do not move, so a variant's address is a stable cache key; forgotten in
        // installSceneBridge's onDeleted with the shader.
        info.id = defineStr.empty() ? static_cast<const void*>(sh) : static_cast<const void*>(&info);
        observer().watch(sh);
        return info;
    }

    const ShaderInfo& shaderInfo(const osg::Shader* sh, const osg::State& state)
    {
        return shaderInfoFor(sh, state,
            sh->getShaderDefines().empty()
                ? std::string()
                : DefineAccess::defineString(const_cast<osg::State&>(state), sh->getShaderDefines()));
    }

    ShaderSource shaderSource(const ShaderInfo& info, const osg::Shader*)
    {
        ShaderSource s;
        s.templateName = info.templateName;
        s.hash16 = info.hash16;
        s.key = info.key;
        s.glsl = &info.source;
        s.id = info.id;
        s.stage = info.stage;
        return s;
    }

    // ---- textures --------------------------------------------------------------------------------
    struct TextureEntry
    {
        TextureSource src;
        std::uint64_t stamp = ~0ull;
        // OT3-1653: the image this texture has uploaded (counted in gImageUploads), and the file decoded
        // again for it when its image had been freed before it was first drawn (held until uploaded).
        const osg::Image* image = nullptr;
        osg::ref_ptr<const osg::Image> reloaded;
    };
    std::unordered_map<const osg::Texture*, TextureEntry> gTextures;
    // OT3-248: the textures of the terrain composite maps compileCompositeMap has seen. A
    // composite map is an imageless render target that also needs its mip chain (fillsOwnMips).
    // OT3-983: hashed (textureSource asks for every texture of every draw; a std::set was a tree walk).
    std::unordered_set<const osg::Texture*> gCompositeTextures;
    // OT3-1023: textureSource's memo of gTextures / gCompositeTextures (see there).
    struct TextureMemo
    {
        const osg::Texture* tex = nullptr;
        TextureEntry* entry = nullptr;
        bool composite = false;
        std::uint64_t gen = 0;
    };
    std::array<TextureMemo, 256> gTextureMemo;
    std::uint64_t gTextureMemoGen = 1;

    // OT3-1653 (?wgunref=1): the CPU copy of a file texture is freed once every texture showing the image
    // has uploaded it (components/resource/imagerelease.hpp has the rule).
    bool unrefOn()
    {
        static const bool on = std::getenv("OPENMW_WG_UNREF") != nullptr;
        return on;
    }
    struct PendingRelease
    {
        unsigned tries = 0;
        std::uint64_t next = 0; // the look it is asked again at
    };
    std::unordered_map<const osg::Texture*, PendingRelease> gPendingReleases;
    std::unordered_map<const osg::Image*, int> gImageUploads; // live textures that have uploaded it
    struct UnrefStats
    {
        unsigned images = 0, reloads = 0;
        double bytes = 0.0;
    } gUnrefStats;

    void forgetUpload(TextureEntry& e)
    {
        if (!e.image)
            return;
        if (const auto it = gImageUploads.find(e.image); it != gImageUploads.end() && --it->second <= 0)
            gImageUploads.erase(it);
        e.image = nullptr;
    }

    // Every 30th frame, after its submit: each new file texture until its bytes are freed or cannot be.
    // One still held by somebody else is asked again after 1, 2, 4 ... 64 looks.
    void releaseUploadedTextures()
    {
        static std::uint64_t frames = 0, look = 0;
        if (!unrefOn() || ++frames % 30 != 0)
            return;
        ++look;
        const auto& release = Resource::uploadedImageHooks().mRelease;
        bool changed = false;
        for (auto it = gPendingReleases.begin(); it != gPendingReleases.end();)
        {
            PendingRelease& p = it->second;
            const auto found = gTextures.find(it->first);
            if (!release || found == gTextures.end() || it->first->getNumImages() != 1 || !it->first->getImage(0))
            {
                it = gPendingReleases.erase(it);
                continue;
            }
            TextureEntry& e = found->second;
            if (p.next > look || !Scene::instance().textureUploaded(e.src))
            {
                ++it;
                continue;
            }
            osg::Image* const image = const_cast<osg::Image*>(it->first->getImage(0));
            if (e.image != image)
            {
                forgetUpload(e);
                e.image = image;
                ++gImageUploads[image];
            }
            const double bytes = image->data() ? double(image->getTotalSizeInBytesIncludingMipmaps()) : 0.0;
            const Resource::ImageRelease result = release(*image, gImageUploads[image]);
            if (result == Resource::ImageRelease::Later)
            {
                p.next = look + (std::uint64_t(1) << std::min(p.tries++, 6u));
                ++it;
                continue;
            }
            if (!image->data())
            {
                e.src.layers.clear(); // they pointed into the bytes
                e.reloaded = nullptr;
            }
            if (result == Resource::ImageRelease::Released)
            {
                ++gUnrefStats.images;
                gUnrefStats.bytes += bytes;
                changed = true;
            }
            it = gPendingReleases.erase(it);
        }
        if (changed)
            EM_ASM({ globalThis.__omwUnref = ({ images: $0, mb: $1, reloads: $2 }); }, gUnrefStats.images,
                gUnrefStats.bytes / 1048576.0, gUnrefStats.reloads);
    }

    void fillLayer(const osg::Image* img, TextureLayerData& layer)
    {
        layer.levels.clear();
        if (!img || !img->data())
            return;
        const unsigned levels = std::max(1u, img->getNumMipmapLevels());
        const std::size_t total = img->getTotalSizeInBytesIncludingMipmaps();
        for (unsigned l = 0; l < levels; ++l)
        {
            const std::size_t off = l == 0 ? 0 : img->getMipmapOffset(l);
            const std::size_t end = l + 1 < levels ? img->getMipmapOffset(l + 1) : total;
            if (end <= off)
                break;
            layer.levels.push_back({ img->data() + off, end - off });
        }
    }

    SamplerDesc samplerOf(const osg::Texture& t)
    {
        return samplerFor(t.getFilter(osg::Texture::MIN_FILTER), t.getFilter(osg::Texture::MAG_FILTER),
            t.getWrap(osg::Texture::WRAP_S), t.getWrap(osg::Texture::WRAP_T), t.getWrap(osg::Texture::WRAP_R),
            t.getMaxAnisotropy());
    }

    const TextureSource* textureSource(const osg::Texture* tex)
    {
        if (!tex)
            return nullptr;
        // The stamp changes when an image is replaced or modified, or the size changes.
        std::uint64_t stamp = static_cast<std::uint64_t>(tex->getTextureWidth()) * 31 + tex->getTextureHeight();
        for (unsigned i = 0; i < tex->getNumImages(); ++i)
            if (const osg::Image* img = tex->getImage(i))
                stamp = stamp * 1000003ull + reinterpret_cast<std::uintptr_t>(img) + img->getModifiedCount();
        // A composite map sampled by a chunk before its first compile gets its mip chain once
        // compiled: the new stamp (version) makes the scene recreate it with the chain.
        // OT3-1023: the record and the composite flag of a texture asked again (each sampled unit of
        // each draw: two hash searches before) from a direct-mapped memo; any erase from gTextures and
        // any change of gCompositeTextures moves gTextureMemoGen, which empties it.
        TextureMemo& memo = gTextureMemo[(reinterpret_cast<std::uintptr_t>(tex) >> 4) & (gTextureMemo.size() - 1)];
        if (memo.tex != tex || memo.gen != gTextureMemoGen)
        {
            memo.tex = tex;
            memo.gen = gTextureMemoGen;
            memo.composite = gCompositeTextures.count(tex) != 0;
            memo.entry = &gTextures[tex]; // unordered_map nodes do not move
        }
        const bool composite = memo.composite;
        if (composite)
            stamp ^= 0x9e3779b97f4a7c15ull;
        TextureEntry& e = *memo.entry;
        if (e.stamp == stamp)
            return &e.src;
        e.stamp = stamp;
        // OT3-1653: the bytes were freed after this texture's upload, and only its size or a count moved:
        // the GPU has it, there is nothing to read again.
        if (e.image && tex->getNumImages() == 1 && tex->getImage(0) == e.image && !e.image->data())
            return &e.src;
        forgetUpload(e);
        e.reloaded = nullptr;
        TextureSource& s = e.src;
        s = TextureSource();
        s.id = tex;
        s.version = static_cast<std::uint32_t>(stamp ^ (stamp >> 32));
        s.sampler = samplerOf(*tex);
        s.wantsMips = s.sampler.mipmapped;
        s.fillsOwnMips = composite;
        // WG9: shadow cascades (and the fake/fallback shadow maps) say so here; the scene stores
        // cascades as layers of one depth array and binds by planShadowBinding (wg_shadows.hpp).
        if (tex->getShadowComparison())
            s.shadowCompare = static_cast<std::uint32_t>(tex->getShadowCompareFunc());
        observer().watch(tex);

        const osg::Image* first = tex->getNumImages() ? tex->getImage(0) : nullptr;
        s.name = !tex->getName().empty() ? tex->getName() : first ? first->getFileName() : std::string();
        if (s.name.empty())
            s.name = tex->className();
        if (dynamic_cast<const osg::TextureCubeMap*>(tex))
        {
            s.dim = TextureDim::Cube;
            s.depthOrLayers = 6;
        }
        else if (const auto* arr = dynamic_cast<const osg::Texture2DArray*>(tex))
        {
            s.dim = TextureDim::D2Array;
            s.depthOrLayers = std::max(1, arr->getTextureDepth());
        }
        else if (!dynamic_cast<const osg::Texture2D*>(tex))
        {
            logOnce(std::string("tex:") + tex->className(), std::string("[gpu] texture class not recorded: ") + tex->className());
            return nullptr;
        }

        if (!first && tex->getUnRefImageDataAfterApply())
        {
            // OT3-248: not a render target. OSG dropped the image when it uploaded it to the
            // (hidden) GL context, before this draw recorded it, so no bytes are left to upload;
            // it was read as an RTT with the image's format (MyGUI fonts: GL_LUMINANCE_ALPHA,
            // "[gpu] render target format 0x190a unsupported", missingTextures 1 per frame with
            // text on screen). The OMW_WEBGPU engine keeps the images it can (myguitexture.cpp,
            // savegamedialog.cpp); anything else lands here and is counted as missing.
            logOnce(std::string("unref:") + tex->getName(),
                "[gpu] texture image released after its GL upload (unRefImageDataAfterApply): '" + tex->getName() + "' "
                    + std::to_string(tex->getTextureWidth()) + "x" + std::to_string(tex->getTextureHeight()));
            return nullptr;
        }
        if (unrefOn() && s.dim == TextureDim::D2 && tex->getNumImages() == 1 && first)
        {
            // OT3-1653: a texture made from an image that was freed after another texture's upload (a
            // copied osg::Texture2D). Not a render target: the file is decoded again.
            if (!first->data() && !first->getFileName().empty() && Resource::uploadedImageHooks().mReload)
            {
                e.reloaded = Resource::uploadedImageHooks().mReload(*first);
                if (e.reloaded.valid() && e.reloaded->data())
                {
                    ++gUnrefStats.reloads;
                    logOnce("unrefreload:" + first->getFileName(), "[gpu] unref: decoded again " + first->getFileName());
                    first = e.reloaded.get();
                }
            }
            if (first->data())
                gPendingReleases[tex] = PendingRelease();
        }
        if (!first || !first->data())
        {
            // An RTT target (water, shadow, local map, ripples), allocated by size and format.
            s.renderTarget = true;
            s.internalFormat = tex->getInternalFormat();
            s.width = static_cast<std::uint32_t>(tex->getTextureWidth());
            s.height = static_cast<std::uint32_t>(tex->getTextureHeight());
            return s.width && s.height ? &s : nullptr;
        }
        s.width = static_cast<std::uint32_t>(first->s());
        s.height = static_cast<std::uint32_t>(first->t());
        // OT3-959: a texture's own setInternalFormat (USE_USER_DEFINED_FORMAT) is what GL
        // allocates, over the image's (loadingscreen.cpp / savegamedialog.cpp: GL_RGB over RGBA
        // screenshot bytes, sampled with alpha 1).
        s.internalFormat = uploadInternalFormat(static_cast<std::uint32_t>(first->getInternalTextureFormat()),
            static_cast<std::uint32_t>(tex->getInternalFormat()),
            tex->getInternalFormatMode() == osg::Texture::USE_USER_DEFINED_FORMAT);
        s.pixelFormat = first->getPixelFormat();
        s.dataType = first->getDataType();
        const unsigned layers = s.dim == TextureDim::D2 ? 1u : s.depthOrLayers;
        s.layers.resize(layers);
        for (unsigned l = 0; l < layers; ++l)
            fillLayer(l == 0 ? first : l < tex->getNumImages() ? tex->getImage(l) : nullptr, s.layers[l]);
        return &s;
    }

    // ---- render targets --------------------------------------------------------------------------
    struct TargetEntry
    {
        std::vector<const TextureSource*> color;
        const TextureSource* depth = nullptr;
    };

    // OT3-982: the clear values of a camera as GL clears its stage. A nested camera takes the
    // clear colour/mask of the stage it was culled in when its CullSettings inheritance mask still
    // holds CLEAR_COLOR/CLEAR_MASK (CullVisitor::apply(osg::Camera&); setClearColor/setClearMask
    // drop the bit). That stage is the camera below it on RenderInfo's camera stack (a pre-render
    // stage is drawn by its parent stage, after the parent pushed its camera). The sky RTT and the
    // water RTTs never set a colour: the old read of the camera's own (0,0,0,1) cleared them black
    // where GL clears them to the scene camera's fog colour (scene_logic resolveStageClear).
    // OT3-982 (2): the clear OSG's CullVisitor gave the stage each render-to-texture camera was
    // culled in (CullVisitor::apply(osg::Camera&)'s previous_stage, already resolved by OSG), taken
    // by RecordingCullVisitor at that point. The camera stack cannot say it for a top-level
    // pre-render stage (scene_logic clearAtCull). Refreshed every cull, dropped with the camera.
    std::unordered_map<const osg::Camera*, StageClear> gCulledInClear;

    StageClear stageClearOf(osg::Camera* cam, const osg::RenderInfo* info)
    {
        auto setting = [](const osg::Camera* c) {
            CameraClearSetting s;
            const unsigned inherit = c->getInheritanceMask();
            s.inheritColor = (inherit & osg::CullSettings::CLEAR_COLOR) != 0;
            s.inheritMask = (inherit & osg::CullSettings::CLEAR_MASK) != 0;
            const osg::Vec4& v = c->getClearColor();
            s.rgba[0] = v.r();
            s.rgba[1] = v.g();
            s.rgba[2] = v.b();
            s.rgba[3] = v.a();
            s.mask = static_cast<std::uint32_t>(c->getClearMask());
            return s;
        };
        if (cam)
            if (const auto it = gCulledInClear.find(cam); it != gCulledInClear.end())
                return clearAtCull(setting(cam), it->second);
        std::vector<CameraClearSetting> stack;
        if (info)
        {
            const auto& cams = const_cast<osg::RenderInfo*>(info)->getCameraStack();
            // Up to (and including) `cam`'s own entry: its stage's parents are below it.
            std::size_t top = cams.size();
            while (top > 0 && cams[top - 1] != cam)
                --top;
            for (std::size_t i = 0; i < top; ++i)
                if (cams[i])
                    stack.push_back(setting(cams[i]));
        }
        if (stack.empty())
            stack.push_back(setting(cam));
        return resolveStageClear(stack);
    }

    PassTarget targetFor(osg::Camera* cam, osg::State& state, const osg::RenderInfo* info = nullptr)
    {
        PassTarget t;
        t.id = cam;
        if (cam)
        {
            const StageClear clear = stageClearOf(cam, info);
            const GLbitfield mask = clear.mask;
            t.clearColor = (mask & GL_COLOR_BUFFER_BIT) != 0;
            t.clearDepth = (mask & GL_DEPTH_BUFFER_BIT) != 0;
            for (int i = 0; i < 4; ++i)
                t.clearRGBA[i] = clear.rgba[i];
            t.clearDepthValue = static_cast<float>(cam->getClearDepth());
            // water.cpp publishes the GLES clip plane as a camera uniform (WG8).
            t.clipPlane = cam->getStateSet() && cam->getStateSet()->getUniform("clipPlane");
            // OT3-2084: globalmap.cpp draws an overlay camera once (and reads it back for the save).
            t.syncPipelines = cam->getName() == "GlobalMap";
            // OT3-3074: a viewport in the camera's state set is what GL draws with. The inventory's figure
            // sets its size there and not on the camera (characterpreview.cpp setViewport), so it was drawn
            // over the whole texture and the window showed an empty corner of it.
            const osg::StateSet* const set = cam->getStateSet();
            const osg::StateAttribute* const own = set ? set->getAttribute(osg::StateAttribute::VIEWPORT) : nullptr;
            if (const osg::Viewport* vp = own ? static_cast<const osg::Viewport*>(own) : cam->getViewport())
            {
                t.viewport[0] = static_cast<std::int32_t>(vp->x());
                t.viewport[1] = static_cast<std::int32_t>(vp->y());
                t.viewport[2] = static_cast<std::int32_t>(vp->width());
                t.viewport[3] = static_cast<std::int32_t>(vp->height());
            }
        }
        // A camera with FBO attachments renders into textures; any other (the view's own camera,
        // including the post-processing one, whose FBO is applied by a draw callback with an
        // empty attachment map) renders to the canvas.
        if (!cam || cam->getRenderTargetImplementation() != osg::Camera::FRAME_BUFFER_OBJECT
            || cam->getBufferAttachmentMap().empty())
            return t;
        t.surface = false;
        for (const auto& [buffer, att] : cam->getBufferAttachmentMap())
        {
            const bool isDepth = buffer == osg::Camera::DEPTH_BUFFER || buffer == osg::Camera::PACKED_DEPTH_STENCIL_BUFFER;
            const bool isColor = buffer == osg::Camera::COLOR_BUFFER
                || (buffer >= osg::Camera::COLOR_BUFFER0 && buffer <= osg::Camera::COLOR_BUFFER15);
            if (att._texture.valid())
            {
                const TextureSource* src = textureSource(att._texture.get());
                if (!src)
                    continue;
                if (isDepth)
                    t.depth = src;
                else if (isColor)
                    t.color.push_back(src);
            }
            else if (isDepth)
                t.depthInternalFormat = att._internalFormat ? att._internalFormat : GL_DEPTH_COMPONENT24;
        }
        if (const osg::Viewport* vp = cam->getViewport())
        {
            t.width = static_cast<std::uint32_t>(vp->width());
            t.height = static_cast<std::uint32_t>(vp->height());
        }
        (void)state;
        return t;
    }

    // ---- OT3-984: the opaque depth a draw binds --------------------------------------------------
    // The Tex_OpaqueDepth (osg texture) the scene depth was copied for this frame (Recorder::
    // copyOpaqueDepth), and the WebGPU texture holding it: a draw that binds that osg texture binds
    // the copy instead (scene_logic opaqueDepthFor). Reset at every scene frame start.
    struct OpaqueDepthRedirect
    {
        InnerTargetMark mark;
        const TextureSource* written = nullptr;
    };
    OpaqueDepthRedirect gOpaqueDepth;

    // ---- OT3-983 (b7c67860 follow-up): the per-draw casts of the state's attributes --------------
    // glStateOf, the clip control, each texture unit and the attribute divisor cast what osg::State
    // last applied on every draw (nine dynamic_casts for glStateOf alone, through osg::Object's
    // virtual base). The result only depends on the object's dynamic type (wg_perf.hpp
    // TypeCastCache): one real cast per type, then a typeid read.
    struct AttributeCasts
    {
        template <class To, class From = osg::StateAttribute, std::size_t N = 4>
        using Cache = omw::wg::perf::TypeCastCache<To, From, N>;
        Cache<osg::ClipControl> clipControl;
        Cache<osg::Texture, osg::StateAttribute, 8> texture;
        Cache<osg::BlendFunc> blendFunc;
        Cache<osg::BlendEquation> blendEquation;
        Cache<osg::Depth> depth;
        Cache<SceneUtil::AutoDepth, osg::Depth> autoDepth;
        Cache<osg::CullFace> cullFace;
        Cache<osg::FrontFace> frontFace;
        Cache<osg::ColorMask> colorMask;
        Cache<osg::PolygonOffset> polygonOffset;
        Cache<osg::VertexAttribDivisor> divisor;
    };
    AttributeCasts gCasts;

    // ---- OT3-983 (5e0d6f72 follow-up): osg::State's stacks without a std::map find per read -------
    // glStateOf read 8 attributes and 5 modes, StateInputs the clip control and each sampler's unit,
    // attribDivisor each generic array's divisor: each an out-of-line State call and a std::map find
    // (State::getLastAppliedAttribute/Mode/TextureAttribute), ~20 a draw. State's maps only grow
    // while OSG draws (applyMode/applyAttribute insert with operator[]; State::releaseGLObjects, at
    // the context's release, is what clears them), so each read keeps the stack node it found
    // (wg_perf.hpp FindMemo: a node while the map has not shrunk, a miss until it has grown). Every
    // memo starts over at each frame's start and for another State. Same answers as the State calls:
    // the stack's last applied value / attribute, false / null without a stack.
    struct StateAccess : osg::State
    {
        using Modes = osg::State::ModeMap;
        using Attributes = osg::State::AttributeMap;
        // OT3-2587: what would be applied next, not what was.
        static bool topMode(const osg::State& s, osg::StateAttribute::GLMode mode)
        {
            const auto it = modes(s).find(mode);
            return it != modes(s).end() && !it->second.valueVec.empty()
                && (it->second.valueVec.back() & osg::StateAttribute::ON);
        }
        static const osg::StateAttribute* top(
            const Attributes& all, osg::StateAttribute::Type type, unsigned member = 0)
        {
            const auto it = all.find(osg::StateAttribute::TypeMemberPair(type, member));
            return it != all.end() && !it->second.attributeVec.empty() ? it->second.attributeVec.back().first : nullptr;
        }
        static const Modes& modes(const osg::State& s) { return static_cast<const StateAccess&>(s)._modeMap; }
        static const Attributes& attributes(const osg::State& s)
        {
            return static_cast<const StateAccess&>(s)._attributeMap;
        }
        // OT3-983 (5e0d6f72 follow-up): State::setActiveTextureUnit calls its own _glActiveTexture,
        // which OSG resolved to emscripten_glActiveTexture (past wg_glquiet.cpp's native override):
        // pointed at `fn` (the deferring one) when OSG has one. True when set.
        static bool routeActiveTexture(osg::State& s, omw::wg::ActiveTextureFn fn)
        {
            auto& proc = static_cast<StateAccess&>(s)._glActiveTexture;
            if (!proc || !fn)
                return false;
            proc = fn;
            return true;
        }
        // State::getLastAppliedTextureAttribute's map: none past the units OSG has seen.
        static const Attributes* textureAttributes(const osg::State& s, unsigned unit)
        {
            const auto& list = static_cast<const StateAccess&>(s)._textureAttributeMapList;
            return unit < list.size() ? &list[unit] : nullptr;
        }
    };

    class StateReads
    {
    public:
        using ModeMemo = omw::wg::perf::FindMemo<StateAccess::Modes>;
        using AttributeMemo = omw::wg::perf::FindMemo<StateAccess::Attributes>;
        static constexpr unsigned kUnits = 16, kDivisors = 16;

        ModeMemo blend, depthTest, cull, polygonOffset, alphaToCoverage;
        AttributeMemo blendFunc, blendEquation, depth, cullFace, frontFace, colorMask, polygonOffsetAttr, clipControl;

        // The memos for `state`, all started over when it is not the State they were filled from.
        static StateReads& of(const osg::State& state)
        {
            static StateReads r;
            if (r.mState != &state)
            {
                r.reset();
                r.mState = &state;
            }
            return r;
        }
        void reset()
        {
            for (ModeMemo* m : { &blend, &depthTest, &cull, &polygonOffset, &alphaToCoverage })
                m->reset();
            for (AttributeMemo* m :
                { &blendFunc, &blendEquation, &depth, &cullFace, &frontFace, &colorMask, &polygonOffsetAttr, &clipControl })
                m->reset();
            for (AttributeMemo& m : mTextures)
                m.reset();
            for (AttributeMemo& m : mDivisors)
                m.reset();
            mState = nullptr;
        }

        // State::getLastAppliedMode(mode).
        bool mode(ModeMemo& memo, osg::StateAttribute::GLMode mode) const
        {
            const auto* ms = memo.find(StateAccess::modes(*mState), mode);
            return ms && ms->last_applied_value;
        }
        // State::getLastAppliedAttribute(type, member).
        const osg::StateAttribute* attribute(AttributeMemo& memo, osg::StateAttribute::Type type, unsigned member = 0) const
        {
            const auto* as = memo.find(StateAccess::attributes(*mState), osg::StateAttribute::TypeMemberPair(type, member));
            return as ? as->last_applied_attribute : nullptr;
        }
        // State::getLastAppliedTextureAttribute(unit, TEXTURE).
        const osg::StateAttribute* texture(unsigned unit)
        {
            if (unit >= kUnits)
                return mState->getLastAppliedTextureAttribute(unit, osg::StateAttribute::TEXTURE);
            const StateAccess::Attributes* map = StateAccess::textureAttributes(*mState, unit);
            if (!map)
            {
                mTextures[unit].reset(); // the unit's map may come later, elsewhere in memory
                return nullptr;
            }
            const auto* as
                = mTextures[unit].find(*map, osg::StateAttribute::TypeMemberPair(osg::StateAttribute::TEXTURE, 0));
            return as ? as->last_applied_attribute : nullptr;
        }
        // State::getLastAppliedAttribute(VERTEX_ATTRIB_DIVISOR, index).
        const osg::StateAttribute* divisor(unsigned index)
        {
            if (index >= kDivisors)
                return mState->getLastAppliedAttribute(osg::StateAttribute::VERTEX_ATTRIB_DIVISOR, index);
            return attribute(mDivisors[index], osg::StateAttribute::VERTEX_ATTRIB_DIVISOR, index);
        }

    private:
        const osg::State* mState = nullptr;
        std::array<AttributeMemo, kUnits> mTextures;
        std::array<AttributeMemo, kDivisors> mDivisors;
    };

    // ---- OT3-983 (b7c67860 follow-up): the per-draw matrices -------------------------------------
    // StateInputs built the model-view, the remapped projection, model-view-projection and the
    // normal matrix (an inverse) in double on every draw, asked or not. Now each on its first ask;
    // the remapped projection (the same for every draw of a camera) and the normal matrix (the same
    // for every mesh under one transform) come from a one-entry memo keyed by the bits of their
    // input (wg_perf.hpp ValueMemo: a hit returns what the computation returns for those bits).
    struct RemappedProjection
    {
        double d[16];
        float f[16];
        std::uint64_t token = 0; // OT3-1025: its computation's value token
    };
    struct NormalMatrix
    {
        float f[9];
        std::uint64_t token = 0; // OT3-1025: its computation's value token
    };
    omw::wg::perf::ValueMemo<17, RemappedProjection> gProjectionMemo; // GL projection + convention
    // OT3-1029 (round 11): in front of it, the last GL projection by its values and convention (every draw of a
    // camera has the same one: the kept draws ask it each draw, without a batch): what the memo answers for
    // those values (the same remap, the same token), without hashing 17 doubles.
    struct ProjectionFront
    {
        bool valid = false;
        double convention = 0;
        double gl[16] = {};
        RemappedProjection remapped;
    } gProjectionFront;
    omw::wg::perf::ValueMemo<17, RemappedProjection> gProjectionUniformMemo; // OpenMW's projectionMatrix
    // OT3-1029 (round 8): in front of it, the last projectionMatrix by its float values (as the
    // uniform holds them) and convention: the ask every draw of every program makes (a volatile one)
    // without building the 17-double key or copying the result out. Equal floats are an equal key,
    // so it answers what the memo would (the same values, the same token).
    struct ProjectionUniformFront
    {
        bool valid = false;
        double convention = 0;
        float gl[16] = {};
        RemappedProjection remapped;
    } gProjectionUniformFront;
    // OT3-1023: keyed by the 13 model-view elements the normal matrix reads (setTrans(0, 0, 0) zeroes
    // 12..14 before the inverse): the meshes of one orientation share it wherever they stand (terrain
    // chunks, unrotated statics), not only those under one transform.
    omw::wg::perf::ValueMemo<13, NormalMatrix> gNormalMemo;

    // OT3-1025: whether the quiet stubs (and their glUniform count) are on the context's
    // GLExtensions now (gQuietExtensions, below).
    bool hiddenGlQuietNow();

    // OT3-1514 (BR1): armed by the WebGPU leaf for the draw it hands the drawable (WgRenderLeaf::render),
    // read by StateInputs::sameStateAsPrevious at the scene's ask.
    omw::wg::perf::SameStateGate gSameState;

    // ---- uniforms --------------------------------------------------------------------------------
    class StateInputs : public DrawInputs
    {
    public:
        StateInputs(osg::State& state, const PassConvention& conv)
            : mState(state)
            , mConv(conv)
            , mModelViewD(state.getModelViewMatrix())
            , mProjectionGl(state.getProjectionMatrix())
        {
            // The builtins OSG would feed (State::updateModelViewAndProjectionMatrixUniforms),
            // with the projection remapped to WebGPU clip space for this pass: computed on first
            // ask from these copies (OT3-983).
            // OT3-922: GL's clip control for this draw (the scene root's ZERO_TO_ONE under the
            // engine's reverse-Z, else OSG's default NEGATIVE_ONE_TO_ONE).
            StateReads& reads = StateReads::of(state);
            const auto* cc
                = gCasts.clipControl.cast(reads.attribute(reads.clipControl, osg::StateAttribute::CLIPCONTROL));
            mZeroToOne = cc && cc->getDepthMode() == osg::ClipControl::ZERO_TO_ONE;
        }
        // OT3-1029 (round 11): a kept draw's matrices: its GL clip control as recorded (the state's stacks
        // are not applied for it).
        StateInputs(osg::State& state, const PassConvention& conv, bool zeroToOne)
            : mState(state)
            , mConv(conv)
            , mModelViewD(state.getModelViewMatrix())
            , mProjectionGl(state.getProjectionMatrix())
            , mZeroToOne(zeroToOne)
        {
        }
        bool zeroToOne() const { return mZeroToOne; }
        // The convention bits of the projection memo's key (its 17th double).
        double conventionKey() const
        {
            return double((mConv.reversedZ ? 1 : 0) | (mConv.flipY ? 2 : 0) | (mZeroToOne ? 4 : 0));
        }

        static void remap(osg::Matrixd& p, const PassConvention& conv, bool zeroToOne)
        {
            if (conv.reversedZ)
                omw::wg::shadows::remapGlProjection(p.ptr(), true);
            else
                omw::wg::shadows::remapGlProjectionForClip(p.ptr(), zeroToOne);
            if (conv.flipY)
                for (int c = 0; c < 4; ++c)
                    p.ptr()[c * 4 + 1] = -p.ptr()[c * 4 + 1];
        }

        // OT3-1029 (round 8): the per-draw matrices' block (OmwDrawUniforms) without a batch: the same
        // values builtin() answers for the three (a subclass with values of its own asks them).
        bool sameStateAsPrevious() const override
        {
            return gSameState.holds(omw::wg::glquiet::gUniformApplies, omw::wg::glquiet::gTextureBinds);
        }
        bool drawMatrices(DrawMatrices& out) const override
        {
            if (mSpecial)
                return false;
            UniformValue v;
            builtin(BuiltinUniform::ModelView, v);
            out.modelView = v.floats;
            builtin(BuiltinUniform::ModelViewProjection, v);
            out.modelViewProjection = v.floats;
            v.token = 0;
            builtin(BuiltinUniform::Normal, v);
            out.normal = v.floats;
            out.normalToken = v.token;
            return true;
        }

        // By name (a caller without the scene's id): resolved on the spot.
        bool uniform(std::string_view name, UniformValue& out) const override
        {
            if (special(name, out))
                return true;
            mScratchNext = mScratch.begin();
            return lookup(makeUniformName(name), out);
        }

        // OT3-1025: a block's asks in one call: the program's slots found once, and special() only
        // for a subclass that has values of its own (mSpecial).
        //
        // And no ask at all for what cannot have changed. While the hidden GL context is quiet, a
        // value OSG holds as applied to a program changes only with a glUniform* call that the quiet
        // stubs count (wg_glquiet.hpp gUniformApplies; the State's builtin matrices excluded). So
        // when this block was last answered for the same program, no such call came since, and no
        // program link or applied-list reset either (the link epoch), every answer that came from
        // the program's applied values (the same osg::Uniform at its location, so the same token)
        // is still right as `out` holds it: only the builtin matrices (memo-computed per draw) and
        // the answers that came from no program value (a leaf's uniform, none) are asked again.
        // A batch that had a leaf's answer, a subclass with values of its own, or a context that is
        // not quiet keeps nothing.
        //
        // OT3-1029: and while the WebGPU leaf applied the uniforms since (wg_leaf.hpp
        // LocationGenerations: per program, which locations it applied), only the answers from those
        // locations are asked again; any apply made elsewhere still keeps nothing.
        void uniformsId(const UniformAsk* asks, std::size_t n, UniformValue* out, bool* found,
            UniformBatchMemo& memo) const override
        {
            const ProgramAsks program = programAsks(mState);
            mScratchNext = mScratch.begin();
            const bool keepable = !mSpecial && program.slots && hiddenGlQuietNow() && n <= 256;
            // The applies made outside the WebGPU leaf: those it made are told apart per location.
            const std::uint64_t applies = omw::wg::glquiet::gUniformApplies - gLeafUniformApplies;
            const std::uint64_t epoch = gLinkCounter.links();
            const omw::wg::leaf::LocationGenerations* gens = keepable ? &gLocationGens.of(program.pcp) : nullptr;
            const std::uint64_t leafApplies = gens ? gens->counter() : 0;
            // OT3-1029 (round 9): OpenMW's projectionMatrix is answered remapped to this pass's clip space,
            // so a batch is kept only for the convention it was answered in.
            const std::uint8_t convention = static_cast<std::uint8_t>(conventionKey());
            if (keepable && memo.owner == program.pcp && memo.applies == applies && memo.epoch == epoch
                && memo.convention == convention
                && memo.volatileCount <= UniformBatchMemo::kVolatile
                && (memo.leafApplies == leafApplies || memo.located))
            {
                // OT3-1029 (round 7): the asks answered again, for the scene (UniformBatchMemo::sparse).
                std::size_t answeredCount = 0;
                for (std::size_t k = 0; k < memo.volatileCount; ++k)
                {
                    const std::size_t i = memo.volatileAsks[k];
                    bool fromLeaf = false;
                    found[i] = answer(asks[i], out[i], program, fromLeaf);
                    memo.answered[answeredCount++] = static_cast<std::uint8_t>(i);
                }
                long again = 0;
                // OT3-1029 (round 7): the locations applied since, in apply order (refreshApplied), not
                // every ask's (refreshChanged, its fallback): the same asks answered again.
                if (memo.leafApplies != leafApplies)
                    again = omw::wg::leaf::refreshApplied(*gens, memo.leafApplies, memo.location, n, memo.indexed,
                        memo.indexKey, memo.indexAsk, [&](std::size_t i) {
                            bool fromLeaf = false;
                            int location = -1;
                            // OT3-1029 (round 8): the location was applied since by the leaf, and only by
                            // it (any other apply keeps nothing): what it applied there last is the
                            // program's value, with the token taken then. No name, slot or list search.
                            const omw::wg::leaf::LocationGenerations::Applied rec = gens->appliedAt(memo.location[i]);
                            // (OT3-1029 round 9: a projectionMatrix is remapped: answered as lookup() does)
                            if (rec.value && !nameOf(asks[i]).projectionUniform
                                && valuesOf(*static_cast<const osg::Uniform*>(rec.value), out[i]))
                            {
                                out[i].token = rec.token;
                                // OT3-1029 (round 9): the values' source, as lookup() names it
                                out[i].source = rec.value;
                                out[i].version = static_cast<const osg::Uniform*>(rec.value)->getModifiedCount();
                                found[i] = true;
                                location = memo.location[i];
                                ++omw::wg::perf::gAppliedAnswers;
                            }
                            else
                                found[i] = answer(asks[i], out[i], program, fromLeaf, &location);
                            if (answeredCount < UniformBatchMemo::kAsks)
                                memo.answered[answeredCount] = static_cast<std::uint8_t>(i);
                            ++answeredCount; // (past kAsks: not sparse, below)
                            // A kept answer must come from a program value again (it did: it was not volatile).
                            return found[i] && out[i].token != 0 && !fromLeaf && location >= 0 ? location : -2;
                        });
                if (again >= 0)
                {
                    memo.leafApplies = leafApplies;
                    memo.sparse = answeredCount <= UniformBatchMemo::kAsks;
                    memo.answeredCount = static_cast<std::uint8_t>(memo.sparse ? answeredCount : 0);
                    omw::wg::perf::gUniformAnswersKept += n - memo.volatileCount - static_cast<std::size_t>(again);
                    return;
                }
                // One no longer comes from a program value: every ask is answered again, below.
            }
            bool keep = keepable;
            std::size_t volatiles = 0;
            const bool locate = keepable && n <= UniformBatchMemo::kAsks;
            for (std::size_t i = 0; i < n; ++i)
            {
                bool fromLeaf = false;
                int location = -1;
                found[i] = answer(asks[i], out[i], program, fromLeaf, locate ? &location : nullptr);
                keep = keep && !fromLeaf;
                // Answered again every time: the builtins and whatever no program value answered.
                const bool isVolatile = !found[i] || out[i].token == 0 || askedEveryDraw(asks[i]);
                if (isVolatile)
                {
                    if (volatiles < UniformBatchMemo::kVolatile)
                        memo.volatileAsks[volatiles] = static_cast<std::uint8_t>(i);
                    ++volatiles;
                }
                if (locate)
                    memo.location[i] = static_cast<std::int16_t>(isVolatile ? -1 : location);
            }
            keep = keep && volatiles <= UniformBatchMemo::kVolatile;
            memo.sparse = false; // every ask answered
            memo.indexed = locate && omw::wg::leaf::LocationIndex::build(memo.indexKey, memo.indexAsk, memo.location, n);
            memo.owner = keep ? program.pcp : nullptr;
            memo.applies = applies;
            memo.epoch = epoch;
            memo.volatileCount = static_cast<std::uint8_t>(keep ? volatiles : 0);
            memo.leafApplies = leafApplies;
            memo.located = locate;
            memo.convention = convention;
        }

    private:
        // One ask of a batch, as uniformId answers it; `fromLeaf` set when a leaf's uniform answered.
        // OT3-1029: `location` (when given) gets the program location the answer came from (-1: none).
        bool answer(const UniformAsk& a, UniformValue& o, const ProgramAsks& program, bool& fromLeaf,
            int* location = nullptr) const
        {
            o.token = 0;
            o.source = nullptr; // OT3-1029 (round 9): lookup() names the uniform it read
            if (mSpecial && special(a.name, o))
                return true;
            if (a.id == omw::wg::perf::NameTable::kNone)
                return lookup(makeUniformName(a.name), o, nullptr, &fromLeaf);
            return lookup(nameOf(a), o, &program, &fromLeaf, location);
        }
        static const UniformName& nameOf(const UniformAsk& a)
        {
            return gUniformNames.get(a.id, [&] {
                UniformName nm = makeUniformName(a.name);
                nm.sceneId = a.id;
                return nm;
            });
        }
        // Asked again even when nothing was applied: computed per draw from the State's matrices (the
        // builtins). OT3-1029 (round 9): OpenMW's remapped projectionMatrix no longer: its value is the
        // program's (applied at its location, refreshed when applied again) remapped by this pass's
        // convention, which a kept batch must have been answered in (UniformBatchMemo::convention), and
        // its remap's token comes from a memo keyed by both (the same values, the same token).
        static bool askedEveryDraw(const UniformAsk& a)
        {
            if (a.id == omw::wg::perf::NameTable::kNone)
                return true;
            return nameOf(a).builtin != BuiltinUniform::None;
        }

    public:

        // OT3-983: the scene's per-draw path: the name is resolved once per id for the run.
        bool uniformId(std::uint32_t id, std::string_view name, UniformValue& out) const override
        {
            if (special(name, out))
                return true;
            mScratchNext = mScratch.begin();
            if (id == omw::wg::perf::NameTable::kNone)
                return lookup(makeUniformName(name), out);
            return lookup(gUniformNames.get(id,
                              [&] {
                                  UniformName n = makeUniformName(name);
                                  n.sceneId = id;
                                  return n;
                              }),
                out);
        }

    protected:
        // A subclass's own values (the composite pass's flipped model-view, omw_wgFlipY), asked
        // first by both paths; false: the state's. OT3-1025: a subclass that overrides it sets
        // mSpecial (uniformsId asks it only then).
        virtual bool special(std::string_view name, UniformValue& out) const
        {
            (void)name;
            (void)out;
            return false;
        }
        bool mSpecial = false;

    private:
        // A GL projection (16 doubles) in this pass's WebGPU clip space, through `memo`.
        const RemappedProjection& remapped(omw::wg::perf::ValueMemo<17, RemappedProjection>& memo,
            const double* gl, RemappedProjection& into) const
        {
            double key[17];
            std::memcpy(key, gl, sizeof(double) * 16);
            key[16] = conventionKey();
            into = memo.get(key, [&] {
                osg::Matrixd p(gl);
                remap(p, mConv, mZeroToOne);
                RemappedProjection r;
                for (int i = 0; i < 16; ++i)
                {
                    r.d[i] = p.ptr()[i];
                    r.f[i] = static_cast<float>(p.ptr()[i]);
                }
                r.token = omw::wg::perf::newValueToken(); // OT3-1025: a memo hit keeps it
                return r;
            });
            return into;
        }

        const RemappedProjection& projection() const
        {
            if (!(mHave & kHaveProjection))
            {
                ProjectionFront& front = gProjectionFront;
                const double convention = conventionKey();
                if (front.valid && front.convention == convention
                    && std::memcmp(front.gl, mProjectionGl.ptr(), sizeof front.gl) == 0)
                    mProjection = front.remapped;
                else
                {
                    remapped(gProjectionMemo, mProjectionGl.ptr(), mProjection);
                    front.remapped = mProjection;
                    std::memcpy(front.gl, mProjectionGl.ptr(), sizeof front.gl);
                    front.convention = convention;
                    front.valid = true;
                }
                mHave |= kHaveProjection;
            }
            return mProjection;
        }

        bool builtin(BuiltinUniform b, UniformValue& out) const
        {
            switch (b)
            {
                case BuiltinUniform::ModelView:
                    if (!(mHave & kHaveModelView))
                    {
                        toFloats(mModelViewD, mModelView);
                        mHave |= kHaveModelView;
                    }
                    return set(out, mModelView, 16);
                case BuiltinUniform::Projection:
                    out.token = projection().token;
                    return set(out, projection().f, 16);
                case BuiltinUniform::ModelViewProjection:
                    if (!(mHave & kHaveMvp))
                    {
                        const osg::Matrixd mvp = mModelViewD * osg::Matrixd(projection().d); // osg row-vector order: v * MV * P
                        toFloats(mvp, mMvp);
                        mHave |= kHaveMvp;
                    }
                    return set(out, mMvp, 16);
                case BuiltinUniform::Normal:
                    if (!(mHave & kHaveNormal))
                    {
                        const double* mv = mModelViewD.ptr();
                        double key[13];
                        std::memcpy(key, mv, sizeof(double) * 12);
                        key[12] = mv[15];
                        mNormal = gNormalMemo.get(key, [&] {
                            osg::Matrixd m(mModelViewD);
                            m.setTrans(0.0, 0.0, 0.0);
                            osg::Matrixd inv;
                            inv.invert(m);
                            // osg::Matrix3(a00, a01, ...): element (i, j) = inv(j, i), stored row by
                            // row; GL reads those 9 floats as glUniformMatrix3fv does.
                            NormalMatrix n;
                            for (int i = 0; i < 3; ++i)
                                for (int j = 0; j < 3; ++j)
                                    n.f[i * 3 + j] = static_cast<float>(inv(j, i));
                            n.token = omw::wg::perf::newValueToken(); // OT3-1025: a memo hit keeps it
                            return n;
                        });
                        mHave |= kHaveNormal;
                    }
                    out.token = mNormal.token;
                    return set(out, mNormal.f, 9);
                case BuiltinUniform::None:
                    break;
            }
            return false;
        }

        // `asks`: the draw's program slots when the caller found them (uniformsId), else null.
        bool lookup(const UniformName& n, UniformValue& out, const ProgramAsks* asks = nullptr,
            bool* leafAnswered = nullptr, int* location = nullptr) const
        {
            out.source = nullptr; // OT3-1029 (round 9): set below when an osg::Uniform's values answer
            if (n.builtin != BuiltinUniform::None)
                return builtin(n.builtin, out);
            // GL's truth first (the program's last applied value), then what the state holds
            // (a uniform the GL compiler dropped as inactive has no location).
            // OT3-1025: a uniform found at its program location carries that slot's value token; a
            // leaf's (no location yet) none.
            bool fromLeaf = false;
            std::uint64_t token = 0;
            const osg::Uniform* u = asks && asks->slots && n.sceneId != omw::wg::perf::NameTable::kNone
                ? slotUniform(*asks, n, token, location)
                : programUniform(mState, n);
            if (!u)
            {
                token = 0;
                u = leafUniform(mState, n.name, fromLeaf);
                if (u && leafAnswered)
                    *leafAnswered = true;
            }
            if (!u)
                return false;
            if (n.projectionUniform)
                return projectionOf(*u, out);
            out.token = token;
            // OT3-1029 (round 9): the uniform and its modified count name these values (the scene's
            // frame slices: wg_perf.hpp ValueIdent), wherever they are answered from (a program
            // location, a leaf's StateSet; a double array's floats are converted from them).
            out.source = u;
            out.version = u->getModifiedCount();
            if (const osg::FloatArray* f = u->getFloatArray())
                return set(out, f->empty() ? nullptr : &(*f)[0], f->size());
            if (const osg::IntArray* i = u->getIntArray())
            {
                out.floats = nullptr;
                out.ints = i->empty() ? nullptr : reinterpret_cast<const std::int32_t*>(&(*i)[0]);
                out.count = i->size();
                return out.ints != nullptr;
            }
            if (const osg::UIntArray* ui = u->getUIntArray())
            {
                out.floats = nullptr;
                out.ints = ui->empty() ? nullptr : reinterpret_cast<const std::int32_t*>(&(*ui)[0]);
                out.count = ui->size();
                return out.ints != nullptr;
            }
            if (const osg::DoubleArray* d = u->getDoubleArray())
            {
                // OT3-1025: one buffer per double uniform of a batch (uniformsId answers every ask
                // before the scene reads any): a list whose buffers never move (std::list).
                if (mScratchNext == mScratch.end())
                    mScratchNext = mScratch.emplace(mScratch.end());
                std::vector<float>& scratch = *mScratchNext++;
                scratch.assign(d->begin(), d->end());
                return set(out, scratch.data(), scratch.size());
            }
            return false;
        }

    public:
        // OpenMW's GL projection (vertex.glsl's clip transform) -> this pass's WebGPU clip space, as for
        // osg_ProjectionMatrix. Without it an RTT camera that sets its own (the local map, localmap.cpp)
        // draws upside down with GL depth. `out` points at the front's buffer: the next camera's ask
        // overwrites it (a kept block copies it: KeptShared::moved).
        bool projectionOf(const osg::Uniform& u, UniformValue& out) const
        {
            const osg::FloatArray* f = u.getFloatArray();
            if (!f || f->size() < 16)
                return false;
            ProjectionUniformFront& front = gProjectionUniformFront;
            const float* values = &(*f)[0];
            const double convention = conventionKey();
            if (!(front.valid && front.convention == convention && std::memcmp(front.gl, values, sizeof front.gl) == 0))
            {
                double gl[16];
                for (int i = 0; i < 16; ++i)
                    gl[i] = values[i];
                front.remapped = remapped(gProjectionUniformMemo, gl, mProjectionUniform);
                std::memcpy(front.gl, values, sizeof front.gl);
                front.convention = convention;
                front.valid = true;
            }
            out.source = nullptr;
            out.token = front.remapped.token; // the memo's (keyed by the values and the convention)
            return set(out, front.remapped.f, 16);
        }
        // OT3-1029 (round 8): a program value's floats or ints as lookup() hands them out (no remap: a
        // projection uniform is answered every draw, never from a location); false for a double array
        // (its scratch buffer is lookup()'s) or no values. (OT3-1029 round 11: a kept draw's moved members.)
        static bool valuesOf(const osg::Uniform& u, UniformValue& out)
        {
            if (const osg::FloatArray* f = u.getFloatArray())
                return set(out, f->empty() ? nullptr : &(*f)[0], f->size());
            if (const osg::IntArray* i = u.getIntArray())
            {
                out.floats = nullptr;
                out.ints = i->empty() ? nullptr : reinterpret_cast<const std::int32_t*>(&(*i)[0]);
                out.count = i->size();
                return out.ints != nullptr;
            }
            if (const osg::UIntArray* ui = u.getUIntArray())
            {
                out.floats = nullptr;
                out.ints = ui->empty() ? nullptr : reinterpret_cast<const std::int32_t*>(&(*ui)[0]);
                out.count = ui->size();
                return out.ints != nullptr;
            }
            return false;
        }

    public:
        const TextureSource* texture(std::uint32_t unit) const override
        {
            const osg::StateAttribute* a = StateReads::of(mState).texture(unit); // OT3-983: no map search
            const osg::Texture* tex = gCasts.texture.cast(a);
            // OT3-984: this frame's Tex_OpaqueDepth (soft particles' and the distortion bin's
            // opaqueDepthTex) once the scene depth was copied for it: the WebGPU copy.
            if (gOpaqueDepth.written && tex && mState.getFrameStamp())
                if (const void* w = opaqueDepthFor(
                        gOpaqueDepth.mark, tex, mState.getFrameStamp()->getFrameNumber(), gOpaqueDepth.written))
                    return static_cast<const TextureSource*>(w);
            return textureSource(tex);
        }

        // OT3-982: the GL program's view of a name uniform() found no value for. No location: the GL
        // compiler dropped it, so the GL draw never reads it (Inactive); a location nothing was ever
        // applied to: GL reads its default (NeverSet); a value GL holds: a real miss (Set).
        GlBinding glBinding(std::string_view name) const override
        {
            const osg::Program::PerContextProgram* pcp = mState.getLastAppliedProgramObject();
            // OT3-982: an unlinked program has no location for anything; that is not "inactive".
            if (!pcp || !pcp->isLinked())
                return GlBinding::Unknown;
            const GLint location = pcp->getUniformLocation(std::string(name));
            if (location < 0)
                return GlBinding::Inactive;
            const auto& applied = appliedListOf(pcp);
            return applied.find(static_cast<unsigned int>(location)) != applied.end() ? GlBinding::Set
                                                                                       : GlBinding::NeverSet;
        }

    private:
        static void toFloats(const osg::Matrixd& m, float out[16])
        {
            for (int i = 0; i < 16; ++i)
                out[i] = static_cast<float>(m.ptr()[i]);
        }

        static bool set(UniformValue& out, const float* f, std::size_t n)
        {
            out.floats = f;
            out.ints = nullptr;
            out.count = n;
            return f != nullptr;
        }

        osg::State& mState;
        PassConvention mConv;
        const osg::Matrixd mModelViewD; // copies: the state may move on before an ask
        const osg::Matrixd mProjectionGl;
        bool mZeroToOne = false;
        enum : std::uint8_t
        {
            kHaveModelView = 1,
            kHaveProjection = 2,
            kHaveMvp = 4,
            kHaveNormal = 8,
        };
        mutable std::uint8_t mHave = 0;
        mutable float mModelView[16], mMvp[16];
        mutable RemappedProjection mProjection;
        mutable NormalMatrix mNormal;
        mutable RemappedProjection mProjectionUniform;
        mutable std::list<std::vector<float>> mScratch;
        mutable std::list<std::vector<float>>::iterator mScratchNext = mScratch.end();
    };

    // ---- fixed-function state --------------------------------------------------------------------
    template <class Reads>
    GlDrawState glStateFrom(Reads& r)
    {
        using SA = osg::StateAttribute;
        GlDrawState g;
        g.blend = r.mode(r.blend, GL_BLEND);
        if (const auto* bf = gCasts.blendFunc.cast(r.attribute(r.blendFunc, SA::BLENDFUNC)))
        {
            g.srcRGB = bf->getSourceRGB();
            g.dstRGB = bf->getDestinationRGB();
            g.srcAlpha = bf->getSourceAlpha();
            g.dstAlpha = bf->getDestinationAlpha();
        }
        if (const auto* be = gCasts.blendEquation.cast(r.attribute(r.blendEquation, SA::BLENDEQUATION)))
        {
            g.eqRGB = be->getEquationRGB();
            g.eqAlpha = be->getEquationAlpha();
        }
        g.depthTest = r.mode(r.depthTest, GL_DEPTH_TEST);
        if (const auto* d = gCasts.depth.cast(r.attribute(r.depth, SA::DEPTH)))
        {
            // OT3-922: AutoDepth applies the mirrored function under the engine's reverse-Z.
            g.depthFunc = appliedDepthFunction(
                d->getFunction(), gCasts.autoDepth.cast(d) != nullptr && SceneUtil::AutoDepth::isReversed());
            g.depthWrite = d->getWriteMask();
            g.depthNear = static_cast<float>(d->getZNear()); // WG7: glDepthRange
            g.depthFar = static_cast<float>(d->getZFar());
        }
        g.cull = r.mode(r.cull, GL_CULL_FACE);
        if (const auto* c = gCasts.cullFace.cast(r.attribute(r.cullFace, SA::CULLFACE)))
            g.cullFace = c->getMode();
        if (const auto* f = gCasts.frontFace.cast(r.attribute(r.frontFace, SA::FRONTFACE)))
            g.frontFace = f->getMode();
        if (const auto* m = gCasts.colorMask.cast(r.attribute(r.colorMask, SA::COLORMASK)))
            g.colorMask = { m->getRedMask(), m->getGreenMask(), m->getBlueMask(), m->getAlphaMask() };
        g.polygonOffset = r.mode(r.polygonOffset, GL_POLYGON_OFFSET_FILL);
        if (const auto* p = gCasts.polygonOffset.cast(r.attribute(r.polygonOffsetAttr, SA::POLYGONOFFSET)))
        {
            g.offsetFactor = p->getFactor();
            g.offsetUnits = p->getUnits();
        }
        // renderingmanager.cpp:195 turns alpha-to-coverage on as a mode; it maps 1:1 to the
        // pipeline's alphaToCoverageEnabled (only meaningful with MSAA, WG10).
        g.alphaToCoverage = r.mode(r.alphaToCoverage, GL_SAMPLE_ALPHA_TO_COVERAGE);
        return g;
    }
    GlDrawState glStateOf(const osg::State& state)
    {
        // OT3-983: each attribute cast through its cache by dynamic type (gCasts), and read through
        // its stack node (StateReads: no State call, no std::map find).
        return glStateFrom(StateReads::of(state));
    }
    // OT3-2587: the same questions, answered from the top of the stacks of a State that is never applied.
    struct TopReads
    {
        const osg::State& state;
        struct Unused
        {
        } blend, depthTest, cull, polygonOffset, alphaToCoverage, blendFunc, blendEquation, depth, cullFace, frontFace,
            colorMask, polygonOffsetAttr;
        bool mode(Unused&, osg::StateAttribute::GLMode mode) const { return StateAccess::topMode(state, mode); }
        const osg::StateAttribute* attribute(Unused&, osg::StateAttribute::Type type) const
        {
            return StateAccess::top(StateAccess::attributes(state), type);
        }
    };

    // ---- geometry --------------------------------------------------------------------------------
    void addStream(DrawSource& d, std::uint64_t& version, const osg::Array* a, VertexSlot slot, std::uint32_t index)
    {
        if (!a || a->getNumElements() == 0 || a->getBinding() == osg::Array::BIND_OFF)
            return;
        VertexStream s;
        s.slot = slot;
        s.index = index;
        s.data = a->getDataPointer();
        s.count = a->getNumElements();
        s.glType = a->getDataType();
        s.components = static_cast<std::uint32_t>(a->getDataSize());
        s.normalized = a->getNormalize();
        s.overall = a->getBinding() == osg::Array::BIND_OVERALL;
        d.streams.push_back(s);
        version = version * 1000003ull + reinterpret_cast<std::uintptr_t>(a) + a->getModifiedCount();
    }

    void addPrimitives(DrawSource& d, const osg::Geometry& g)
    {
        for (const auto& ps : g.getPrimitiveSetList())
        {
            if (!ps.valid())
                continue;
            const osg::PrimitiveSet* p = ps.get();
            PrimitiveSource s;
            s.id = p;
            s.version = p->getModifiedCount();
            s.glMode = p->getMode();
            s.instances = std::max(1, p->getNumInstances());
            switch (p->getType())
            {
                case osg::PrimitiveSet::DrawArraysPrimitiveType:
                {
                    const auto* da = static_cast<const osg::DrawArrays*>(p);
                    s.first = static_cast<std::uint32_t>(da->getFirst());
                    s.count = static_cast<std::uint32_t>(da->getCount());
                    d.primitives.push_back(s);
                    break;
                }
                case osg::PrimitiveSet::DrawArrayLengthsPrimitiveType:
                {
                    const auto* dl = static_cast<const osg::DrawArrayLengths*>(p);
                    std::uint32_t first = static_cast<std::uint32_t>(dl->getFirst());
                    for (std::size_t i = 0; i < dl->size(); ++i)
                    {
                        PrimitiveSource part = s;
                        part.id = reinterpret_cast<const char*>(p) + i; // unique per length
                        part.first = first;
                        part.count = static_cast<std::uint32_t>((*dl)[i]);
                        first += part.count;
                        d.primitives.push_back(part);
                    }
                    break;
                }
                case osg::PrimitiveSet::DrawElementsUBytePrimitiveType:
                case osg::PrimitiveSet::DrawElementsUShortPrimitiveType:
                case osg::PrimitiveSet::DrawElementsUIntPrimitiveType:
                {
                    // getDataPointer/getNumIndices are non-const in OSG 3.6; nothing is modified.
                    auto* de = const_cast<osg::DrawElements*>(static_cast<const osg::DrawElements*>(p));
                    s.indices = de->getDataPointer();
                    s.count = de->getNumIndices();
                    s.glType = de->getDataType();
                    d.primitives.push_back(s);
                    break;
                }
                default:
                    break;
            }
            observer().watch(p);
        }
    }

    // OT3-248: the glVertexAttribDivisor GL draws generic attribute `index` with: the
    // osg::VertexAttribDivisor osg::State applied for that index (groundcover.cpp puts divisor 1
    // on 6 and 7, aOffset/aRotation, on the chunk's StateSet). When it is popped, OSG applies its
    // global default for the slot, a VertexAttribDivisor(0, 0) (index 0), which reads as 0 here.
    std::uint32_t attribDivisor(const osg::State* state, unsigned index)
    {
        if (!state)
            return 0;
        const auto* a = gCasts.divisor.cast(StateReads::of(*state).divisor(index)); // OT3-983: no map search
        return a && a->getIndex() == index ? a->getDivisor() : 0;
    }

    void fillGeometry(DrawSource& d, const osg::Geometry& g, bool dynamic, const osg::State* state = nullptr)
    {
        std::uint64_t version = 0;
        addStream(d, version, g.getVertexArray(), VertexSlot::Position, 0);
        addStream(d, version, g.getNormalArray(), VertexSlot::Normal, 0);
        addStream(d, version, g.getColorArray(), VertexSlot::Color, 0);
        addStream(d, version, g.getSecondaryColorArray(), VertexSlot::SecondaryColor, 0);
        addStream(d, version, g.getFogCoordArray(), VertexSlot::FogCoord, 0);
        for (unsigned i = 0; i < g.getNumTexCoordArrays(); ++i)
            addStream(d, version, g.getTexCoordArray(i), VertexSlot::TexCoord, i);
        for (unsigned i = 0; i < g.getNumVertexAttribArrays(); ++i)
        {
            const std::size_t before = d.streams.size();
            addStream(d, version, g.getVertexAttribArray(i), VertexSlot::Attrib, i);
            if (d.streams.size() > before)
            {
                // Instanced arrays (groundcover): one element per instance, not per vertex.
                d.streams.back().divisor = attribDivisor(state, i);
                version = version * 31ull + d.streams.back().divisor;
            }
        }
        d.geometryId = &g;
        d.geometryVersion = version;
        d.dynamic = dynamic;
        addPrimitives(d, g);
        observer().watch(&g);
    }

    // OT3-1029 (round 11): the kept draws' pending applies (keepDraw, flushKeepReplay below).
    // Per PerContextProgram, its last kept draw's record: open addressing (a run has a few hundred programs at
    // most; full, a kept draw's applies are replayed at once), entries kept for the run.
    struct PendingReplays
    {
        static constexpr std::size_t kSlots = 1024; // a power of two
        struct Slot
        {
            const void* program = nullptr;
            omw::wg::keep::Record* record = nullptr;
        };
        std::array<Slot, kSlots> slots{};
        // The program's entry (created when `create`), or null.
        Slot* of(const void* program, bool create)
        {
            std::size_t i = (reinterpret_cast<std::uintptr_t>(program) >> 4) * 0x9e3779b97f4a7c15ull >> 54;
            for (std::size_t n = 0; n < kSlots; ++n, i = (i + 1) & (kSlots - 1))
            {
                if (slots[i].program == program)
                    return &slots[i];
                if (!slots[i].program)
                {
                    if (!create)
                        return nullptr;
                    slots[i].program = program;
                    return &slots[i];
                }
            }
            return nullptr;
        }
    } gPendingReplay;
    void flushKeepReplay(omw::wg::keep::Record& r);
    void flushKeepReplays();
    void dropKeepReplay(omw::wg::keep::Record& r);
    void sweepSharedBlocks(); // OT3-1029 (round 13)
    void sweepKeptDraws(); // OT3-1875
    void startGraphChurn(); // OT3-2413

    // ---- the recorder ----------------------------------------------------------------------------
    struct Recorder
    {
        unsigned frame = ~0u;
        // WG12: this scene frame passed its pre-GUI point (reset per scene frame, not per OSG frame
        // number: ScreenshotManager::screenshot renders a second scene frame with the same number).
        bool preGuiDone = false;
        const osg::Camera* camera = nullptr;
        bool passOpen = false;
        std::uint64_t passesOpened = 0; // OT3-2145: by ensureFrameAndPass
        PassConvention conv;
        bool swapHooked = false;
        bool frameFailed = false;
        // OT3-248: composite-map passes compile() released this frame. Their geometry, statesets
        // and blendmap textures stay alive until the frame is submitted: releasing them at once
        // would destroy WebGPU textures this frame's commands still use (forgetObject).
        std::vector<osg::ref_ptr<osg::Drawable>> keepUntilSubmit;
        // OT3-982: one line per render-to-texture camera name (LocalMap, SkyCamera, the water's):
        // its target, the clear it got and how many draws its first pass (and its first pass with
        // draws) recorded, so a capture tells "never drawn" from "drawn, then sampled wrong".
        std::string rttName, rttTarget;
        unsigned rttDraws = 0;
        bool rttOpen = false;
        std::map<std::string, int> rttReported; // 1: a pass reported, 2: a pass with draws too
        OneShotPasses oneShots; // OT3-2084: which cameras' newest picture is not whole

        void reportRttPass()
        {
            if (!rttOpen)
                return;
            rttOpen = false;
            int& seen = rttReported[rttName];
            const int want = rttDraws > 0 ? 2 : 1;
            if (seen >= want)
                return;
            seen = want;
            std::printf("[gpu] rtt pass '%s' %s: %u draws\n", rttName.c_str(), rttTarget.c_str(), rttDraws);
        }

        void openRttReport(const osg::Camera* cam, const PassTarget& t)
        {
            reportRttPass();
            if (!cam || t.surface)
                return;
            rttOpen = true;
            rttDraws = 0;
            rttName = cam->getName().empty() ? std::string("(unnamed camera)") : cam->getName();
            char buf[192];
            std::snprintf(buf, sizeof buf, "%ux%u colour %zu depth %s clear %s rgba(%.2f,%.2f,%.2f,%.2f)%s",
                t.width, t.height, t.color.size(), t.depth ? "texture" : (t.depthInternalFormat ? "owned" : "none"),
                t.clearColor ? "colour" : "no-colour", t.clearRGBA[0], t.clearRGBA[1], t.clearRGBA[2], t.clearRGBA[3],
                t.clearDepth ? " +depth" : "");
            rttTarget = buf;
        }

        void endFrame()
        {
            reportRttPass();
            flushKeepReplays(); // OT3-1029 (round 11): while the uniforms the kept draws read are alive
            oneShots.end(Scene::instance().waitingDraws());
            oneShots.newFrame();
            Scene& scene = Scene::instance();
            if (scene.inFrame())
                scene.endFrame();
            releaseUploadedTextures(); // OT3-1653
            camera = nullptr;
            passOpen = false;
            keepUntilSubmit.clear();
        }

        bool ensureFrame(osg::RenderInfo& info);
        bool ensureFrameAndPass(osg::RenderInfo& info);
        void recordRipples(osg::State& state, const MWRender::RipplesSurface& surface);
        void record(osg::RenderInfo& info, const osg::Drawable* drawable);
        bool recordGeometry(osg::State& state, const osg::Geometry& g, bool dynamic);
        bool recordParticles(osg::State& state, const osgParticle::ParticleSystem& ps);
        bool recordQuery(osg::RenderInfo& info, const osg::QueryGeometry& qg);
        void applyOcclusionResults();
        bool recordGuiBatch(osg::RenderInfo& info, const void* vertices, std::size_t count, std::size_t bytes);
        bool beginPostScene(osg::Camera* cam, osg::State& state, const PassTarget& t);
        void recordPostCanvas(osg::RenderInfo& info, const MWRender::PingPongCanvas& canvas);
        void recordPostPass(osg::State& state, const Fx::DispatchNode::SubPass& pass, const omw::wg::post::PassIO& io,
            const TextureSource* distortion);
        void recordCompositeMap(osg::RenderInfo& info, Terrain::CompositeMap& map);
        void recordCompositeRenderer(osg::RenderInfo& info, const osg::Drawable& renderer);
        void watchCpuCopy(osg::Camera* cam, const PassTarget& t, unsigned frameNumber);
        // OT3-963: MWRender::DistortionCallback's bin into its target (Tex_Distortion of this frame),
        // and which target the post chain may read this frame (scene_logic InnerTargetMark).
        void recordDistortionBin(
            osgUtil::RenderBin* bin, osg::RenderInfo& info, osgUtil::RenderLeaf*& previous, const osg::Texture* target);
        InnerTargetMark distortionMark;
        // OT3-984: TransparentDepthBinCallback's opaque depth copy (before the transparent bin `bin`
        // into `target`, this frame's Tex_OpaqueDepth), only when something drawn later samples it.
        void copyOpaqueDepth(osgUtil::RenderBin* bin, osg::RenderInfo& info, const osg::Texture* target);
        bool writeOpaqueDepth(osg::RenderInfo& info, const osg::Texture* target);
        AncestorFlagScan<osgUtil::StateGraph> opaqueDepthScan;
    };

    Recorder gRecorder;
    const osg::State* gDrawnState = nullptr; // OT3-2587: of the newest frame
    OmwWgpu::GenBridge::DrawCheck gDrawCheck = nullptr; // OT3-2587: ?wgen=check, else null
    std::uint64_t gKeepFrame = 0; // OT3-1029 (round 11): moved at each scene frame start (Recorder::ensureFrame)
    // and the serial of the kept draws' StateSet memos: moved at each frame start and each camera's pass (a
    // camera culled after another drew may have changed a StateSet in its cull: OpenMW's cull callbacks)
    std::uint64_t gKeepSerial = 0;

    // ---- OT3-983 (b7c67860 follow-up): OSG's state calls into the quiet hidden context -----------
    // While the hidden GL context is quiet (wg_glquiet.cpp, omw::wg::hiddenGlQuiet), the uniform,
    // program, VAO and blend entry points of the context's osg::GLExtensions point at no-ops
    // (wg_glquiet.hpp QuietExtensions): OSG still keeps every bit of its bookkeeping (the bridge
    // reads State::getLastApplied* and PerContextProgram's last-applied uniform list), but ~4 WebGL
    // calls a draw no longer leave wasm. Checked at every frame start and every swap, so a loss
    // (loud again) restores them even when nothing is recorded any more.
    omw::wg::glquiet::QuietExtensions<osg::GLExtensions> gQuietExtensions;

    // Finding 826 (OT3-2219): a program the bake holds is neither compiled nor linked in the hidden context
    // (wg_gllink.hpp): both wait for the driver's compiler on the main thread, about 25 times in the first
    // world frame. ?wgrealgl=1 / __omwWgpuRealGl = true: compiled as before, to compare.
    omw::wg::gllink::Programs<osg::GLExtensions> gPrograms;

    void quietPrograms(osg::GLExtensions& ext, bool quiet)
    {
        static const bool real = EM_ASM_INT({
            var m = /[?&]wgrealgl=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
            return m ? (m[1] === "1" ? 1 : 0) : globalThis.__omwWgpuRealGl === true ? 1 : 0;
        });
        if (real)
            return;
        if (quiet
            && gPrograms.install(ext, [](const std::string& glsl, std::vector<omw::wg::gllink::Name>& out) {
                   return Scene::instance().bakedNames(glsl, out);
               }))
            std::printf("[gpu] hidden GL quiet: baked programs are not compiled in WebGL (?wgrealgl=1 compiles them)\n");
        gPrograms.quiet(quiet);
    }

    bool hiddenGlQuietNow()
    {
        return gQuietExtensions.quiet();
    }

    // OT3-1025: the value arrays of the State's builtin matrix uniforms, which OSG re-applies for
    // every draw (State::applyModelViewAndProjectionUniformsIfRequired): the quiet stubs do not count
    // their glUniform* calls (wg_glquiet.hpp gBuiltinUniformData). The arrays live as long as the
    // State (set() writes into them).
    void registerBuiltinUniforms(osg::State& state)
    {
        osg::Uniform* builtins[4] = { state.getModelViewMatrixUniform(), state.getModelViewProjectionMatrixUniform(),
            state.getNormalMatrixUniform(), state.getProjectionMatrixUniform() };
        for (int i = 0; i < 4; ++i)
        {
            const osg::FloatArray* f = builtins[i] ? builtins[i]->getFloatArray() : nullptr;
            const void* data = f && !f->empty() ? static_cast<const void*>(&f->front()) : nullptr;
            if (omw::wg::glquiet::gBuiltinUniformData[i] != data)
            {
                omw::wg::glquiet::gBuiltinUniformData[i] = data;
                ++omw::wg::glquiet::gUniformApplies; // counted against other arrays until now
            }
        }
    }

    void syncGlQuiet(osg::State* state)
    {
        const bool quiet = omw::wg::hiddenGlQuiet();
        if (state)
            registerBuiltinUniforms(*state);
        if (!state || quiet == gQuietExtensions.quiet())
            return;
        osg::GLExtensions* ext = osg::GLExtensions::Get(state->getContextID(), false);
        if (!ext)
            return;
        quietPrograms(*ext, quiet); // before silence(): what it saves for a loud context is this glUseProgram
        if (quiet)
        {
            gQuietExtensions.silence(*ext);
            std::printf("[gpu] hidden GL quiet: OSG state calls (uniforms, program, vertex arrays, modes, blend/depth/"
                        "cull/mask) no longer reach WebGL\n");
            // OT3-983 (5e0d6f72 follow-up): texture binds wait until a call reads them (wg_glquiet.hpp
            // LazyTextureBinds), once State's active-unit switch goes through the deferring function
            // too (here, between frames: nothing of OSG's is half applied).
            if (StateAccess::routeActiveTexture(*state, omw::wg::lazyActiveTexture()))
                omw::wg::startLazyTextureBinds();
        }
        else
        {
            gQuietExtensions.restore(*ext);
            std::printf("[gpu] hidden GL loud: OSG state calls reach WebGL again\n");
        }
    }

    // ---- OT3-2583: what a frame's draws are, by pass and kind (gen/wg_count.hpp). ?wgcount=1 only -----------
    omw::wg::count::Table gCount;
    bool gCounting = false; // set once from the address (EndFrameSwap), and by setCounting on a running page

    bool counting()
    {
        return gCounting;
    }

    const omw::wg::count::Masks& countMasks()
    {
        using namespace MWRender;
        static const omw::wg::count::Masks masks{ Mask_Actor | Mask_Player | Mask_FirstPerson, Mask_Object, Mask_Static,
            Mask_Terrain, Mask_Groundcover, Mask_ParticleSystem | Mask_WeatherParticles, Mask_Effect,
            Mask_Sky | Mask_Sun, Mask_Water | Mask_SimpleWater, Mask_GUI };
        return masks;
    }

    // The kind of the drawable at the end of `path`, as it is culled.
    omw::wg::count::Kind countKind(const osg::NodePath& path)
    {
        omw::wg::count::KindWalk walk(countMasks());
        for (const osg::Node* node : path) // ObjectPaging gives a chunk of the active grid a light list callback
            walk.step(node->getNodeMask(), [node] { return node->getCullCallback() != nullptr; });
        return walk.kind();
    }

    omw::wg::count::Pass countPass(const osg::Camera* camera)
    {
        using namespace omw::wg::count;
        const Pass pass = camera ? passOf(camera->getName()) : Pass::Other;
        return pass == Pass::Shadow0 ? gCount.shadowPass(camera, 2.0 / std::abs(camera->getProjectionMatrix()(0, 0))) : pass;
    }

    // A leaf about to be drawn.
    omw::wg::count::Cell& countLeaf(
        osg::RenderInfo& info, const osgUtil::RenderLeaf& leaf, omw::wg::count::Kind kind)
    {
        using namespace omw::wg::count;
        // The innermost StateSet that says so. An OVERRIDE from outside is not looked at: only the shadow pass has one.
        int blend = -1, cutout = -1;
        for (const osgUtil::StateGraph* g = leaf._parent; g && (blend < 0 || cutout < 0); g = g->_parent)
        {
            const osg::StateSet* set = g->getStateSet();
            if (!set)
                continue;
            if (blend < 0)
                if (const auto mode = set->getMode(GL_BLEND); mode != osg::StateAttribute::INHERIT)
                    blend = (mode & osg::StateAttribute::ON) ? 1 : 0;
            if (cutout < 0)
                if (const auto* test
                    = dynamic_cast<const osg::AlphaFunc*>(set->getAttribute(osg::StateAttribute::ALPHAFUNC)))
                    cutout = test->getFunction() != osg::AlphaFunc::ALWAYS ? 1 : 0;
        }
        Cell& cell = gCount.at(countPass(info.getCurrentCamera()), kind,
            blend == 1 ? Surface::Blended : cutout == 1 ? Surface::Cutout : Surface::Solid);
        ++cell.leaves;
        if (const osg::Geometry* geometry = leaf._drawable ? leaf._drawable->asGeometry() : nullptr)
        {
            for (const auto& set : geometry->getPrimitiveSetList())
                cell.triangles += trianglesOf(set->getMode(), set->getNumIndices())
                    * static_cast<std::uint64_t>(std::max(1, set->getNumInstances()));
        }
        else
            ++cell.untold;
        return cell;
    }

    void countFrame()
    {
        const double now = emscripten_get_now();
        if (!gCount.frame(now))
            return;
        const std::string json = gCount.json();
        EM_ASM({ globalThis.__omwWgCount = JSON.parse(UTF8ToString($0)); }, json.c_str());
        gCount.restart(now);
    }

    class EndFrameSwap : public osg::GraphicsContext::SwapCallback
    {
    public:
        explicit EndFrameSwap(osg::GraphicsContext::SwapCallback* previous)
            : mPrevious(previous)
        {
            if (EM_ASM_INT({
                    return typeof location !== "undefined" && /[?&]wgcount=1(&|#|$)/.test(location.search) ? 1 : 0;
                }) != 0)
                gCounting = true;
        }

        void swapBuffersImplementation(osg::GraphicsContext* gc) override
        {
            // Every camera of the frame has drawn: submit, so the browser presents this task.
            gRecorder.endFrame();
            syncGlQuiet(gc->getState()); // OT3-983: also when nothing records (a loss: loud again)
            if (mPrevious.valid())
                mPrevious->swapBuffersImplementation(gc);
            else
                gc->swapBuffersImplementation();
        }

    private:
        osg::ref_ptr<osg::GraphicsContext::SwapCallback> mPrevious;
    };

    bool Recorder::ensureFrame(osg::RenderInfo& info)
    {
        Scene& scene = Scene::instance();
        osg::State& state = *info.getState();
        const unsigned f = state.getFrameStamp() ? state.getFrameStamp()->getFrameNumber() : 0;
        if (!swapHooked && state.getGraphicsContext())
        {
            osg::GraphicsContext* gc = state.getGraphicsContext();
            gc->setSwapCallback(new EndFrameSwap(gc->getSwapCallback()));
            swapHooked = true;
        }
        if (f != frame || (!scene.inFrame() && !frameFailed))
        {
            syncGlQuiet(&state); // OT3-983: at the frame's first recorded draw (and at every swap)
            // OT3-983 (5e0d6f72 follow-up): the State stack memos start over every frame, and the
            // program link counter (the per-program uniform slots' epoch) is installed once.
            StateReads::of(state).reset();
            if (!gLinkCounter.installed())
                if (osg::GLExtensions* ext = osg::GLExtensions::Get(state.getContextID(), false))
                    if (gLinkCounter.install(*ext))
                        std::printf("[gpu] uniform asks: per-program slots on (program links counted)\n");
            // A frame whose swap never came (no context swap on this path) ends here.
            endFrame();
            frame = f;
            ++gKeepFrame; // OT3-1029 (round 11): the kept draws' per-frame memos start over
            sweepKeptDraws(); // OT3-1875 (before the blocks they share)
            sweepSharedBlocks(); // OT3-1029 (round 13)
            startGraphChurn(); // OT3-2413
            gDrawnState = &state; // OT3-2587
            if (counting())
                countFrame(); // OT3-2583
            ++gKeepSerial;
            applyOcclusionResults(); // WG7: finished readbacks, for the next cull's getVisibleRatio
            frameFailed = !scene.beginFrame(f); // no surface this frame: skip its draws, retry next
            preGuiDone = false;
            gOpaqueDepth = OpaqueDepthRedirect(); // OT3-984: a copy never spans scene frames
        }
        return !frameFailed;
    }

    // ---- WG12 (OT3-254): the global map's cpuCopy ------------------------------------------------
    // globalmap.cpp requestOverlayTextureUpdate(cpuCopy): an overlay camera with the overlay texture
    // AND an osg::Image on COLOR_BUFFER. On GL, RenderStage renders into the texture and then
    // glReadPixels the viewport into the image; copyResult copies the image into mOverlayImage (the
    // overlay a save writes) two update traversals after the camera drew. On WebGPU the GL FBO holds
    // nothing (OT3-920): the image is filled from a readback of the overlay texture at the end of
    // the camera's pass, OSG's own read of it is skipped (claimDestination), and the camera's update
    // callback (the one that calls copyResult) is held until the read has landed.
    struct CpuCopyRead
    {
        osg::observer_ptr<osg::Camera> camera;
        osg::ref_ptr<osg::Image> image;
        const void* claimed = nullptr; // the image buffer glReadPixels leaves alone
        omw::wg::readback::RttReadState state = omw::wg::readback::RttReadState::Requested;
        std::uint64_t requestFrame = 0;
    };
    std::map<std::uint64_t, CpuCopyRead> gCpuCopies; // by id (the readback callback's user value)
    std::map<const osg::Camera*, std::uint64_t> gCpuCopyByCamera;
    std::uint64_t gNextCpuCopy = 1;

    void onCpuCopyRead(void* user, const std::uint8_t* pixels, int w, int h, int channels, bool ok)
    {
        const auto it = gCpuCopies.find(static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(user)));
        if (it == gCpuCopies.end())
            return; // the camera went away meanwhile
        CpuCopyRead& r = it->second;
        r.state = ok ? omw::wg::readback::RttReadState::Landed : omw::wg::readback::RttReadState::Failed;
        if (!ok || !pixels || !r.image.valid() || !r.image->data())
        {
            logOnce("cpucopy:failed", "[gpu] global map overlay readback failed: the saved overlay keeps what it had");
            return;
        }
        osg::Image& img = *r.image;
        omw::wg::readback::copyIntoImage(pixels, w, h, channels, img.data(), img.s(), img.t(), img.getRowStepInBytes());
        img.dirty();
        logOnce("cpucopy:ok", "[gpu] global map overlay read back from WebGPU (cpuCopy)");
    }

    // Holds the overlay camera's update callback (CameraUpdateGlobalCallback -> copyResult) while the
    // readback is in flight (readback::holdForRtt), then runs it as before.
    class HoldForCpuCopy : public osg::Callback
    {
    public:
        HoldForCpuCopy(osg::Callback* original, std::uint64_t id)
            : mOriginal(original)
            , mId(id)
        {
        }

        bool run(osg::Object* object, osg::Object* data) override
        {
            const auto it = gCpuCopies.find(mId);
            auto* nv = dynamic_cast<osg::NodeVisitor*>(data);
            const std::uint64_t now = nv && nv->getFrameStamp() ? nv->getFrameStamp()->getFrameNumber() : 0;
            if (it != gCpuCopies.end() && omw::wg::readback::holdForRtt(it->second.state, it->second.requestFrame, now))
                return true; // the camera was drawn already; copyResult waits for the pixels
            if (it != gCpuCopies.end() && it->second.state == omw::wg::readback::RttReadState::Requested)
                logOnce("cpucopy:timeout", "[gpu] global map overlay readback still pending after "
                    + std::to_string(omw::wg::readback::kRttHoldMaxFrames) + " frames: copyResult released");
            return mOriginal.valid() ? mOriginal->run(object, data) : traverse(object, data);
        }

    private:
        osg::ref_ptr<osg::Callback> mOriginal;
        std::uint64_t mId;
    };

    // Entries whose camera is gone (globalmap.cpp removes it after copyResult): unclaim the image.
    void sweepCpuCopies()
    {
        for (auto it = gCpuCopies.begin(); it != gCpuCopies.end();)
        {
            if (it->second.camera.valid())
            {
                ++it;
                continue;
            }
            omw::wg::readback::releaseDestination(it->second.claimed);
            for (auto c = gCpuCopyByCamera.begin(); c != gCpuCopyByCamera.end();)
                c = c->second == it->first ? gCpuCopyByCamera.erase(c) : std::next(c);
            it = gCpuCopies.erase(it);
        }
    }

    void Recorder::watchCpuCopy(osg::Camera* cam, const PassTarget& t, unsigned frameNumber)
    {
        if (!cam || t.surface || t.color.empty())
            return;
        const auto& atts = cam->getBufferAttachmentMap();
        const auto att = atts.find(osg::Camera::COLOR_BUFFER);
        if (att == atts.end() || !att->second._image.valid() || !att->second._texture.valid())
            return;
        const TextureSource* src = textureSource(att->second._texture.get());
        if (!src || t.viewport[2] <= 0 || t.viewport[3] <= 0)
            return;
        Scene& scene = Scene::instance();
        const auto known = gCpuCopyByCamera.find(cam);
        const auto entry = known != gCpuCopyByCamera.end() ? gCpuCopies.find(known->second) : gCpuCopies.end();
        if (entry != gCpuCopies.end() && entry->second.camera.get() == cam)
        {
            // Drawn again (held, or GL's two extra frames): the read is queued or done; if it is still
            // queued (every readback slot was busy), this pass's end encodes it.
            scene.readAfterPass(src);
            return;
        }
        sweepCpuCopies();
        osg::Image* image = att->second._image.get();
        // Allocate the image as RenderStage's readPixels will (same size: it keeps the buffer), so
        // its buffer can be claimed before OSG's FBO read and the readback lands in it.
        const GLenum fmt = image->getPixelFormat() ? image->getPixelFormat() : GL_RGBA;
        const GLenum type = image->getDataType() ? image->getDataType() : GL_UNSIGNED_BYTE;
        if (fmt != GL_RGBA || type != GL_UNSIGNED_BYTE)
        {
            logOnce("cpucopy:fmt", "[gpu] global map cpuCopy image not RGBA8: left to GL");
            return;
        }
        if (!image->data() || image->s() != t.viewport[2] || image->t() != t.viewport[3])
        {
            image->allocateImage(t.viewport[2], t.viewport[3], 1, fmt, type, 1);
            std::memset(image->data(), 0, image->getTotalSizeInBytes());
        }
        const std::uint64_t id = gNextCpuCopy++;
        CpuCopyRead& r = gCpuCopies[id];
        r.camera = cam;
        r.image = image;
        r.claimed = image->data();
        r.requestFrame = frameNumber;
        gCpuCopyByCamera[cam] = id;
        omw::wg::readback::claimDestination(r.claimed);
        if (!omw::wg::readback::requestTexture(src->id, t.viewport[0], t.viewport[1], t.viewport[2], t.viewport[3], 4,
                onCpuCopyRead, reinterpret_cast<void*>(static_cast<std::uintptr_t>(id))))
        {
            r.state = omw::wg::readback::RttReadState::Failed;
            return;
        }
        if (osg::Callback* update = cam->getUpdateCallback())
            cam->setUpdateCallback(new HoldForCpuCopy(update, id));
        scene.readAfterPass(src);
    }

    bool Recorder::ensureFrameAndPass(osg::RenderInfo& info)
    {
        if (!ensureFrame(info))
        {
            oneShots.lost(info.getCurrentCamera());
            return false;
        }
        Scene& scene = Scene::instance();
        osg::State& state = *info.getState();
        osg::Camera* cam = info.getCurrentCamera();
        if (cam != camera || !passOpen)
        {
            const PassTarget t = targetFor(cam, state, &info);
            openRttReport(cam, t);
            // OT3-2084
            oneShots.begin(cam, scene.waitingDraws(), t.surface || t.color.empty() ? nullptr : t.color.front()->id);
            if (cam)
                observer().watch(cam);
            if (!beginPostScene(cam, state, t)) // WG10: the scene camera renders into the post targets
            {
                scene.beginPass(t);
                conv = passConvention(t);
                watchCpuCopy(cam, t, frame);
            }
            camera = cam;
            passOpen = true;
            ++passesOpened;
            ++gKeepSerial; // OT3-1029 (round 11)
        }
        return true;
    }

    // OT3-983: the shader records of each GL program object. osg::Program::getPCP picks one
    // PerContextProgram per define string (Program.cpp), so a PCP fixes the define string of each
    // of its shaders: shaderInfo's per-draw work (for a shader that imports StateSet defines, i.e.
    // objects.frag on every object draw: pushing the leaf's define list, building the define
    // string, popping it, then a string-keyed variant lookup) is done once per PCP and shader pair.
    // Checked each draw against the program's current shaders (removeShader keeps the PCP) and the
    // PCP's own define string (a PCP released and another allocated at its address), and dropped
    // with either shader (a new shader at a freed address must not find the old record).
    struct ProgramShaders
    {
        const osg::Shader* vs = nullptr;
        const osg::Shader* fs = nullptr;
        std::string defines; // PerContextProgram::getDefineString() when recorded
        const ShaderInfo* vsInfo = nullptr;
        const ShaderInfo* fsInfo = nullptr;

        bool matches(const osg::Program::PerContextProgram& pcp, const osg::Shader* v, const osg::Shader* f) const
        {
            return vs == v && fs == f && defines == pcp.getDefineString();
        }
    };
    std::unordered_map<const osg::Program::PerContextProgram*, ProgramShaders> gProgramShaders;
    // The previous draw's entry (a run of one material skips the hash lookup too); unordered_map
    // nodes do not move, so the pointer stays valid until that entry is erased.
    const osg::Program::PerContextProgram* gLastPcp = nullptr;
    const ProgramShaders* gLastShaders = nullptr;

    void forgetProgramShaders(const void* shader)
    {
        for (auto it = gProgramShaders.begin(); it != gProgramShaders.end();)
            it = it->second.vs == shader || it->second.fs == shader ? gProgramShaders.erase(it) : std::next(it);
        gLastPcp = nullptr;
        gLastShaders = nullptr;
    }

    // The applied program's vertex and fragment shaders, as module sources; false without both.
    bool programSources(osg::State& state, DrawSource& d)
    {
        const osg::Program::PerContextProgram* pcp = state.getLastAppliedProgramObject();
        const osg::Program* program = pcp ? pcp->getProgram() : nullptr;
        if (!program)
            return false; // no fixed function on WebGPU (nor on WebGL2)
        const osg::Shader* vs = nullptr;
        const osg::Shader* fs = nullptr;
        for (unsigned i = 0; i < program->getNumShaders(); ++i)
        {
            const osg::Shader* sh = program->getShader(i);
            if (sh && sh->getType() == osg::Shader::VERTEX)
                vs = sh;
            else if (sh && sh->getType() == osg::Shader::FRAGMENT)
                fs = sh;
        }
        if (!vs || !fs)
            return false;
        const ProgramShaders* known = nullptr;
        if (gLastPcp == pcp && gLastShaders && gLastShaders->matches(*pcp, vs, fs))
            known = gLastShaders;
        else
        {
            ProgramShaders& p = gProgramShaders[pcp];
            if (!p.matches(*pcp, vs, fs))
            {
                p.vs = vs;
                p.fs = fs;
                p.defines = pcp->getDefineString();
                p.vsInfo = &shaderInfo(vs, state);
                p.fsInfo = &shaderInfo(fs, state);
            }
            known = &p;
            gLastPcp = pcp;
            gLastShaders = known;
        }
        d.vertex = shaderSource(*known->vsInfo, vs);
        d.fragment = shaderSource(*known->fsInfo, fs);
        return true;
    }

    // ---- OT3-1029 (round 11): draws kept from an earlier frame (wg_keep.hpp) ------------------------------
    // Per drawable (its RecorderCallback) and per (leaf StateGraph, camera): the record of its last full
    // draw, the bridge's half (what the draw read: wg_keep.hpp Record) and the scene's (what it resolved:
    // OmwWgpu::KeptDraw). The WebGPU leaf checks it before applying anything (WgRenderLeaf::render,
    // keepDraw) and, when it holds, the scene draws it again with only the matrices computed.
    // OT3-1029 (round 13): a frame or light-list block kept draws share (wg_keep.hpp Shared, the scene's
    // KeptShared), keyed by its layout and the StateSets its sources resolve at (gSharedBlocks); every record
    // that joined it holds it (KeepSlot::shared). `pins`: the StateSets (and their uniforms) of its levels as
    // last synced. It follows its StateSets when they are others (a light list: OpenMW's are new
    // StateSets every frame, one per set of lights, so every draw of that list follows it to the same new one).
    // A block already read in this pass that a record finds on other StateSets is one two lists pull apart (a
    // kept slot drawn by another instance of its drawable): that record moves to the block of its own sets
    // (rejoinShared) instead of moving it.
    struct SharedEntry
    {
        omw::wg::keep::Shared keep;
        OmwWgpu::KeptShared scene;
        std::uint64_t key = 0;
        // OT3-3491: whether it holds the remapped projection, and the pass convention that was remapped for.
        bool projects = false;
        double convention = 0;
        std::array<std::vector<osg::ref_ptr<const osg::Referenced>>, omw::wg::keep::kMaxDepth> pins;
    };
    std::unordered_map<std::uint64_t, std::vector<std::shared_ptr<SharedEntry>>> gSharedBlocks;
    std::size_t gSharedCount = 0;

        struct KeepSlot
    {
        // Its key's chain structure (RecorderCallback::keepSlot: with the camera and the order of the
        // drawable's leaves with that key in the frame). Not the StateGraph: a StateGraph is another one
        // whenever a StateSet of the chain is (a light list).
        std::uint64_t structure = 0;
        // Every object the record compares by address, held (wg_keep.hpp check): per level its StateSet,
        // attributes, texture attributes and uniforms, and the geometry's arrays and primitive sets.
        std::array<std::vector<osg::ref_ptr<const osg::Referenced>>, omw::wg::keep::kMaxDepth> pins;
        std::vector<osg::ref_ptr<const osg::Referenced>> geometryPins;
        omw::wg::keep::Record record;
        OmwWgpu::KeptDraw scene;
        omw::wg::keep::Backoff backoff;
        omw::wg::perf::Unkept why = omw::wg::perf::Unkept::New; // OT3-2277: why it has no record that holds
        bool zeroToOne = false; // the GL clip control the draw's projection was remapped with
        std::vector<std::shared_ptr<SharedEntry>> shared; // OT3-1029 (round 13): the blocks its record shares
    };
    // The record the leaf being drawn in full wants made (recordGeometry), for its drawable.
    struct KeepAsk
    {
        KeepSlot* slot = nullptr;
        const osg::Drawable* drawable = nullptr;
        const osgUtil::StateGraph* graph = nullptr;
    } gKeepAsk;
    int gKeepMode = -1; // -1 unread, 0 off, 1 on
    std::vector<std::uint32_t> gKeepChanged;

    int keepMode()
    {
        if (gKeepMode < 0)
        {
            const int url = EM_ASM_INT({
                var m = /[?&]wgkeep=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
                return m ? (m[1] === "1" ? 1 : 0) : -1;
            });
            const int flag = EM_ASM_INT({
                var b = globalThis.__omwWgpuKeep;
                return b === true ? 1 : b === false ? 0 : -1;
            });
            gKeepMode = omw::wg::keep::keepWanted(url, flag) ? 1 : 0;
            std::printf("[gpu] kept draws: %s\n",
                gKeepMode ? "on (an unchanged leaf's draw is drawn again from its record; ?wgkeep=0 for every draw in full)"
                          : "off (?wgkeep=0 or __omwWgpuKeep = false)");
        }
        return gKeepMode;
    }

    // What a draw reads of an attribute beyond its identity: the values glStateOf, the clip control,
    // the attribute divisor and the program's shaders are taken from (each can change in place).
    std::uint64_t attributeContent(const osg::StateAttribute* a)
    {
        using omw::wg::keep::mix;
        if (!a)
            return 0;
        using SA = osg::StateAttribute;
        auto bits = [](float f) {
            std::uint32_t u;
            std::memcpy(&u, &f, 4);
            return static_cast<std::uint64_t>(u);
        };
        auto dbits = [](double d) {
            std::uint64_t u;
            std::memcpy(&u, &d, 8);
            return u;
        };
        std::uint64_t h = 0x5a;
        switch (a->getType())
        {
            case SA::BLENDFUNC:
                if (const auto* bf = gCasts.blendFunc.cast(a))
                    h = mix(mix(mix(mix(h, bf->getSourceRGB()), bf->getDestinationRGB()), bf->getSourceAlpha()),
                        bf->getDestinationAlpha());
                break;
            case SA::BLENDEQUATION:
                if (const auto* be = gCasts.blendEquation.cast(a))
                    h = mix(mix(h, be->getEquationRGB()), be->getEquationAlpha());
                break;
            case SA::DEPTH:
                if (const auto* d = gCasts.depth.cast(a))
                    h = mix(mix(mix(mix(h, d->getFunction()), d->getWriteMask() ? 1 : 0), dbits(d->getZNear())),
                        dbits(d->getZFar()));
                break;
            case SA::CULLFACE:
                if (const auto* c = gCasts.cullFace.cast(a))
                    h = mix(h, c->getMode());
                break;
            case SA::FRONTFACE:
                if (const auto* f = gCasts.frontFace.cast(a))
                    h = mix(h, f->getMode());
                break;
            case SA::COLORMASK:
                if (const auto* m = gCasts.colorMask.cast(a))
                    h = mix(h, (m->getRedMask() ? 1 : 0) | (m->getGreenMask() ? 2 : 0) | (m->getBlueMask() ? 4 : 0)
                            | (m->getAlphaMask() ? 8 : 0));
                break;
            case SA::POLYGONOFFSET:
                if (const auto* p = gCasts.polygonOffset.cast(a))
                    h = mix(mix(h, bits(p->getFactor())), bits(p->getUnits()));
                break;
            case SA::CLIPCONTROL:
                if (const auto* cc = gCasts.clipControl.cast(a))
                    h = mix(mix(h, cc->getOrigin()), cc->getDepthMode());
                break;
            case SA::VERTEX_ATTRIB_DIVISOR:
                if (const auto* v = gCasts.divisor.cast(a))
                    h = mix(mix(h, v->getIndex()), v->getDivisor());
                break;
            case SA::PROGRAM:
                if (const auto* prog = dynamic_cast<const osg::Program*>(a))
                {
                    h = mix(h, prog->getNumShaders());
                    for (unsigned i = 0; i < prog->getNumShaders(); ++i)
                        h = omw::wg::keep::mixPtr(h, prog->getShader(i));
                }
                break;
            default:
                break;
        }
        return h;
    }

    // This pass's StateSet hashes and StateGraph chains (the StateSets do not change while a camera draws:
    // OpenMW's updaters run in the update and cull traversals; gKeepSerial moves with each camera's pass).
    // Each StateGraph's chain is its parent's one level deeper (wg_keep.hpp extendChain), so a level is
    // hashed once a pass however many leaves are under it. Both memos are flat tables stamped by serial
    // (wg_keep.hpp SerialMemo): nothing allocated or freed per StateGraph or StateSet (OpenMW's light lists
    // are new StateSets, under new StateGraphs, every frame).
    struct KeepFrameMemo
    {
        omw::wg::keep::SerialMemo<omw::wg::keep::SetHash, 16384> sets;
        omw::wg::keep::SerialMemo<omw::wg::keep::Chain, 16384> graphs;
        const osgUtil::StateGraph* lastGraph = nullptr;
        const omw::wg::keep::Chain* lastChain = nullptr;
        std::uint64_t serial = ~0ull;
        omw::wg::keep::Chain scratch; // a chain past the memo's capacity (its levels' memos may be lost)
        void start(std::uint64_t s)
        {
            if (serial == s)
                return;
            serial = s;
            lastGraph = nullptr;
            lastChain = nullptr;
        }
    } gKeepMemo;

    omw::wg::keep::GraphChurn gGraphChurn; // OT3-2413
    void startGraphChurn()
    {
        gGraphChurn.start(gKeepFrame);
        omw::wg::perf::gGraphNodes = gGraphChurn.nodes();
        omw::wg::perf::gGraphMade = gGraphChurn.made();
    }

    omw::wg::keep::SetHash keepSetHash(const osg::StateSet& ss)
    {
        bool fresh = false;
        omw::wg::keep::SetHash* h = gKeepMemo.sets.find(&ss, gKeepMemo.serial, fresh);
        if (!h)
            return omw::wg::keep::hashSet(ss, osg::StateAttribute::TEXTURE, attributeContent);
        if (fresh)
            *h = omw::wg::keep::hashSet(ss, osg::StateAttribute::TEXTURE, attributeContent);
        return *h;
    }

    const omw::wg::keep::Chain& keepGraphChain(const osgUtil::StateGraph* sg)
    {
        bool fresh = false;
        omw::wg::keep::Chain* m = gKeepMemo.graphs.find(sg, gKeepMemo.serial, fresh);
        if (m && !fresh)
            return *m;
        omw::wg::keep::Chain built;
        const omw::wg::keep::Chain* parent = sg->_parent ? &keepGraphChain(sg->_parent) : nullptr;
        if (parent == &gKeepMemo.scratch)
        {
            built = *parent; // (the scratch is about to be this level's)
            parent = &built;
        }
        omw::wg::keep::Chain& out = m ? *m : gKeepMemo.scratch;
        const osg::StateSet* ss = const_cast<osgUtil::StateGraph*>(sg)->getStateSet();
        omw::wg::keep::extendChain(parent, ss, ss ? keepSetHash(*ss) : omw::wg::keep::SetHash(),
            osg::StateAttribute::TEXTURE, osg::StateAttribute::OVERRIDE, osg::StateAttribute::PROTECTED, out);
        if (!parent) // AutoDepth mirrors every depth function under the engine's reverse-Z (glStateOf)
            out.structure = omw::wg::keep::mix(out.structure, SceneUtil::AutoDepth::isReversed() ? 1 : 2);
        if (gGraphChurn.collecting() && !out.overflow) // OT3-2413
            gGraphChurn.add(out.sets.data(), out.depth);
        return out;
    }

    const omw::wg::keep::Chain& keepChain(const osgUtil::StateGraph* rg)
    {
        gKeepMemo.start(gKeepSerial);
        if (gKeepMemo.lastGraph == rg && gKeepMemo.lastChain)
            return *gKeepMemo.lastChain;
        const omw::wg::keep::Chain& c = keepGraphChain(rg);
        gKeepMemo.lastGraph = rg;
        gKeepMemo.lastChain = &c == &gKeepMemo.scratch ? nullptr : &c;
        return c;
    }

    // The drawable's arrays and primitive sets as fillGeometry and addPrimitives read them (each array's
    // identity, modified count, size and binding; each set's identity, modified count, mode, instances
    // and range): another stamp is another geometry for the scene (an animated, skinned or morphed
    // mesh's output arrays are dirtied every frame they move).
    std::uint64_t geometryStamp(const osg::Geometry& g)
    {
        using omw::wg::keep::mix;
        std::uint64_t h = 0x9e01;
        auto array = [&](const osg::Array* a) {
            if (!a)
            {
                h = mix(h, 0);
                return;
            }
            h = omw::wg::keep::mixPtr(h, a);
            h = mix(mix(mix(h, a->getModifiedCount()), a->getNumElements()), static_cast<std::uint64_t>(a->getBinding()));
        };
        array(g.getVertexArray());
        array(g.getNormalArray());
        array(g.getColorArray());
        array(g.getSecondaryColorArray());
        array(g.getFogCoordArray());
        h = mix(h, g.getNumTexCoordArrays());
        for (unsigned i = 0; i < g.getNumTexCoordArrays(); ++i)
            array(g.getTexCoordArray(i));
        h = mix(h, g.getNumVertexAttribArrays());
        for (unsigned i = 0; i < g.getNumVertexAttribArrays(); ++i)
            array(g.getVertexAttribArray(i));
        for (const auto& ps : g.getPrimitiveSetList())
        {
            const osg::PrimitiveSet* p = ps.get();
            h = omw::wg::keep::mixPtr(h, p);
            if (!p)
                continue;
            h = mix(mix(mix(h, p->getModifiedCount()), p->getMode()), static_cast<std::uint64_t>(p->getNumInstances()));
            switch (p->getType())
            {
                case osg::PrimitiveSet::DrawArraysPrimitiveType:
                {
                    const auto* da = static_cast<const osg::DrawArrays*>(p);
                    h = mix(mix(h, static_cast<std::uint64_t>(da->getFirst())), static_cast<std::uint64_t>(da->getCount()));
                    break;
                }
                case osg::PrimitiveSet::DrawArrayLengthsPrimitiveType:
                {
                    const auto* dl = static_cast<const osg::DrawArrayLengths*>(p);
                    h = mix(mix(h, static_cast<std::uint64_t>(dl->getFirst())), dl->size());
                    for (const auto len : *dl)
                        h = mix(h, static_cast<std::uint64_t>(len));
                    break;
                }
                case osg::PrimitiveSet::DrawElementsUBytePrimitiveType:
                case osg::PrimitiveSet::DrawElementsUShortPrimitiveType:
                case osg::PrimitiveSet::DrawElementsUIntPrimitiveType:
                    h = mix(h, const_cast<osg::PrimitiveSet*>(p)->getNumIndices());
                    break;
                default:
                    h = mix(h, 0xbad);
                    break;
            }
        }
        return h;
    }

    // A bin with a StateSet of its own inserts it into OSG's stack under the leaf's chain: a leaf drawn in
    // one is never kept (the distortion bin's). OT3-2250: unless it holds nothing: OSG gives its back-to-front
    // bin one for the fixed-function alpha test, empty in this build, so no transparent draw was ever kept.
    bool keepableBins(osg::RenderInfo& info)
    {
        for (const osgUtil::RenderBin* bin : info.getRenderBinStack())
            if (const osg::StateSet* ss = bin ? bin->getStateSet() : nullptr)
                if (!omw::wg::keep::holdsNothing(*ss))
                    return false;
        return true;
    }

    // OT3-1029 (round 11): what a record compares by address, held (KeepSlot::pins).
    void pinSet(std::vector<osg::ref_ptr<const osg::Referenced>>& pins, const osg::StateSet* ss)
    {
        pins.clear();
        if (!ss)
            return;
        pins.emplace_back(ss);
        for (const auto& [key, entry] : ss->getAttributeList())
            pins.emplace_back(entry.first.get());
        for (const auto& list : ss->getTextureAttributeList())
            for (const auto& [key, entry] : list)
                pins.emplace_back(entry.first.get());
        for (const auto& [name, entry] : ss->getUniformList())
            pins.emplace_back(entry.first.get());
    }
    void pinLevel(KeepSlot& slot, std::uint32_t l, const osg::StateSet* ss)
    {
        pinSet(slot.pins[l], ss);
    }
    void pinGeometry(KeepSlot& slot, const osg::Geometry& g)
    {
        auto& pins = slot.geometryPins;
        pins.clear();
        auto array = [&](const osg::Array* a) {
            if (a)
                pins.emplace_back(a);
        };
        array(g.getVertexArray());
        array(g.getNormalArray());
        array(g.getColorArray());
        array(g.getSecondaryColorArray());
        array(g.getFogCoordArray());
        for (unsigned i = 0; i < g.getNumTexCoordArrays(); ++i)
            array(g.getTexCoordArray(i));
        for (unsigned i = 0; i < g.getNumVertexAttribArrays(); ++i)
            array(g.getVertexAttribArray(i));
        for (const auto& ps : g.getPrimitiveSetList())
            if (ps.valid())
                pins.emplace_back(ps.get());
    }

    // After the full draw of a leaf the scene recorded (KeptDraw valid): the bridge's half. Each uniform the
    // draw's blocks and sampler units read must be the one the leaf's own chain answers its name with (a
    // value an earlier draw left in the program, which GL reads, depends on the draw order: not kept); its
    // level, object and modified count are kept, and the program's last-applied node for it (the replay).
    // Each texture unit read: the texture at its top. Then the geometry's stamp, the link epoch.
    void shareKeptBlocks(KeepSlot& slot, const omw::wg::keep::Chain& chain, const StateInputs& inputs); // (round 13, below KeepOps)
    bool rejoinShared(
        KeepSlot& slot, omw::wg::keep::Shared& from, const omw::wg::keep::Chain& chain, const StateInputs& inputs);
    std::uint64_t sharedKey(std::uint32_t layoutId, std::uint64_t levels, const omw::wg::keep::Chain& chain);
    // OT3-3486: the names no level of a refused draw's state gives, each said once: "value=" in the line of
    // the draws not kept counts such draws, and the name is what leads to the state that leaves it out.
    void noteUnanswered(const std::string& name)
    {
        static std::vector<std::string> said;
        if (said.size() >= 32 || std::find(said.begin(), said.end(), name) != said.end())
            return;
        said.push_back(name);
        std::printf("[gpu] draws not kept: no value for %s in the draw's own state (an earlier draw's is read)\n", name.c_str());
    }
    void completeKeep(KeepSlot& slot, const osgUtil::StateGraph* graph, osg::State& state, const osg::Geometry& g,
        const StateInputs& inputs)
    {
        omw::wg::keep::Record& r = slot.record;
        flushKeepReplay(r); // (its sources are about to be another draw's)
        r.valid = false;
        r.sources.clear();
        r.textures.clear();
        r.shared.clear(); // (OT3-1029 round 13: the blocks it shared go with its sources)
        slot.shared.clear();
        using omw::wg::perf::Unkept;
        auto refused = [&](Unkept why) {
            slot.why = why; // OT3-2277
            slot.backoff.refused(gKeepFrame);
        };
        if (!slot.scene.valid)
            return refused(static_cast<Unkept>(slot.scene.refused));
        const omw::wg::keep::Chain& chain = keepChain(graph);
        const osg::Program::PerContextProgram* pcp = state.getLastAppliedProgramObject();
        if (chain.overflow || !pcp || !gLinkCounter.installed())
            return refused(chain.overflow ? Unkept::Depth : Unkept::State);
        const osg::StateSet* sets[omw::wg::keep::kMaxDepth];
        for (std::uint32_t l = 0; l < chain.depth; ++l)
            sets[l] = static_cast<const osg::StateSet*>(chain.sets[l]);
        const AppliedUniformList& applied = appliedListOf(pcp);
        r.sources.reserve(slot.scene.sources.size());
        for (std::uint32_t i = 0; i < slot.scene.sources.size(); ++i)
        {
            const OmwWgpu::KeptDraw::Source& ks = slot.scene.sources[i];
            omw::wg::keep::Source s;
            s.name.assign(ks.name.data(), ks.name.size());
            int level = -1;
            const osg::Uniform* top = static_cast<const osg::Uniform*>(omw::wg::keep::uniformTop(
                sets, chain.depth, s.name, osg::StateAttribute::OVERRIDE, osg::StateAttribute::PROTECTED, level));
            if (!top || level < 0)
            {
                noteUnanswered(s.name); // OT3-3486
                return refused(Unkept::Value);
            }
            const GLint location = pcp->getUniformLocation(top->getNameID());
            const auto entry = location >= 0 ? applied.find(static_cast<unsigned>(location)) : applied.end();
            if (ks.value.source)
            {
                if (ks.value.source != top || ks.value.version != top->getModifiedCount())
                    return refused(Unkept::Value);
            }
            else if (s.name == "projectionMatrix" && ks.value.token && !ks.texture)
            {
                // answered remapped from the program's value: that value must be the chain's
                if (entry == applied.end() || entry->second.first.get() != top)
                    return refused(Unkept::Value);
                s.projection = true;
            }
            else
                return refused(Unkept::Value);
            s.level = static_cast<std::uint8_t>(level);
            s.uniform = top;
            s.version = top->getModifiedCount();
            s.scene = i;
            if (entry != applied.end())
            {
                s.entry = const_cast<void*>(static_cast<const void*>(&entry->second));
                s.location = location;
            }
            r.sources.push_back(std::move(s));
        }
        for (const OmwWgpu::KeptDraw::Texture& t : slot.scene.textures)
        {
            if (t.unit >= omw::wg::keep::kUnits)
                return refused(Unkept::Unit);
            const osg::StateAttribute* top = static_cast<const osg::StateAttribute*>(chain.textures[t.unit]);
            if (textureSource(gCasts.texture.cast(top)) != t.src)
                return refused(Unkept::Texture); // (the opaque depth copy, or a unit the state answers otherwise)
            r.textures.push_back(omw::wg::keep::TextureUse{ static_cast<std::uint8_t>(t.unit), top, t.src });
        }
        shareKeptBlocks(slot, chain, inputs); // OT3-1029 (round 13): its frame and light blocks, shared with the records reading the same
        if (!r.sortSources())
            return refused(Unkept::State);
        r.geometry = geometryStamp(g);
        r.epoch = gLinkCounter.links();
        r.program = pcp;
        r.setChain(chain);
        if (chain.structure != slot.structure)
            return refused(Unkept::Structure);
        for (std::uint32_t l = 0; l < omw::wg::keep::kMaxDepth; ++l)
            pinLevel(slot, l, l < chain.depth ? sets[l] : nullptr);
        pinGeometry(slot, g);
        slot.zeroToOne = inputs.zeroToOne();
        r.valid = true;
        slot.why = Unkept::New;
        ++omw::wg::perf::gKeepRecords;
    }

    // wg_keep.hpp check()'s view of OSG.
    struct KeepOps
    {
        const StateInputs& inputs; // OT3-3491: the draw's (its pass convention: a moved projection is remapped by it)
        explicit KeepOps(const StateInputs& in)
            : inputs(in)
        {
        }
        const void* uniformAt(const void* set, const std::string& name) const
        {
            const auto* ss = static_cast<const osg::StateSet*>(set);
            if (!ss)
                return nullptr;
            const auto& list = ss->getUniformList();
            const auto it = list.find(name);
            return it != list.end() ? it->second.first.get() : nullptr;
        }
        std::uint32_t versionOf(const void* u) const { return static_cast<const osg::Uniform*>(u)->getModifiedCount(); }
        bool textureCurrent(const omw::wg::keep::TextureUse& t) const
        {
            return textureSource(gCasts.texture.cast(static_cast<const osg::StateAttribute*>(t.texture))) == t.expect;
        }
        // OT3-1029 (round 13): a shared block brought to `c` (wg_keep.hpp sync), its moved values handed to the
        // scene's half once for every record sharing it; the levels read again by name held.
        std::uint64_t pass() const { return gKeepSerial; }
        mutable omw::wg::keep::Shared* conflict = nullptr; // (round 13) the block syncShared would have pulled apart
        bool syncShared(omw::wg::keep::Shared& sh, const omw::wg::keep::Chain& c) const
        {
            SharedEntry& e = *static_cast<SharedEntry*>(sh.owner);
            // Read in this pass already and on other StateSets here: the record moves to another block (keepDraw).
            if (sh.seen == gKeepSerial)
                for (std::uint64_t m = sh.levels; m; m &= m - 1)
                {
                    const unsigned l = static_cast<unsigned>(__builtin_ctzll(m));
                    if (l < c.depth && (c.sets[l] != sh.sets[l] || c.uniforms[l] != sh.uniforms[l]))
                    {
                        conflict = &sh;
                        return false;
                    }
                }
            // Another convention's (its projection is remapped otherwise): not this draw's, and left as it is.
            if (e.projects && e.convention != inputs.conventionKey())
                return false;
            std::uint64_t refound = 0;
            if (!omw::wg::keep::sync(sh, c, *this, refound))
            {
                e.scene.valid = false;
                return false;
            }
            ++omw::wg::perf::gKeepSharedSyncs;
            for (std::uint32_t l = 0; refound; ++l, refound >>= 1)
                if (refound & 1)
                    pinSet(e.pins[l], static_cast<const osg::StateSet*>(c.sets[l]));
            for (const std::uint32_t i : sh.changed)
            {
                const omw::wg::keep::Source& src = sh.sources[i];
                const auto* u = static_cast<const osg::Uniform*>(src.uniform);
                OmwWgpu::UniformValue value;
                if (!(src.projection ? inputs.projectionOf(*u, value) : StateInputs::valuesOf(*u, value)))
                {
                    sh.valid = false;
                    e.scene.valid = false;
                    return false;
                }
                if (!src.projection) // (the remapped one: no source, the memo's token)
                {
                    value.source = u;
                    value.version = src.version;
                    value.token = 0;
                }
                e.scene.moved(src.scene, value);
            }
            return true;
        }
    };

    // OT3-1029 (round 13): record `r` (just made, sources in the scene's order) joins a shared block for each
    // of its frame and light-list blocks that can be shared: one of the same layout whose sources resolve at the same levels
    // of the same StateSets and whose members hold the same idents, else a new one made from it. Its sources
    // of that block then leave its own level loop (Source::sharedAt) and the scene binds the shared block.
    void shareKeptBlocks(KeepSlot& slot, const omw::wg::keep::Chain& chain, const StateInputs& inputs)
    {
        omw::wg::keep::Record& r = slot.record;
        OmwWgpu::KeptDraw& k = slot.scene;
        std::vector<std::uint32_t> idx;
        for (std::uint32_t bi = 0; bi < k.blocks.size(); ++bi)
        {
            OmwWgpu::KeptDraw::Block& kb = k.blocks[bi];
            if (!kb.shareable || r.shared.size() >= 0xff)
                continue;
            idx.clear();
            std::uint64_t levels = 0;
            for (std::uint32_t j = 0; j < r.sources.size(); ++j)
            {
                const OmwWgpu::KeptDraw::Source& ks = k.sources[r.sources[j].scene];
                if (ks.block == bi && !ks.texture)
                {
                    idx.push_back(j);
                    levels |= 1ull << r.sources[j].level;
                }
            }
            if (idx.empty())
                continue;
            const std::uint64_t key = sharedKey(kb.layoutId, levels, chain);
            KeepOps ops(inputs);
            std::vector<std::shared_ptr<SharedEntry>>& bucket = gSharedBlocks[key];
            std::shared_ptr<SharedEntry> entry;
            for (const std::shared_ptr<SharedEntry>& e : bucket)
            {
                if (!e->keep.valid || !e->scene.valid || e->keep.levels != levels || e->scene.layoutId != kb.layoutId
                    || e->scene.sources.size() != idx.size())
                    continue;
                bool same = true;
                for (std::uint64_t m = levels; m && same; m &= m - 1)
                    same = e->keep.sets[__builtin_ctzll(m)] == chain.sets[__builtin_ctzll(m)];
                if (!same || (!e->keep.inSync(chain) && !ops.syncShared(e->keep, chain)))
                    continue;
                if (OmwWgpu::keptSharedSameAs(e->scene, k, bi))
                {
                    entry = e;
                    break;
                }
            }
            if (!entry)
            {
                auto e = std::make_shared<SharedEntry>();
                if (!Scene::instance().shareKept(k, bi, e->scene) || e->scene.sources.size() != idx.size())
                    continue;
                for (std::uint32_t t = 0; t < idx.size(); ++t)
                {
                    omw::wg::keep::Source s = r.sources[idx[t]];
                    s.scene = t;
                    s.entry = nullptr;
                    s.location = -1;
                    s.sharedAt = -1;
                    e->projects = e->projects || s.projection;
                    e->keep.sources.push_back(std::move(s));
                }
                if (!e->keep.sortSources())
                    continue;
                e->convention = inputs.conventionKey();
                e->keep.setLevels(chain);
                e->keep.owner = e.get();
                e->keep.valid = true;
                e->key = key;
                for (std::uint64_t m = levels; m; m &= m - 1)
                {
                    const unsigned l = static_cast<unsigned>(__builtin_ctzll(m));
                    pinSet(e->pins[l], static_cast<const osg::StateSet*>(chain.sets[l]));
                }
                // (a dead one of the key goes: no record joins it again)
                bucket.erase(std::remove_if(bucket.begin(), bucket.end(),
                                 [](const std::shared_ptr<SharedEntry>& x) { return !x->keep.valid && x.use_count() == 1; }),
                    bucket.end());
                bucket.push_back(e);
                ++gSharedCount;
                ++omw::wg::perf::gKeepSharedMade;
                entry = std::move(e);
            }
            // The record's sources of the block, by member, to the shared block's.
            const std::uint8_t ref = static_cast<std::uint8_t>(r.shared.size());
            std::vector<std::int32_t> at(idx.size(), -1);
            for (std::uint32_t t = 0; t < idx.size(); ++t)
            {
                const std::uint32_t member = k.sources[r.sources[idx[t]].scene].member;
                for (std::uint32_t p = 0; p < entry->keep.sources.size(); ++p)
                    if (entry->scene.sources[entry->keep.sources[p].scene].member == member)
                    {
                        if (entry->keep.sources[p].level != r.sources[idx[t]].level
                            || entry->keep.sources[p].projection != r.sources[idx[t]].projection)
                            break;
                        at[t] = static_cast<std::int32_t>(p);
                        break;
                    }
                if (at[t] < 0)
                    break;
            }
            if (std::find(at.begin(), at.end(), -1) != at.end())
                continue;
            for (std::uint32_t t = 0; t < idx.size(); ++t)
            {
                r.sources[idx[t]].sharedAt = at[t];
                r.sources[idx[t]].sharedRef = ref;
            }
            r.shared.push_back(&entry->keep);
            kb.shared = &entry->scene;
            slot.shared.push_back(std::move(entry));
            ++omw::wg::perf::gKeepSharedJoins;
        }
    }

    std::uint64_t sharedKey(std::uint32_t layoutId, std::uint64_t levels, const omw::wg::keep::Chain& chain)
    {
        std::uint64_t key = omw::wg::keep::mix(0x5ba7edull, layoutId);
        for (std::uint64_t m = levels; m; m &= m - 1)
        {
            const unsigned l = static_cast<unsigned>(__builtin_ctzll(m));
            key = omw::wg::keep::mixPtr(omw::wg::keep::mix(key, l), chain.sets[l]);
        }
        return key;
    }

    // OT3-1029 (round 13): the record of `slot` reads `from` on other StateSets than the ones `from` was read on
    // in this pass: it moves to a block of its own sets, found by key (in sync, the same sources in the same
    // order) or made as a copy of `from` brought to them (sync reads every source that differs: exact). False
    // when none can be made (the record then refuses).
    bool rejoinShared(
        KeepSlot& slot, omw::wg::keep::Shared& from, const omw::wg::keep::Chain& chain, const StateInputs& inputs)
    {
        omw::wg::keep::Record& r = slot.record;
        std::size_t ref = 0;
        while (ref < r.shared.size() && r.shared[ref] != &from)
            ++ref;
        if (ref >= r.shared.size() || ref >= slot.shared.size() || &slot.shared[ref]->keep != &from)
            return false;
        SharedEntry& old = *slot.shared[ref];
        for (std::uint64_t m = from.levels; m; m &= m - 1)
            if (__builtin_ctzll(m) >= chain.depth)
                return false;
        const std::uint64_t key = sharedKey(old.scene.layoutId, from.levels, chain);
        std::vector<std::shared_ptr<SharedEntry>>& bucket = gSharedBlocks[key];
        KeepOps ops(inputs);
        std::shared_ptr<SharedEntry> entry;
        for (const std::shared_ptr<SharedEntry>& e : bucket)
        {
            if (e.get() == &old || !e->keep.valid || !e->scene.valid || e->keep.levels != from.levels
                || e->scene.layoutId != old.scene.layoutId || e->keep.sources.size() != from.sources.size()
                || (old.projects && e->convention != old.convention)) // OT3-3491: another pass's (the water's picture)
                continue;
            bool same = true;
            for (std::size_t i = 0; i < from.sources.size() && same; ++i)
                same = e->keep.sources[i].name == from.sources[i].name && e->keep.sources[i].level == from.sources[i].level
                    && e->keep.sources[i].projection == from.sources[i].projection
                    && e->scene.sources[e->keep.sources[i].scene].member == old.scene.sources[from.sources[i].scene].member;
            for (std::uint64_t m = from.levels; m && same; m &= m - 1)
                same = e->keep.sets[__builtin_ctzll(m)] == chain.sets[__builtin_ctzll(m)];
            if (!same || (!e->keep.inSync(chain) && !ops.syncShared(e->keep, chain)))
                continue;
            entry = e;
            break;
        }
        if (!entry)
        {
            auto e = std::make_shared<SharedEntry>();
            e->keep = from;
            e->keep.owner = e.get();
            e->keep.seen = ~0ull;
            e->scene = old.scene;
            e->scene.sliceSerial = ~0ull;
            e->key = key;
            e->projects = old.projects;
            e->convention = old.convention;
            if (!ops.syncShared(e->keep, chain))
                return false;
            for (std::uint64_t m = from.levels; m; m &= m - 1)
            {
                const unsigned l = static_cast<unsigned>(__builtin_ctzll(m));
                pinSet(e->pins[l], static_cast<const osg::StateSet*>(chain.sets[l]));
            }
            bucket.push_back(e);
            ++gSharedCount;
            ++omw::wg::perf::gKeepSharedMade;
            entry = std::move(e);
        }
        for (OmwWgpu::KeptDraw::Block& kb : slot.scene.blocks)
            if (kb.shared == &old.scene)
                kb.shared = &entry->scene;
        r.shared[ref] = &entry->keep;
        slot.shared[ref] = std::move(entry); // (`old` may go here: nothing below reads it)
        ++omw::wg::perf::gKeepSharedJoins;
        return true;
    }

    // OT3-1029 (round 13): the shared blocks no record holds any more go (at most once every 64 frames).
    void sweepSharedBlocks()
    {
        if (gSharedCount < 64 || (gKeepFrame & 63))
            return;
        gSharedCount = 0;
        for (auto it = gSharedBlocks.begin(); it != gSharedBlocks.end();)
        {
            auto& bucket = it->second;
            bucket.erase(std::remove_if(bucket.begin(), bucket.end(),
                             [](const std::shared_ptr<SharedEntry>& x) { return x.use_count() == 1; }),
                bucket.end());
            gSharedCount += bucket.size();
            it = bucket.empty() ? gSharedBlocks.erase(it) : std::next(it);
        }
    }

    bool Recorder::recordGeometry(osg::State& state, const osg::Geometry& g, bool dynamic)
    {
        // OT3-983: one DrawSource for every draw of the run (Scene::draw consumes it before it
        // returns), so its stream and primitive vectors keep their capacity: a fresh one cost two to
        // five heap allocations per draw as push_back grew them.
        static DrawSource scratch;
        DrawSource& d = scratch;
        // OT3-1020: the perf line's gatherMs (to Scene::draw); OT3-1023: only for a timed draw (a
        // performance.now() through JS each).
        Scene& scene = Scene::instance();
        d.gatherStartMs = scene.drawTimedNext() ? emscripten_get_now() : 0.0;
        d.streams.clear();
        d.primitives.clear();
        d.geometryId = nullptr;
        d.geometryVersion = 0;
        d.dynamic = false;
        d.gl = GlDrawState();
        d.inputs = nullptr;
        d.occlusion = OcclusionKey();
        if (!programSources(state, d))
            return false;
        fillGeometry(d, g, dynamic, &state);
        d.gl = glStateOf(state);
        StateInputs inputs(state, conv);
        d.inputs = &inputs;
        if (gDrawCheck && camera)
            gDrawCheck(*camera, g, inputs, d.gl, std::string(d.vertex.hash16), std::string(d.fragment.hash16));
        // OT3-1029 (round 11): the record the WebGPU leaf asked for (its drawable's, this draw), made with it.
        KeepSlot* const keep = gKeepAsk.drawable == &g && !dynamic ? gKeepAsk.slot : nullptr;
        const osgUtil::StateGraph* const keepGraph = gKeepAsk.graph;
        gKeepAsk = KeepAsk();
        d.record = keep ? &keep->scene : nullptr;
        const bool drew = scene.draw(d);
        d.record = nullptr;
        if (keep)
            completeKeep(*keep, keepGraph, state, g, inputs);
        return drew;
    }

    // WG7 (OT3-249): osgParticle systems (rain, snow, blight/ash, NIF emitters). osgParticle
    // draws them with its own GL arrays (ParticleSystem::drawImplementation); here every live
    // particle of a quad shape becomes four vertices in these scratch arrays, which the scene copies
    // into its per-frame vertex ring (no buffer is created per frame). The index list only depends
    // on the particle count, so the scene's index buffer for the system is rewritten only when the
    // count changes. drawImplementation's choices are mirrored: every level-of-detail-th particle,
    // the size times sqrt(detail), the visibility distance of a sorted system, the scale reference
    // frame of a billboard and the align vectors (scene_logic particleAxes), the array order (the
    // cull-time sort's). A NifOsg::ParticleSystem adds its constant normal.
    struct ParticleScratch
    {
        std::vector<ParticleIn> in;
        std::vector<float> positions, colors, uvs;
        std::vector<std::uint32_t> indices;
    };

    // The shapes osgParticle 3.6's non-vertex-array path draws as a quad (POINT and LINE differ).
    bool drawnAsQuad(osgParticle::Particle::Shape shape)
    {
        return shape == osgParticle::Particle::QUAD || shape == osgParticle::Particle::QUAD_TRIANGLESTRIP
            || shape == osgParticle::Particle::HEXAGON || shape == osgParticle::Particle::USER;
    }

    bool Recorder::recordParticles(osg::State& state, const osgParticle::ParticleSystem& ps)
    {
        static ParticleScratch scratch;
        DrawSource d;
        if (!programSources(state, d))
            return false;
        if (ps.getUseVertexArray())
        {
            logOnce("pvertexarray", "[gpu] particle system with useVertexArray (GL_POINTS) not recorded");
            return false;
        }

        const int detail = std::max(1, ps.getLevelOfDetail());
        const float detailScale = std::sqrt(static_cast<float>(detail));
        const bool sorted = ps.getSortMode() != osgParticle::ParticleSystem::NO_SORT;
        const double visibility = ps.getVisibilityDistance();
        // OT3-1195: a flame far off is drawn wider and dimmer, as in NifOsg::ParticleSystem::drawImplementation.
        const auto* const nifSystem = dynamic_cast<const NifOsg::ParticleSystem*>(&ps);
        const float wider = nifSystem ? nifSystem->getWiden(state) : 1.f;
        const float dim = NifOsg::LeastSize::dim(wider);
        scratch.in.clear();
        for (int i = 0; i < ps.numParticles(); i += detail)
        {
            const osgParticle::Particle* p = ps.getParticle(i);
            if (!p || !p->isAlive())
                continue;
            if (sorted && visibility > 0.0 && (p->getDepth() < 0.0 || p->getDepth() > visibility))
                continue;
            if (!drawnAsQuad(p->getShape()))
            {
                logOnce("pshape", "[gpu] particle shape not recorded (POINT/LINE): " + std::to_string(p->getShape()));
                continue;
            }
            ParticleIn q;
            for (int k = 0; k < 3; ++k)
                q.center[k] = p->getPosition()[k];
            q.halfExtent = p->getCurrentSize() * detailScale * wider;
            const osg::Vec4& c = p->getCurrentColor();
            q.rgba[0] = c.r();
            q.rgba[1] = c.g();
            q.rgba[2] = c.b();
            q.rgba[3] = c.a() * p->getCurrentAlpha() * dim;
            for (int k = 0; k < 3; ++k)
                q.rotation[k] = p->getAngle()[k];
            q.s = p->getSTexCoord();
            q.t = p->getTTexCoord();
            q.sTile = p->getSTexTile();
            q.tTile = p->getTTexTile();
            scratch.in.push_back(q);
        }
        if (scratch.in.empty())
            return false;

        ParticleFrame frame;
        frame.billboard = ps.getParticleAlignment() == osgParticle::ParticleSystem::BILLBOARD;
        frame.worldScale = ps.getParticleScaleReferenceFrame() == osgParticle::ParticleSystem::WORLD_COORDINATES;
        for (int k = 0; k < 3; ++k)
        {
            frame.alignX[k] = ps.getAlignVectorX()[k];
            frame.alignY[k] = ps.getAlignVectorY()[k];
        }
        const osg::Matrixd& mv = state.getModelViewMatrix();
        for (int r = 0; r < 3; ++r)
            for (int c = 0; c < 3; ++c)
                frame.mv[r * 3 + c] = mv(r, c);
        scratch.positions.clear();
        scratch.colors.clear();
        scratch.uvs.clear();
        buildParticleQuads(scratch.in.data(), scratch.in.size(), frame, scratch.positions, scratch.colors, scratch.uvs);
        const std::uint32_t quads = static_cast<std::uint32_t>(scratch.in.size());
        if (scratch.indices.size() != static_cast<std::size_t>(quads) * 6)
        {
            scratch.indices.clear();
            quadListIndices(quads, scratch.indices);
        }

        auto stream = [&](VertexSlot slot, const float* v, std::size_t count, std::uint32_t comps, bool overall) {
            VertexStream st;
            st.slot = slot;
            st.data = v;
            st.count = count;
            st.glType = Gl::FLOAT;
            st.components = comps;
            st.overall = overall;
            d.streams.push_back(st);
        };
        stream(VertexSlot::Position, scratch.positions.data(), scratch.positions.size() / 3, 3, false);
        stream(VertexSlot::Color, scratch.colors.data(), scratch.colors.size() / 4, 4, false);
        stream(VertexSlot::TexCoord, scratch.uvs.data(), scratch.uvs.size() / 2, 2, false);
        // NifOsg::ParticleSystem::drawImplementation binds a constant normal before osgParticle's
        // draw (particle.cpp); objects.vert lights with normalize(gl_NormalMatrix * gl_Normal).
        if (const auto* nif = nifSystem)
        {
            nif->turnNormal(state); // OT3-1320
            const osg::ref_ptr<osg::Vec3Array>& n = nif->*get(NifParticleNormalTag{});
            if (n.valid() && !n->empty())
                stream(VertexSlot::Normal, &(*n)[0][0], 1, 3, true);
        }
        d.geometryId = &ps;
        d.dynamic = true;
        PrimitiveSource prim;
        prim.id = &ps;
        prim.version = quads;
        prim.glMode = Gl::TRIANGLES;
        prim.indices = scratch.indices.data();
        prim.glType = Gl::UNSIGNED_INT;
        prim.count = quads * 6;
        d.primitives.push_back(prim);
        d.gl = glStateOf(state);
        StateInputs inputs(state, conv);
        d.inputs = &inputs;
        observer().watch(&ps);
        return Scene::instance().draw(d);
    }

    // WG7 (OT3-249): the sun's occlusion queries (skyutil.cpp Sun::createOcclusionQueryNode: one
    // QueryGeometry drawn against the depth buffer at the far plane, one without the depth test;
    // OcclusionCallback::getVisibleRatio divides their pixel counts). osg::QueryGeometry's own
    // drawImplementation never runs here (nor on WebGL2, where OSG finds no occlusion query
    // support: OT3-925), so the result is kept where getNumPixels reads it. The quad is drawn as
    // kOcclusionGrid^2 cells, one binary WebGPU query each (scene_logic occlusionGrid); the cell
    // count stands in for the pixel count.
    struct QueryScratch
    {
        std::vector<float> positions, uvs;
    };
    std::unordered_map<const void*, osg::observer_ptr<osg::QueryGeometry>> gQueryGeometries;

    // The 4-vertex fan/quad the sun's query geometry is (createOcclusionQueryNode copies the sun
    // quad's vertices, texcoords and primitive set); false for any other shape.
    bool queryQuad(const osg::QueryGeometry& qg, float corners[4][3], float uvs[4][2])
    {
        const auto* v = dynamic_cast<const osg::Vec3Array*>(qg.getVertexArray());
        const auto* t = dynamic_cast<const osg::Vec2Array*>(qg.getTexCoordArray(0));
        if (!v || v->size() != 4 || qg.getNumPrimitiveSets() != 1)
            return false;
        const auto* da = dynamic_cast<const osg::DrawArrays*>(qg.getPrimitiveSet(0));
        if (!da || da->getFirst() != 0 || da->getCount() != 4
            || (da->getMode() != Gl::TRIANGLE_FAN && da->getMode() != Gl::QUADS))
            return false;
        for (int i = 0; i < 4; ++i)
        {
            for (int k = 0; k < 3; ++k)
                corners[i][k] = (*v)[i][k];
            uvs[i][0] = t && t->size() == 4 ? (*t)[i].x() : 0.f;
            uvs[i][1] = t && t->size() == 4 ? (*t)[i].y() : 0.f;
        }
        return true;
    }

    // The query StateSet osg::OcclusionQueryNode gives its query geode (setQueryStateSet).
    QueryDepthState queryDepthOf(const osg::QueryGeometry& qg)
    {
        QueryDepthState q;
        const osg::StateSet* ss = qg.getNumParents() ? qg.getParent(0)->getStateSet() : nullptr;
        if (!ss)
            return q;
        const osg::StateAttribute::GLModeValue mode = ss->getMode(GL_DEPTH_TEST);
        q.depthTestOff = mode != osg::StateAttribute::INHERIT && !(mode & osg::StateAttribute::ON);
        if (const auto* d = dynamic_cast<const osg::Depth*>(ss->getAttribute(osg::StateAttribute::DEPTH)))
        {
            q.hasDepth = true;
            q.depthFunc = appliedDepthFunction(d->getFunction(),
                dynamic_cast<const SceneUtil::AutoDepth*>(d) != nullptr && SceneUtil::AutoDepth::isReversed());
            q.depthWrite = d->getWriteMask();
            q.zNear = static_cast<float>(d->getZNear());
            q.zFar = static_cast<float>(d->getZFar());
        }
        return q;
    }

    bool Recorder::recordQuery(osg::RenderInfo& info, const osg::QueryGeometry& qg)
    {
        static QueryScratch scratch;
        osg::State& state = *info.getState();
        DrawSource d;
        if (!programSources(state, d))
            return false;
        float corners[4][3], uvs[4][2];
        if (queryQuad(qg, corners, uvs))
        {
            const std::uint32_t cells = kOcclusionGrid * kOcclusionGrid;
            scratch.positions.clear();
            scratch.uvs.clear();
            occlusionGrid(corners, uvs, kOcclusionGrid, scratch.positions, scratch.uvs);
            VertexStream pos;
            pos.slot = VertexSlot::Position;
            pos.data = scratch.positions.data();
            pos.count = scratch.positions.size() / 3;
            pos.glType = Gl::FLOAT;
            pos.components = 3;
            d.streams.push_back(pos);
            VertexStream uv = pos;
            uv.slot = VertexSlot::TexCoord;
            uv.data = scratch.uvs.data();
            uv.count = scratch.uvs.size() / 2;
            uv.components = 2;
            d.streams.push_back(uv);
            for (std::uint32_t c = 0; c < cells; ++c)
            {
                PrimitiveSource prim; // a non-indexed list: no index buffer is cached under its id
                prim.id = &qg;
                prim.glMode = Gl::TRIANGLES;
                prim.first = c * 6;
                prim.count = 6;
                d.primitives.push_back(prim);
            }
            d.geometryId = &qg;
            d.dynamic = true;
        }
        else
        {
            // Any other query shape: its own primitives, one query each.
            logOnce("query:shape", "[gpu] occlusion query geometry is not a 4-vertex quad: one query per primitive set");
            fillGeometry(d, qg, false);
        }
        d.gl = glStateOf(state);
        applyQueryDepth(d.gl, queryDepthOf(qg));
        d.occlusion.geometry = &qg;
        d.occlusion.camera = info.getCurrentCamera();
        StateInputs inputs(state, conv);
        d.inputs = &inputs;
        gQueryGeometries[&qg] = const_cast<osg::QueryGeometry*>(&qg);
        observer().watch(&qg);
        return Scene::instance().draw(d);
    }

    // At each frame start, before its draws: the results whose readback finished. They become
    // the cameras' QueryGeometry results (QueryGeometry::getNumPixels -> TestResult::_numPixels,
    // read by OcclusionCallback::getVisibleRatio in the next cull). Only the count is written:
    // `_init`/`_active` stay as OSG's own (never-run) GL query left them, so no GL query object
    // is ever named.
    void Recorder::applyOcclusionResults()
    {
        for (const OcclusionResult& r : Scene::instance().takeOcclusionResults())
        {
            const auto it = gQueryGeometries.find(r.key.geometry);
            if (it == gQueryGeometries.end())
                continue;
            osg::ref_ptr<osg::QueryGeometry> qg;
            if (!it->second.lock(qg))
            {
                gQueryGeometries.erase(it);
                continue;
            }
            const auto* camera = static_cast<const osg::Camera*>(r.key.camera);
            OpenThreads::ScopedLock<OpenThreads::Mutex> lock(qg.get()->*get(QueryMutexTag{}));
            osg::ref_ptr<osg::TestResult>& tr = (qg.get()->*get(QueryResultsTag{}))[camera];
            if (!tr.valid())
                tr = new osg::TestResult;
            tr->_numPixels = static_cast<GLint>(r.passed);
            logOnce("occlusion:first", "[gpu] occlusion queries: first result " + std::to_string(r.passed) + "/"
                    + std::to_string(r.cells) + " cells");
        }
    }

    // WG11 (OT3-253): one MyGUI batch (myguirendermanager.cpp under OMW_WEBGPU). The render
    // manager has applied the GUI program, its blend state and the batch's texture on unit 0, as
    // for its GL draw; the interleaved MyGUI::Vertex bytes are split into the scene's streams and
    // drawn as GL_TRIANGLES through the per-frame vertex ring (no buffer per batch or per frame).
    // The GUI camera has no attachments, so its pass is the canvas, loaded (clear mask NONE).
    struct GuiScratch
    {
        std::vector<float> position, uv;
        std::vector<std::uint8_t> colour;
    };
    GuiScratch gGuiScratch;
    const char gGuiGeometryId = 0; // one dynamic-geometry slot for every GUI batch

    bool Recorder::recordGuiBatch(osg::RenderInfo& info, const void* vertices, std::size_t count, std::size_t bytes)
    {
        namespace gui = omw::wg::gui;
        const std::size_t n = gui::batchVertexCount(count, bytes);
        if (!vertices || n == 0 || !ensureFrameAndPass(info))
            return false;
        // WG12 (OT3-254): the first GUI batch of the frame is the pre-GUI point, where WebGL2's save
        // thumbnail reads (the HUD camera's bin 100, before the GUI camera). The scene copies the
        // canvas there when a pre-GUI grab is queued and reopens this pass with loads.
        if (!preGuiDone)
        {
            preGuiDone = true;
            Scene::instance().preGuiPoint();
        }
        osg::State& state = *info.getState();
        DrawSource d;
        if (!programSources(state, d))
            return false;
        GuiScratch& g = gGuiScratch;
        g.position.resize(n * 3);
        g.colour.resize(n * 4);
        g.uv.resize(n * 2);
        gui::splitVertices(static_cast<const std::uint8_t*>(vertices), n, g.position.data(), g.colour.data(), g.uv.data());

        VertexStream pos;
        pos.slot = VertexSlot::Position;
        pos.data = g.position.data();
        pos.count = n;
        pos.glType = Gl::FLOAT;
        pos.components = 3;
        VertexStream col;
        col.slot = VertexSlot::Color;
        col.data = g.colour.data();
        col.count = n;
        col.glType = Gl::UNSIGNED_BYTE;
        col.components = 4;
        col.normalized = true;
        VertexStream uv;
        uv.slot = VertexSlot::TexCoord;
        uv.index = 0;
        uv.data = g.uv.data();
        uv.count = n;
        uv.glType = Gl::FLOAT;
        uv.components = 2;
        d.streams = { pos, col, uv };
        d.geometryId = &gGuiGeometryId;
        d.geometryVersion = 0;
        d.dynamic = true;
        d.gui = true;
        PrimitiveSource p;
        p.id = &gGuiGeometryId;
        p.glMode = Gl::TRIANGLES;
        p.first = 0;
        p.count = static_cast<std::uint32_t>(n);
        d.primitives.push_back(p);
        d.gl = glStateOf(state);
        StateInputs inputs(state, conv);
        d.inputs = &inputs;
        logOnce("mygui", "[gpu] MyGUI batches recorded through the scene");
        return Scene::instance().draw(d);
    }

    // WG8 (OT3-250): RipplesSurface::drawImplementation's two passes (blot the spawners into
    // texture 1 from texture 0, then simulate into texture 0 from texture 1) as compute
    // dispatches of core/ripples_{blobber,simulate}.comp (wgsl/templates, hand-written; WebGL2
    // only ever runs the fragment fallback). Workgroup 16x16 over the 1024x1024 RGBA16F
    // textures, as upstream's compute path. The water shader samples texture 0 as before.
    class RipplesInputs : public DrawInputs
    {
    public:
        RipplesInputs(const osg::State& state, const osg::StateSet* frameState, const TextureSource* out,
            const TextureSource* in)
            : mState(state)
            , mFrameState(frameState)
            , mOut(out)
            , mIn(in)
        {
        }

        bool uniform(std::string_view name, UniformValue& out) const override
        {
            const osg::Uniform* u = mFrameState ? mFrameState->getUniform(std::string(name)) : nullptr;
            if (!u)
            {
                const auto& map = mState.getUniformMap();
                const auto it = map.find(std::string(name));
                if (it == map.end() || it->second.uniformVec.empty())
                    return false;
                u = it->second.uniformVec.back().first;
            }
            if (const osg::FloatArray* f = u ? u->getFloatArray() : nullptr)
            {
                out.floats = f->empty() ? nullptr : &(*f)[0];
                out.count = f->size();
                return out.floats != nullptr;
            }
            if (const osg::IntArray* i = u ? u->getIntArray() : nullptr)
            {
                out.ints = i->empty() ? nullptr : reinterpret_cast<const std::int32_t*>(&(*i)[0]);
                out.count = i->size();
                return out.ints != nullptr;
            }
            return false;
        }

        const TextureSource* texture(std::uint32_t unit) const override { return unit == 0 ? mOut : unit == 1 ? mIn : nullptr; }

    private:
        const osg::State& mState;
        const osg::StateSet* mFrameState;
        const TextureSource* mOut;
        const TextureSource* mIn;
    };

    const TextureSource* storageTexture(const osg::Texture* tex)
    {
        const TextureSource* src = textureSource(tex);
        if (!src)
            return nullptr;
        TextureSource& s = gTextures[tex].src;
        if (!s.storage)
        {
            // Recreated with StorageBinding the first time (the version change drops the old one).
            s.storage = true;
            ++s.version;
        }
        return &s;
    }

    void Recorder::recordRipples(osg::State& state, const MWRender::RipplesSurface& surface)
    {
        const auto& states = surface.*get(RipplesStateTag{});
        const auto& textures = surface.*get(RipplesTexturesTag{});
        const auto& frameState = states[frame % 2];
        if (frameState.mPaused)
            return;
        const TextureSource* t0 = storageTexture(textures[0].get());
        const TextureSource* t1 = storageTexture(textures[1].get());
        if (!t0 || !t1)
            return;
        logOnce("ripples", "[gpu] ripples: compute");
        // OT3-1174: the instance's map ([Water] ripple map size: 512 on low); the WGSL reads its
        // size from the textures (textureDimensions).
        const std::uint32_t n = static_cast<std::uint32_t>(surface.getRTTSize());
        auto run = [&](const char* templ, const TextureSource* out, const TextureSource* in, const osg::StateSet* uniforms) {
            ComputeSource c;
            c.shader.templateName = templ;
            c.shader.id = templ; // a stable address per module
            RipplesInputs inputs(state, uniforms, out, in);
            c.inputs = &inputs;
            c.invocations = { n, n, 1 };
            Scene::instance().dispatch(c);
        };
        // OT3-1180 (WR2): the frame's steps, as ripples.cpp draws them: each a blobber (0 -> 1) and
        // a simulation (1 -> 0); a step past the first blobs with the copy state (no stamps, no shift).
        for (int step = 0; step < frameState.mSteps; ++step)
        {
            const osg::StateSet* blobState = step == 0 ? frameState.mStateset.get() : frameState.mCopyStateset.get();
            run("core/ripples_blobber.comp", t1, t0, blobState);
            run("core/ripples_simulate.comp", t0, t1, frameState.mStateset.get());
        }
    }

    // OT3-2587 (gen_bridge.hpp setDrawable)
    const osg::Drawable* gOurs = nullptr;
    void (*gOursDraw)(osg::RenderInfo&) = nullptr;
    bool (*gStageWants)(const osg::Camera&) = nullptr; // OT3-2576 (gen_bridge.hpp setStage)
    void (*gStageDraw)(osg::RenderInfo&) = nullptr;

    bool nameHas(const osg::Drawable* d, const char* part)
    {
        return std::strstr(typeid(*d).name(), part) != nullptr;
    }

    void Recorder::record(osg::RenderInfo& info, const osg::Drawable* drawable)
    {
        // OT3-2587: the new path's one drawable (gen_bridge.hpp); null without ?wgen=1.
        if (gOurs && drawable == gOurs)
        {
            if (ensureFrameAndPass(info))
                gOursDraw(info);
            return;
        }
        // OT3-983: the drawables of nearly every draw (objects, terrain chunks) are exactly these
        // two classes, none of the special cases below (whose classes all differ): straight to the
        // generic recording, without five dynamic_casts and two type-name searches per draw.
        const std::type_info& type = typeid(*drawable);
        if (type == typeid(osg::Geometry) || type == typeid(Terrain::TerrainDrawable))
        {
            // OT3-982: counted here too, or every rtt pass line said "0 draws".
            if (ensureFrameAndPass(info)
                && recordGeometry(*info.getState(), *static_cast<const osg::Geometry*>(drawable), false) && rttOpen)
                ++rttDraws;
            return;
        }
        // The ripples camera has no attachments (its FBOs are applied by hand), so it must not
        // open a pass: on WebGPU the surface runs as two compute dispatches.
        if (const auto* ripples = dynamic_cast<const MWRender::RipplesSurface*>(drawable))
        {
            if (ensureFrame(info))
                recordRipples(*info.getState(), *ripples);
            return;
        }
        // WG10: the post chain opens its own passes (the HUD camera's pass is not needed).
        if (const auto* canvas = dynamic_cast<const MWRender::PingPongCanvas*>(drawable))
        {
            recordPostCanvas(info, *canvas);
            return;
        }
        // OT3-248: the composite camera (terrain/world.cpp: PRE_RENDER, no attachments, clear
        // mask 0) must not open a canvas pass; its maps open passes on their own textures.
        if (dynamic_cast<const Terrain::CompositeMapRenderer*>(drawable))
        {
            recordCompositeRenderer(info, *drawable);
            return;
        }
        if (!ensureFrameAndPass(info))
            return;
        osg::State& state = *info.getState();

        // CPU-skinned and morphed meshes (SceneUtil::RigGeometry/MorphGeometry) never reach here
        // themselves: their cull() applies the frame's output geometry (a plain osg::Geometry, one
        // of two used in turn, rewritten and dirty()ed each frame it animates) with the cull
        // visitor, so that geometry is what is drawn, as any other below. Its arrays' modified
        // counts are in the geometry version (addStream), so the cached buffer is rewritten once a
        // frame when it changed and shared by every pass that draws it (shadow, reflection, main):
        // cheaper than streaming it through the ring once per pass.
        if (const auto* ps = dynamic_cast<const osgParticle::ParticleSystem*>(drawable))
        {
            recordParticles(state, *ps);
            return;
        }
        // WG7: the sun's occlusion queries (an osg::Geometry too: before the generic branch).
        if (const auto* qg = dynamic_cast<const osg::QueryGeometry*>(drawable))
        {
            recordQuery(info, *qg);
            return;
        }
        // WG11: the GUI drawable's batches, state applied per batch as on GL (myguiwebgpu.hpp).
        if (nameHas(drawable, "MyGUIPlatform") && MyGUIPlatform::WebGpu::draw(info, drawable))
            return;
        // OT3-248: Debug::DebugDrawer's DebugCustomDraw (renderingmanager.cpp, always in the scene
        // under Mask_Debug) draws only what DebugDrawer::drawCube/drawSphere/addLine queued, with
        // raw glUniform3f calls. Nothing in this tree queues anything (no caller of
        // RenderingManager::getDebugDrawer or of those methods; the bullet/navmesh/pathgrid debug
        // views are ordinary geometry, recorded as such), so on GL it draws zero lines and no
        // shapes: skipping it draws exactly the same. A future caller must record it here.
        if (nameHas(drawable, "DebugCustomDraw"))
            return;
        if (const auto* g = dynamic_cast<const osg::Geometry*>(drawable))
        {
            if (recordGeometry(state, *g, false) && rttOpen)
                ++rttDraws;
            return;
        }
        logOnce(typeid(*drawable).name(), std::string("[gpu] not recorded: ") + typeid(*drawable).name());
    }

    // ---- terrain composite maps (OT3-248) -------------------------------------------------------
    // terrain_composite.vert has no projection (gl_ModelViewMatrix * gl_Vertex, the composite
    // camera's identity matrices), so the texture pass's y flip goes into the model-view matrix.
    class CompositeInputs : public StateInputs
    {
    public:
        CompositeInputs(osg::State& state, const PassConvention& conv)
            : StateInputs(state, conv)
        {
            mSpecial = true; // OT3-1025: special() has the flipped model-view
            osg::Matrixd mv = state.getModelViewMatrix();
            if (conv.flipY)
                flipClipYColumn(mv.ptr());
            for (int i = 0; i < 16; ++i)
                mModelViewFlipped[i] = static_cast<float>(mv.ptr()[i]);
        }

    protected:
        bool special(std::string_view name, UniformValue& out) const override
        {
            if (name == "osg_ModelViewMatrix")
            {
                out.floats = mModelViewFlipped;
                out.ints = nullptr;
                out.count = 16;
                return true;
            }
            return false;
        }

    private:
        float mModelViewFlipped[16];
    };

    // What CompositeMapRenderer::compile draws into an FBO on GL: every remaining layer pass of the
    // map (a textured quad per pass, the pass's StateSet pushed on the composite camera's state),
    // here into the map's WebGPU texture, then its mip chain once finished. The caller
    // (drawImplementation) keeps GL's queues and time budget.
    void Recorder::recordCompositeMap(osg::RenderInfo& info, Terrain::CompositeMap& map)
    {
        Scene& scene = Scene::instance();
        osg::State& state = *info.getState();
        osg::Texture2D* texture = map.mTexture.get();
        if (texture && gCompositeTextures.insert(texture).second)
        {
            ++gTextureMemoGen; // OT3-1023: a memoized "not composite" for it is stale
            observer().watch(texture);
        }
        const TextureSource* dst = textureSource(texture);
        const CompositePassPlan plan
            = planCompositePass(map.mCompiled, map.mDrawables.size(), dst && dst->sampler.mipmapped);
        if (!dst || !dst->renderTarget)
        {
            logOnce("composite:nodst", "[gpu] terrain composite map without a render target texture: not recorded");
            map.mCompiled = map.mDrawables.size();
            map.mDrawables.clear();
            return;
        }
        if (!plan.record)
            return;

        // The composite camera's pass (if open) ends; the next camera's draw reopens its own.
        scene.endPass();
        passOpen = false;
        oneShots.end(scene.waitingDraws());
        PassTarget t;
        t.id = dst->id;
        t.surface = false;
        t.color = { dst };
        t.width = dst->width;
        t.height = dst->height;
        t.clearColor = plan.clear;
        for (float& c : t.clearRGBA)
            c = 0.f;
        scene.beginPass(t);
        const PassConvention passConv = passConvention(t);

        const osg::StateSet* leaf = gLeaf; // the renderer's own leaf; each pass pushes its StateSet
        gLeaf = nullptr;
        for (std::size_t i = map.mCompiled; i < map.mDrawables.size(); ++i)
        {
            osg::ref_ptr<osg::Drawable> drw = map.mDrawables[i];
            osg::StateSet* stateset = drw ? drw->getStateSet() : nullptr;
            if (stateset)
                state.pushStateSet(stateset);
            state.apply();
            DrawSource d;
            const auto* g = drw ? dynamic_cast<const osg::Geometry*>(drw.get()) : nullptr;
            if (g && programSources(state, d))
            {
                // Streamed through the frame's ring: each quad draws once, no buffer per quad.
                fillGeometry(d, *g, true);
                d.gl = glStateOf(state);
                CompositeInputs inputs(state, passConv);
                d.inputs = &inputs;
                const std::uint64_t waiting = scene.waitingDraws();
                scene.draw(d);
                if (scene.waitingDraws() != waiting)
                {
                    // OT3-2084: this layer's pipeline is still compiling. The layers blend in order, so
                    // the map stops here and stays queued (compositemaprenderer.cpp puts a map back that
                    // is not finished); drawn on without it, the far land lacked the layer for good.
                    if (stateset)
                        state.popStateSet();
                    oneShots.frameWaits(); // OT3-1526: nor is a minimap tile that shows this land
                    break;
                }
            }
            else
                logOnce("composite:pass", "[gpu] terrain composite pass without geometry or program: skipped");
            if (stateset)
                state.popStateSet();
            ++map.mCompiled;
            keepUntilSubmit.push_back(std::move(map.mDrawables[i]));
        }
        gLeaf = leaf;
        scene.endPass();
        const bool complete = plan.complete && map.mCompiled == map.mDrawables.size();
        if (complete)
            map.mDrawables = std::vector<osg::ref_ptr<osg::Drawable>>();
        if (complete && plan.generateMips)
            scene.generateMips(dst);
        logOnce("composite:first", "[gpu] terrain composite maps recorded into WebGPU textures");
    }

    void Recorder::recordCompositeRenderer(osg::RenderInfo& info, const osg::Drawable& renderer)
    {
        if (!ensureFrame(info))
            return; // no surface this frame: the queues stay as they are for the next one
        // drawImplementation: GL's time budget and immediate/compile queues; compile() calls
        // Terrain::WebGpu::compileCompositeMap -> recordCompositeMap for each map it takes.
        renderer.drawImplementation(info);
    }

    // ---- OT3-984: the opaque depth ----------------------------------------------------------------
    // GL (mwrender/transparentpass.cpp): TransparentDepthBinCallback blits FBO_Primary's depth into
    // FBO_OpaqueDepth (this frame's Tex_OpaqueDepth) and then draws the transparent bin; soft
    // particles (shadervisitor.cpp puts the `opaqueDepthTex` uniform on their stateset) and the
    // distortion bin (postprocessor.cpp puts it on the bin's stateset) sample that copy. The blit is
    // raw GL the recording never sees, so on WebGPU Tex_OpaqueDepth was a zero-filled target (the
    // far plane under reverse-Z): soft particles never faded, the distortion mask never occluded.
    const std::string kOpaqueDepthUniform = "opaqueDepthTex";
    MWRender::PostProcessor* postProcessorOf(const osg::Camera* cam); // WG10, below

    bool binHasDraws(const osgUtil::RenderBin* b)
    {
        return b
            && (!b->getRenderLeafList().empty() || !b->getStateGraphList().empty() || !b->getRenderBinList().empty());
    }

    // A bin (or one nested in it) whose own stateset carries the uniform and that has draws: the
    // distortion bin (RenderBin_Distortion) when mod geometry is in it; vanilla: its dummy node only.
    bool binLevelSamplesOpaqueDepth(const osgUtil::RenderBin* b)
    {
        if (!b)
            return false;
        if (b->getStateSet() && b->getStateSet()->getUniform(kOpaqueDepthUniform)
            && (!b->getRenderLeafList().empty() || !b->getStateGraphList().empty()))
            return true;
        for (const auto& entry : b->getRenderBinList())
            if (binLevelSamplesOpaqueDepth(entry.second.get()))
                return true;
        return false;
    }

    // Such a bin among the stage's bins drawn after bin number `after` (the transparent bin's). A
    // distortion bin nested elsewhere is caught by recordDistortionBin, which copies then.
    bool laterBinSamplesOpaqueDepth(const osgUtil::RenderStage* stage, int after)
    {
        for (const auto& entry : stage->getRenderBinList())
            if (entry.first > after && binLevelSamplesOpaqueDepth(entry.second.get()))
                return true;
        return false;
    }

    // Whether a draw of the transparent bin (its leaves, its state graphs, the bins nested in it)
    // samples opaqueDepthTex: a stateset on the leaf's StateGraph path carries the uniform (each
    // StateGraph node is asked once per frame: AncestorFlagScan).
    bool binSamplesOpaqueDepth(const osgUtil::RenderBin* b, AncestorFlagScan<osgUtil::StateGraph>& scan)
    {
        if (!b)
            return false;
        if (b->getStateSet() && b->getStateSet()->getUniform(kOpaqueDepthUniform))
            return binHasDraws(b);
        auto parent = [](const osgUtil::StateGraph* g) -> const osgUtil::StateGraph* { return g->_parent; };
        auto has = [](const osgUtil::StateGraph* g) {
            const osg::StateSet* ss = g->getStateSet();
            return ss && ss->getUniform(kOpaqueDepthUniform) != nullptr;
        };
        for (const osgUtil::RenderLeaf* leaf : b->getRenderLeafList())
            if (leaf && leaf->_parent && scan.test(leaf->_parent, parent, has))
                return true;
        for (const osgUtil::StateGraph* g : b->getStateGraphList())
            if (g && !g->_leaves.empty() && scan.test(g, parent, has))
                return true;
        for (const auto& entry : b->getRenderBinList())
            if (binSamplesOpaqueDepth(entry.second.get(), scan))
                return true;
        return false;
    }

    // The copy itself, at the point it is called (the scene camera's pass is opened first if it is
    // not), and the redirect for the draws that follow. True when written.
    bool Recorder::writeOpaqueDepth(osg::RenderInfo& info, const osg::Texture* target)
    {
        if (!target || !ensureFrameAndPass(info))
            return false;
        const TextureSource* written = Scene::instance().copyOpaqueDepth();
        if (!written)
            return false;
        gOpaqueDepth.mark.mark(target, frame);
        gOpaqueDepth.written = written;
        logOnce("opaquedepth:first",
            "[gpu] opaque depth written before the transparent bin (soft particles, distortion)");
        return true;
    }

    void Recorder::copyOpaqueDepth(osgUtil::RenderBin* bin, osg::RenderInfo& info, const osg::Texture* target)
    {
        if (!bin)
            return;
        opaqueDepthScan.clear();
        const bool wanted = binSamplesOpaqueDepth(bin, opaqueDepthScan)
            || (bin->getStage() && laterBinSamplesOpaqueDepth(bin->getStage(), bin->getBinNum()));
        if (!wanted)
            return; // no soft particle, no distortion draw: no split, no copy (draws bind Tex_OpaqueDepth as before)
        writeOpaqueDepth(info, target);
    }

    // ---- OT3-963: the distortion bin ------------------------------------------------------------
    // GL (mwrender/distortion.cpp): DistortionCallback binds FBO_Distortion, clears it to (0,0,0,1),
    // draws the bin, rebinds FBO_Primary. Here: the scene camera's pass is opened first if it is not
    // (its clears happen before the bin, as on GL), then Scene::beginInnerPass ends it and opens this
    // frame's Tex_Distortion, cleared the same way; the bin's leaves record into that pass (their
    // RecorderCallback sees the same camera with its pass open); endInnerPass reopens the camera's
    // pass with loads. An empty bin (vanilla: only postprocessor.cpp's dummy node) splits nothing and
    // the post chain reads the neutral texture, what the cleared target would hold. The bin is never
    // drawn into the scene pass.
    void Recorder::recordDistortionBin(
        osgUtil::RenderBin* bin, osg::RenderInfo& info, osgUtil::RenderLeaf*& previous, const osg::Texture* target)
    {
        if (!bin)
            return;
        const bool hasDraws
            = !bin->getRenderLeafList().empty() || !bin->getStateGraphList().empty() || !bin->getRenderBinList().empty();
        if (!hasDraws)
            return; // every vanilla frame: no pass, no lookup (the chain reads the neutral texture)
        if (!ensureFrameAndPass(info))
            return;
        Scene& scene = Scene::instance();
        const TextureSource* dst = target ? textureSource(target) : nullptr;
        const DistortionPassPlan plan = planDistortionPass(hasDraws, dst && dst->renderTarget, false);
        if (plan.logNoTarget)
            logOnce("distortion:nodst", "[gpu] distortion bin without a render target texture: not recorded");
        if (!plan.split)
            return;
        // OT3-984: the bin's opaqueDepthTex. Copied before the transparent bin when there was one
        // this frame (copyOpaqueDepth looks ahead to this bin); else here, before the bin's pass.
        if (MWRender::PostProcessor* pp = postProcessorOf(info.getCurrentCamera()))
        {
            const osg::Texture* opaque = pp->getTexture(MWRender::PostProcessor::Tex_OpaqueDepth, frame % 2).get();
            if (opaque && !gOpaqueDepth.mark.holds(opaque, frame))
                writeOpaqueDepth(info, opaque);
        }
        PassTarget t;
        t.id = dst->id;
        t.surface = false;
        t.color = { dst };
        t.width = dst->width;
        t.height = dst->height;
        t.clearColor = true;
        t.clearRGBA[0] = t.clearRGBA[1] = t.clearRGBA[2] = 0.f;
        t.clearRGBA[3] = 1.f; // glClearColor(0, 0, 0, 1)
        if (!scene.beginInnerPass(t))
        {
            logOnce("distortion:pass", "[gpu] distortion bin: its target pass could not be opened: not recorded");
            return;
        }
        // The camera's convention (a texture pass: rows in GL order, the engine's own depth) is the
        // inner pass's too; kept explicit in case the camera's ever differs.
        const PassConvention cameraConv = conv;
        conv = passConvention(t);
        bin->drawImplementation(info, previous);
        conv = cameraConv;
        scene.endInnerPass();
        distortionMark.mark(target, frame);
        logOnce("distortion:first", "[gpu] distortion bin recorded into its target (" + std::to_string(t.width) + "x"
                + std::to_string(t.height) + ")");
    }

    // ---- WG10 post-processing (OT3-252) ---------------------------------------------------------
    static_assert(MWRender::PostProcessor::Unit_LastShader == omw::wg::post::kUnitLastShader
            && MWRender::PostProcessor::Unit_LastPass == omw::wg::post::kUnitLastPass
            && MWRender::PostProcessor::Unit_Depth == omw::wg::post::kUnitDepth
            && MWRender::PostProcessor::Unit_EyeAdaptation == omw::wg::post::kUnitEyeAdaptation
            && MWRender::PostProcessor::Unit_Normals == omw::wg::post::kUnitNormals
            && MWRender::PostProcessor::Unit_Distortion == omw::wg::post::kUnitDistortion,
        "wg_post.hpp's sampler units are PostProcessor::TextureUnits");

    // The viewer's camera carries the PostProcessor as user data (postprocessor.cpp ctor).
    MWRender::PostProcessor* postProcessorOf(const osg::Camera* cam)
    {
        return cam ? dynamic_cast<MWRender::PostProcessor*>(const_cast<osg::Referenced*>(cam->getUserData())) : nullptr;
    }

    PostSceneConfig postSceneConfig(MWRender::PostProcessor& pp, unsigned frameNumber)
    {
        PostSceneConfig c;
        c.width = static_cast<std::uint32_t>(std::max(1, pp.renderWidth()));
        c.height = static_cast<std::uint32_t>(std::max(1, pp.renderHeight()));
        const osg::ref_ptr<osg::Texture> scene = pp.getTexture(MWRender::PostProcessor::Tex_Scene, frameNumber % 2);
        c.colourInternalFormat = scene ? static_cast<std::uint32_t>(scene->getInternalFormat()) : Gl::RGBA8;
        // On WebGL2 this setting drives SSAA (renderingmanager.cpp); on WebGPU it is also real MSAA,
        // under post-processing too (wg_post planMsaa: 0/1 -> 1 sample, anything else -> 4).
        c.requestedSamples = Settings::Manager::getInt("antialiasing", "Video"); // = Settings::video().mAntialiasing
        // No normals target: the engine never asks for one on the web (PostProcessor nulls
        // glDisablei, so mNormalsSupported and mNormals stay false and the scene shaders are
        // compiled, and baked by WG5, with disableNormals=1: nothing writes a second output).
        c.normals = false;
        // OT3-922: the scene pass keeps the engine's depth per draw; in the browser that is reverse-Z
        // (the camera clears to 0, AutoDepth tests GEQUAL), so the MSAA depth resolve keeps the max.
        c.reversedZ = SceneUtil::AutoDepth::isReversed();
        return c;
    }

    bool Recorder::beginPostScene(osg::Camera* cam, osg::State& state, const PassTarget& t)
    {
        MWRender::PostProcessor* pp = t.surface ? postProcessorOf(cam) : nullptr;
        if (!pp)
            return false;
        Scene::instance().beginPostScenePass(t, postSceneConfig(*pp, frame));
        conv = PassConvention();
        conv.reversedZ = false; // no bridge-imposed reverse: GL's own per draw (OT3-922)
        conv.flipY = true; // a texture pass: rows in GL order, as post reads them
        logOnce("post:scene", "[gpu] post: the scene renders into the post targets");
        (void)state;
        return true;
    }

    // One omwfx pass's inputs: the state's (uniforms, technique textures) with the post targets on
    // the PostProcessor units (wg_post sourceForUnit) and omw_wgFlipY for the target.
    class PostInputs : public StateInputs
    {
    public:
        PostInputs(osg::State& state, const PassConvention& conv, const omw::wg::post::PassIO& io,
            const TextureSource* distortion)
            : StateInputs(state, conv)
            , mIo(io)
            , mFlip(omw::wg::post::clipFlipFor(io.dst))
            , mDistortion(distortion)
        {
            mSpecial = true; // OT3-1025: special() has omw_wgFlipY
        }

    protected:
        bool special(std::string_view name, UniformValue& out) const override
        {
            if (name == "omw_wgFlipY")
            {
                out.floats = &mFlip;
                out.ints = nullptr;
                out.count = 1;
                return true;
            }
            return false;
        }

    public:
        const TextureSource* texture(std::uint32_t unit) const override
        {
            using omw::wg::post::UnitSource;
            const UnitSource src = omw::wg::post::sourceForUnit(unit, mIo, false, mDistortion != nullptr);
            if (src == UnitSource::State)
                return StateInputs::texture(unit);
            if (src == UnitSource::White)
                return nullptr;
            if (src == UnitSource::Distortion)
                return mDistortion; // OT3-963: the target recordDistortionBin drew this frame
            return Scene::instance().postTexture(src);
        }

    private:
        omw::wg::post::PassIO mIo;
        float mFlip;
        const TextureSource* mDistortion; // null: the neutral texture
    };

    // The canvas's fullscreen triangle (pingpongcanvas.cpp), fed as osg_Vertex and as the omwfx
    // passes' generic attribute 0 (_omw_Vertex: OSG's aliasing binds both to location 0 on GL).
    const float kPostTriangle[6] = { -1.f, -1.f, -1.f, 3.f, 3.f, -1.f };
    const char kPostCanvasId = 0;

    // The texture an omwfx pass with a render_target draws into: its FBO's colour attachment (what
    // GL draws into and the later passes sample), else SubPass::mRenderTexture (a clone; see
    // recordPostPass).
    const osg::Texture* postRenderTarget(const Fx::DispatchNode::SubPass& pass)
    {
        if (pass.mRenderTarget)
            if (const osg::Texture* t = pass.mRenderTarget->getAttachment(osg::Camera::COLOR_BUFFER0).getTexture())
                return t;
        return pass.mRenderTexture.get();
    }

    const osg::Program* stateSetProgram(const osg::StateSet* ss)
    {
        return ss ? dynamic_cast<const osg::Program*>(ss->getAttribute(osg::StateAttribute::PROGRAM)) : nullptr;
    }

    void Recorder::recordPostPass(osg::State& state, const Fx::DispatchNode::SubPass& pass,
        const omw::wg::post::PassIO& io, const TextureSource* distortion)
    {
        namespace post = omw::wg::post;
        Scene& scene = Scene::instance();
        state.pushStateSet(pass.mStateSet);
        state.apply();
        DrawSource d;
        PassTarget t;
        bool ok = programSources(state, d);
        if (io.dst == post::Canvas)
        {
            t.id = &kPostCanvasId;
            t.surface = true;
            t.clearColor = true; // the fullscreen triangle covers it
        }
        else
        {
            t.surface = false;
            const TextureSource* dst = nullptr;
            if (io.dst == post::OwnRenderTarget)
            {
                // The FBO's colour attachment first: it is the texture GL draws into and the one the
                // later passes sample (the technique's render target, which postprocessor.cpp binds as
                // the rt1..rt3 samplers and the canvas's dirty list sizes and clears). The canvas's
                // SubPass::mRenderTexture is a CLONE of it: PostProcessor::setPasses copies its
                // template, and Fx::DispatchNode::SubPass's copy constructor makes a new Texture2D
                // while the FBO and the statesets are copied shallow. Drawing into the clone left every
                // render target a pass samples at its clear colour, so bloomlinear (RT_NoMipmap ->
                // RT_Horizontal -> RT_Vertical) added nothing on WebGPU (OT3-252: the sky band
                // brightened 4.9-6.7 on WebGL2 and 0 on WebGPU, s1010/s1012 on webgpu-b7c6786).
                const osg::Texture* rt = postRenderTarget(pass);
                dst = textureSource(rt);
            }
            else
                dst = scene.postTexture(post::sourceForTarget(io.dst));
            if (dst)
            {
                t.id = dst->id;
                t.color = { dst };
                t.width = dst->width;
                t.height = dst->height;
            }
            else
                ok = false;
        }
        if (ok)
        {
            scene.beginPass(t);
            VertexStream pos;
            pos.slot = VertexSlot::Position;
            pos.data = kPostTriangle;
            pos.count = 3;
            pos.glType = Gl::FLOAT;
            pos.components = 2;
            VertexStream attrib0 = pos;
            attrib0.slot = VertexSlot::Attrib;
            attrib0.index = 0;
            d.streams = { pos, attrib0 };
            d.geometryId = kPostTriangle;
            d.geometryVersion = 1;
            PrimitiveSource prim;
            prim.id = kPostTriangle;
            prim.glMode = Gl::TRIANGLES;
            prim.count = 3;
            d.primitives.push_back(prim);
            d.gl = glStateOf(state);
            PostInputs inputs(state, passConvention(t), io, distortion);
            d.inputs = &inputs;
            scene.draw(d);
            scene.endPass();
            // A mipmapped render target (omwfx `mipmaps = true`) gets glGenerateMipmap on GL; here it
            // keeps one level (none of the four shipped techniques asks for mips).
        }
        state.popStateSet();
        state.apply();
    }

    void Recorder::recordPostCanvas(osg::RenderInfo& info, const MWRender::PingPongCanvas& canvasConst)
    {
        namespace post = omw::wg::post;
        if (!ensureFrame(info))
            return;
        Scene& scene = Scene::instance();
        osg::State& state = *info.getState();
        // The chain opens its own passes; the HUD camera's next drawable (if any) reopens its pass
        // on the canvas with load ops.
        scene.endPass();
        camera = info.getCurrentCamera();
        passOpen = false;

        auto& canvas = const_cast<MWRender::PingPongCanvas&>(canvasConst); // its GL draw mutates the same members
        osg::Camera* master = info.getView() ? info.getView()->getCamera() : nullptr;
        MWRender::PostProcessor* pp = postProcessorOf(master);
        if (!pp)
        {
            logOnce("post:nopp", "[gpu] post: a PingPongCanvas without the viewer's PostProcessor: not recorded");
            return;
        }
        const PostSceneConfig cfg = postSceneConfig(*pp, frame);
        if (!scene.postSceneRendered())
        {
            // The scene camera drew nothing this frame: its GL FBO would still be cleared.
            scene.beginPostScenePass(targetFor(master, state, &info), cfg);
            scene.endPass();
        }
        scene.resolvePostDepth();

        const Fx::DispatchArray& nodes = canvas.getPasses();
        std::vector<unsigned> flags;
        for (const Fx::DispatchNode& n : nodes)
            flags.push_back(static_cast<unsigned>(n.mFlags));
        const std::vector<std::size_t> filtered
            = post::filterTechniques(flags, static_cast<unsigned>(canvas.*get(CanvasMaskTag{})));
        if (post::copyOnly(canvas.*get(CanvasPostprocessingTag{}), filtered.size()))
        {
            scene.presentPostScene();
            return;
        }

        // What drawImplementation does first: size (and clear) the render targets PostProcessor
        // created or resized, relative to the scene size.
        auto& dirty = canvas.*get(CanvasDirtyAttachmentsTag{});
        for (const Fx::Types::RenderTarget& a : dirty)
        {
            const auto [w, h] = a.mSize.get(static_cast<int>(cfg.width), static_cast<int>(cfg.height));
            a.mTarget->setTextureSize(w, h);
            if (a.mMipMap)
                a.mTarget->setNumMipmapLevels(osg::Image::computeNumberOfMipmapLevels(w, h));
            a.mTarget->dirtyTextureObject();
            if (const TextureSource* src = textureSource(a.mTarget.get()))
            {
                PassTarget t;
                t.id = src->id;
                t.surface = false;
                t.color = { src };
                t.width = src->width;
                t.height = src->height;
                t.clearColor = true;
                for (int k = 0; k < 4; ++k)
                    t.clearRGBA[k] = a.mClearColor[k];
                scene.beginPass(t);
                scene.endPass();
            }
        }
        dirty.clear();

        // Every pass's modules first: a miss shows the plain scene this frame rather than a chain
        // with holes (logged once per module, recorded in __omwWgslMisses).
        std::vector<std::vector<post::PassDesc>> techniques;
        bool modules = true;
        for (std::size_t index : filtered)
        {
            std::vector<post::PassDesc> passes;
            for (const Fx::DispatchNode::SubPass& p : nodes[index].mPasses)
            {
                passes.push_back(post::PassDesc{ p.mRenderTarget.valid() });
                const osg::Program* program = stateSetProgram(p.mStateSet.get());
                const osg::Shader* vs = nullptr;
                const osg::Shader* fs = nullptr;
                for (unsigned i = 0; program && i < program->getNumShaders(); ++i)
                {
                    const osg::Shader* sh = program->getShader(i);
                    if (sh && sh->getType() == osg::Shader::VERTEX)
                        vs = sh;
                    else if (sh && sh->getType() == osg::Shader::FRAGMENT)
                        fs = sh;
                }
                if (!vs || !fs
                    || !scene.modulesAvailable(shaderSource(shaderInfo(vs, state), vs), shaderSource(shaderInfo(fs, state), fs)))
                    modules = false;
            }
            techniques.push_back(std::move(passes));
        }
        if (!modules)
        {
            logOnce("post:miss", "[gpu] post: an omwfx pass has no WGSL module: the scene is shown without post-processing");
            scene.presentPostScene();
            return;
        }

        // OT3-963: omw_SamplerDistortion is this frame's Tex_Distortion (what PingPongCanvas binds on
        // GL) when recordDistortionBin drew into it this frame; otherwise the neutral texture.
        const osg::Texture* distortionTex = pp->getTexture(MWRender::PostProcessor::Tex_Distortion, frame % 2).get();
        const TextureSource* distortion
            = distortionMark.holds(distortionTex, frame) ? textureSource(distortionTex) : nullptr;
        // The chain, once; false when a pass drew nothing. OT3-3672: with smoothFirst its last pass draws a ping-pong
        // target of the world's size, which is then stretched over the canvas.
        const auto chain = [&](bool smoothFirst) {
            int smoothed = post::Scene;
            const std::vector<post::PassIO> plan = post::planPingPong(techniques, smoothFirst ? &smoothed : nullptr);
            scene.ensurePostWork(post::workMask(plan)); // OT3-3639: also the target smoothFirst ends in
            const std::uint64_t skipped = scene.deferredDraws();
            std::size_t k = 0;
            for (std::size_t index : filtered)
            {
                const Fx::DispatchNode& node = nodes[index];
                state.pushStateSet(node.mRootStateSet);
                state.apply();
                for (const Fx::DispatchNode::SubPass& p : node.mPasses)
                    recordPostPass(state, p, plan[k++], distortion);
                state.popStateSet();
            }
            if (scene.deferredDraws() != skipped)
                return false;
            return !smoothFirst || scene.presentPostScene(smoothed);
        };
        // The last pass into a texture is another pipeline than the same pass onto the canvas. While that one compiles
        // (the player moved the render scale), the chain is drawn as without the option rather than not at all.
        const bool smooth = canvas.smoothsFirst(filtered, scene.postSceneScaled()) && chain(true);
        if (!smooth && !chain(false))
        {
            // OT3-2100: a pass has no pipeline yet (it compiles off the main thread, OT3-1789) and drew
            // nothing. The last one had cleared the canvas to black, a middle one left the next pass an old
            // texture. The scene covers both, as for a missing module, until the pipelines are there.
            logOnce("post:wait", "[gpu] post: a pass is still compiling: the scene is shown without post-processing");
            scene.presentPostScene();
            return;
        }
        if (smooth)
            logOnce("post:smooth", "[gpu] post: edges smoothed at the world's size, then enlarged");
        logOnce("post:chain", "[gpu] post: omwfx chain recorded (" + std::to_string(filtered.size()) + " techniques)");
    }

    // ---- hooks into OSG --------------------------------------------------------------------------
    // A draw callback that reads the framebuffer instead of drawing. The class is defined inside
    // screenshotmanager.cpp, so it is matched by its type name (openmw/ is not edited).
    bool isReadbackCallback(const osg::Drawable::DrawCallback& cb)
    {
        return std::strstr(typeid(cb).name(), "ReadImageFromFramebufferCallback") != nullptr;
    }

    class RecorderCallback final : public osg::Drawable::DrawCallback
    {
    public:
        RecorderCallback(osg::Drawable::DrawCallback* original, const osg::Drawable* owner)
            : mOriginal(original)
            , mOwner(owner)
            , mReadback(original && isReadbackCallback(*original)) // OT3-983: once, not per draw
        {
        }
        ~RecorderCallback() override
        {
            keepOwners().remove(this);
            mKeep.forEach([](KeepSlot& slot) { dropKeepReplay(slot.record); }); // never replayed once the drawable goes
        }

        void drawImplementation(osg::RenderInfo& info, const osg::Drawable* drawable) const override
        {
            if (Scene::instance().ready())
            {
                // WG12 (OT3-254): the save thumbnail's reader (screenshotmanager.cpp
                // ReadImageFromFramebufferCallback, on an empty drawable at the HUD camera's bin 100)
                // draws nothing: it calls glReadPixels, which on WebGPU answers from the canvas grab
                // (wg_readpixels.cpp). Run it, or ScreenshotManager::screenshot gets no pixels.
                if (mReadback)
                {
                    // OT3-254: served the pre-GUI grab (the scene without the save menu over it).
                    omw::wg::readback::beginThumbnailRead();
                    mOriginal->drawImplementation(info, drawable);
                    omw::wg::readback::endThumbnailRead();
                    return;
                }
                gLeaf = mLeaf.get();
                gRecorder.record(info, drawable);
                gLeaf = nullptr;
                return;
            }
            // The page did not start WebGPU (or the device is gone): exactly the GL draw.
            // OT3-983: a GL draw may clear a program's applied uniforms without a link
            // (Debug::DebugCustomDraw's resetAppliedUniforms): the per-program slots start over.
            omw::wg::glquiet::LinkCounter<osg::GLExtensions>::bump();
            if (mOriginal.valid())
                mOriginal->drawImplementation(info, drawable);
            else
                drawable->drawImplementation(info);
        }

        // The StateSet RenderLeaf::render applies last (see gLeaf), from the latest cull.
        // OT3-1029: assigned only when it changed (a ref_ptr assignment takes OSG's reference mutex
        // twice; every culled drawable, every cull).
        void setLeaf(const osg::StateSet* leaf)
        {
            if (mLeaf.get() != leaf)
                mLeaf = leaf;
        }

        bool readback() const { return mReadback; }

        omw::wg::count::Kind countAs = omw::wg::count::Kind::Other; // OT3-2583: from the latest cull, ?wgcount=1 only

        // Finding 1422 (wg_keep.hpp ownCallback): the drawable it was made for, an address to compare and no more.
        const osg::Drawable* owner() const { return mOwner; }
        osg::Drawable::DrawCallback* original() const { return mOriginal.get(); }

        // OT3-1029 (round 11): the kept-draw record of this drawable's next leaf with this chain structure in
        // `camera`'s pass this frame (a drawable drawn under several states, by several cameras, or several
        // times under one state has one each: wg_keep.hpp SlotTable). Null: none.
        KeepSlot* keepSlot(std::uint64_t structure, const osg::Camera* camera) const
        {
            if (mKeep.size() == 0)
                keepOwners().add(this);
            return mKeep.take(structure, camera, gKeepFrame, [&](KeepSlot& slot) {
                flushKeepReplay(slot.record);
                slot.structure = structure;
                slot.record.valid = false;
                slot.scene.valid = false;
                slot.backoff = omw::wg::keep::Backoff();
                slot.why = omw::wg::perf::Unkept::New;
            });
        }

        // OT3-1875: the drawables with records. Those of leaves not drawn for kKeepAge frames go (a record is
        // several KiB: a cell walked out of kept all of its until its meshes left the resource cache), an
        // eighth of the drawables every 8 frames. Locked: a drawable may be freed on the unref thread.
        static constexpr std::uint64_t kKeepAge = 120;
        struct KeepOwners
        {
            std::mutex mutex;
            std::vector<const RecorderCallback*> list;
            void add(const RecorderCallback* cb)
            {
                const std::lock_guard<std::mutex> lock(mutex);
                if (cb->mOwnerAt != kNoOwner)
                    return;
                cb->mOwnerAt = list.size();
                list.push_back(cb);
            }
            void remove(const RecorderCallback* cb)
            {
                const std::lock_guard<std::mutex> lock(mutex);
                if (cb->mOwnerAt == kNoOwner)
                    return;
                list[cb->mOwnerAt] = list.back();
                list[cb->mOwnerAt]->mOwnerAt = cb->mOwnerAt;
                list.pop_back();
                cb->mOwnerAt = kNoOwner;
            }
        };
        static KeepOwners& keepOwners()
        {
            static KeepOwners* const owners = new KeepOwners; // never destroyed: drawables may outlive it at exit
            return *owners;
        }
        static void sweepKept()
        {
            if (gKeepFrame & 7)
                return;
            // Freed after the lock: what a record holds may be the last reference to another drawable.
            std::vector<std::unique_ptr<KeepSlot>> gone;
            {
                KeepOwners& owners = keepOwners();
                const std::lock_guard<std::mutex> lock(owners.mutex);
                for (std::size_t i = (gKeepFrame >> 3) & 7; i < owners.list.size(); i += 8)
                    owners.list[i]->mKeep.sweep(gKeepFrame, kKeepAge, gone);
            }
            for (const auto& slot : gone)
                flushKeepReplay(slot->record);
        }

        // OT3-1029 (round 11): the drawable's geometry stamp, once a pass (its leaves in the pass share it).
        std::uint64_t keepStamp(const osg::Geometry& g) const
        {
            return mStamp.of(gKeepSerial, [&] { return geometryStamp(g); });
        }

    private:
        osg::ref_ptr<osg::Drawable::DrawCallback> mOriginal;
        const osg::Drawable* const mOwner;
        const bool mReadback;
        osg::ref_ptr<const osg::StateSet> mLeaf;
        mutable omw::wg::keep::SlotTable<KeepSlot> mKeep;
        static constexpr std::size_t kNoOwner = ~std::size_t(0);
        mutable std::size_t mOwnerAt = kNoOwner; // in KeepOwners::list
        mutable omw::wg::keep::PassStamp mStamp;
    };

    void sweepKeptDraws()
    {
        RecorderCallback::sweepKept();
    }

    // OT3-983: the drawable's callback as the recorder's, or null. Called twice per culled drawable
    // per cull (every camera: shadow cascades, water, the scene): RecorderCallback is final, so its
    // exact type answers what a dynamic_cast through osg::Callback's virtual base would.
    RecorderCallback* recorderOf(osg::Drawable::DrawCallback* cb)
    {
        return cb && typeid(*cb) == typeid(RecorderCallback) ? static_cast<RecorderCallback*>(cb) : nullptr;
    }

    // Finding 1422: the drawable's own, not the one of the mesh it was copied from. At its cull, on the thread that draws.
    void ownRecorder(osg::Drawable& drawable)
    {
        omw::wg::keep::ownCallback(drawable, recorderOf,
            [](osg::Drawable::DrawCallback* original, const osg::Drawable* owner) { return new RecorderCallback(original, owner); });
    }

    // ---- OT3-1029: the WebGPU draw traversal's own leaf -------------------------------------------
    // What osgUtil::RenderLeaf::render does for every drawn leaf, minus what only GL ever read:
    //   - the builtin matrix uniforms. State::applyModelViewMatrix/applyProjectionMatrix set
    //     osg_ModelViewMatrix, osg_ProjectionMatrix, the MVP (a product) and the normal matrix (an
    //     inverse) for every leaf, and applyModelViewAndProjectionUniformsIfRequired applies all four
    //     to the program (four PerContextProgram::apply, eight map searches). The bridge answers the
    //     builtins from the State's matrices itself (StateInputs::builtin) and the quiet stubs drop
    //     their glUniform* calls, so here only the matrices are set. The uniforms are refreshed before
    //     OSG's own leaf runs again (gBuiltinsStale), as its applyModelViewMatrix would have left them.
    //   - the two std::map searches of each uniform applied: State::apply(const StateSet*) is OSG's
    //     (FastState::applyFast, copied from deps/src/osg State.cpp 3.6.5), its uniform walk picks
    //     OSG's uniform for every name (wg_leaf.hpp MergeById: by name id, no string comparisons; the
    //     order of applies differs, nothing applied does), and each PerContextProgram::apply finds the location and
    //     the last-applied entry through a slot per (program, name id) filled once per program link
    //     (wg_leaf.hpp applyThrough; gLinkCounter's epoch, as the bridge's uniform slots). The same
    //     glUniform* calls in the same order, the same last-applied list.
    // Only while the scene records and the hidden context is quiet (fastLeafNow): before that, and on
    // any other page or after a loss, OSG's own render. ?wgleaf=0 / __omwWgpuLeaf = false: OSG's.
    using omw::fastuniforms::AppliedEntry;

    // OT3-1029 (round 11): a kept draw's applies, into its program's last-applied list (wg_keep.hpp
    // replayApplies) with the WebGPU leaf's record of each (LocationGenerations), unless a link since
    // rebuilt the list. Only within the frame the draw was kept in (the frame's end flushes them all).
    void flushKeepReplay(omw::wg::keep::Record& r)
    {
        if (!r.pending)
            return;
        const void* pcp = r.pending;
        r.pending = nullptr;
        if (PendingReplays::Slot* owner = gPendingReplay.of(pcp, false); owner && owner->record == &r)
            owner->record = nullptr;
        if (r.epoch != gLinkCounter.links())
            return;
        omw::wg::leaf::LocationGenerations& gens = gLocationGens.of(pcp);
        omw::wg::keep::replayApplies<AppliedEntry, const osg::Uniform*>(r, [&](const omw::wg::keep::Source& s) {
            gens.issued(s.location, r.current(s).uniform, omw::wg::perf::newValueToken()); // (round 13: a shared one's)
        });
    }
    void flushKeepReplays()
    {
        for (PendingReplays::Slot& s : gPendingReplay.slots)
            if (s.record)
                flushKeepReplay(*s.record);
    }
    void dropKeepReplay(omw::wg::keep::Record& r)
    {
        if (!r.pending)
            return;
        if (PendingReplays::Slot* owner = gPendingReplay.of(r.pending, false); owner && owner->record == &r)
            owner->record = nullptr;
        r.pending = nullptr;
    }
    omw::wg::perf::OwnerSlots<omw::wg::leaf::AppliedSlot<AppliedEntry>> gAppliedSlots;
    omw::wg::leaf::BuiltinStaleness gBuiltinsStale;
    int gLeafMode = -1; // -1 unread, 0 OSG's leaves, 1 the WebGPU leaf

    int leafMode()
    {
        if (gLeafMode < 0)
        {
            const int url = EM_ASM_INT({
                var m = /[?&]wgleaf=([01])(&|#|$)/.exec(typeof location !== "undefined" ? location.search : "");
                return m ? (m[1] === "1" ? 1 : 0) : -1;
            });
            const int flag = EM_ASM_INT({
                var b = globalThis.__omwWgpuLeaf;
                return b === true ? 1 : b === false ? 0 : -1;
            });
            gLeafMode = omw::wg::leaf::leafWanted(url, flag) ? 1 : 0;
            std::printf("[gpu] draw traversal: %s\n",
                gLeafMode ? "WebGPU leaves (no builtin matrix uniforms, uniform applies through per-program slots; "
                            "?wgleaf=0 for OSG's)"
                          : "OSG's leaves (?wgleaf=0 or __omwWgpuLeaf = false)");
        }
        return gLeafMode;
    }

    // While the scene records into a quiet hidden context whose program links are counted.
    bool fastLeafNow()
    {
        return gLeafMode > 0 && gQuietExtensions.quiet() && gLinkCounter.installed() && omw::wg::hiddenGlQuiet()
            && Scene::instance().ready();
    }

    // UA1 step 1: the WebGPU side of FastUniformState's uniform walk (fast_uniforms.hpp), one per
    // applyUniformsFast call: the bridge's slots under gLinkCounter's epoch, the program's kept draws'
    // applies first, the leaf's share of the quiet stubs' count and its per-location record.
    struct WgUniformHooks
    {
        const osg::Program::PerContextProgram* pcp;
        decltype(gAppliedSlots.of(nullptr, 0)) owner;
        omw::wg::leaf::LocationGenerations& gens;

        explicit WgUniformHooks(const osg::Program::PerContextProgram* program)
            : pcp(program)
            , owner(gAppliedSlots.of(pcp, gLinkCounter.links()))
            , gens(gLocationGens.of(pcp))
        {
            // OT3-1029 (round 11): the program's kept draws' applies first, as if each had applied them.
            if (const PendingReplays::Slot* pending = gPendingReplay.of(pcp, false); pending && pending->record)
                flushKeepReplay(*pending->record);
        }
        omw::wg::leaf::AppliedSlot<AppliedEntry>& slot(unsigned id, bool& fresh)
        {
            return gAppliedSlots.in(owner, id, fresh);
        }
        void found() { ++omw::wg::perf::gOsgFinds; }
        void issue(const osg::Uniform& u, const osg::GLExtensions* ext, int location)
        {
            // the quiet stub counts it (gUniformApplies): this leaf's share, by location
            const std::uint64_t before = omw::wg::glquiet::gUniformApplies;
            u.apply(ext, location);
            gLeafUniformApplies += omw::wg::glquiet::gUniformApplies - before;
            // OT3-1029 (round 8): with what was applied and a token of its own, so a kept
            // batch answers this location from here (StateInputs::uniformsId).
            gens.issued(location, &u, omw::wg::perf::newValueToken());
        }
    };

    struct FastState : omw::fastuniforms::FastUniformState<WgUniformHooks>
    {
        // State::applyProjectionMatrix / applyModelViewMatrix without the builtin uniforms.
        void setMatrices(const osg::RefMatrix* projection, const osg::RefMatrix* modelView)
        {
            if (_projection != projection)
            {
                _projection = projection ? projection : _identity.get();
                gBuiltinsStale.skipped();
            }
            if (_modelView != modelView)
            {
                _modelView = modelView ? modelView : _identity.get();
                gBuiltinsStale.skipped();
            }
        }

        // What OSG's applyModelViewMatrix/applyProjectionMatrix would have left in the builtin
        // uniforms for the current matrices (State::loadModelViewMatrix, applyProjectionMatrix).
        void refreshBuiltins()
        {
            if (!_useModelViewAndProjectionUniforms)
                return;
            if (_projectionMatrixUniform.valid())
                _projectionMatrixUniform->set(*_projection);
            if (_modelViewMatrixUniform.valid())
                _modelViewMatrixUniform->set(*_modelView);
            updateModelViewAndProjectionMatrixUniforms();
        }
    };

    // OT3-1029 (round 11): OSG's state owes the leaves drawn since it was last applied: a kept leaf applies
    // nothing (OSG's State only diffs what it last applied against its stacks, so the next leaf drawn in
    // full applies its own StateSet even under the same StateGraph, and everything is as if each had).
    bool gOwedApply = false;
    // OT3-1514 (BR1): the last leaf, when it drew in full (null after a kept leaf, OSG's own or an empty one): a leaf
    // whose previous leaf is this one is drawn right after it, with the groups it bound still bound.
    const osgUtil::RenderLeaf* gLastDrawnLeaf = nullptr;
    // The leaf's draw kept from its record, when the record holds (wg_keep.hpp check, then the scene's
    // side: Scene::drawKept). Asks for a record to be made by the full draw otherwise (gKeepAsk).
    bool keepDraw(osg::RenderInfo& info, FastState& state, osgUtil::RenderLeaf& leaf)
    {
        using omw::wg::perf::Unkept;
        using omw::wg::perf::unkept;
        gKeepAsk = KeepAsk();
        if (keepMode() <= 0)
            return false;
        const osg::Drawable* drawable = leaf._drawable.get();
        const std::type_info& type = typeid(*drawable);
        if (type != typeid(osg::Geometry) && type != typeid(Terrain::TerrainDrawable))
            return unkept(Unkept::Kind);
        const RecorderCallback* cb = recorderOf(const_cast<osg::Drawable*>(drawable)->getDrawCallback());
        if (!cb || cb->readback() || cb->owner() != drawable) // (1422: another's would be a copy no cull has seen)
            return unkept(Unkept::Kind);
        if (!keepableBins(info))
            return unkept(Unkept::Bin);
        // The frame first: its start moves the keep frame the chain and slot memos go by.
        if (!gRecorder.ensureFrameAndPass(info))
            return false;
        const osg::Camera* camera = info.getCurrentCamera();
        const omw::wg::keep::Chain& chain = keepChain(leaf._parent);
        if (chain.overflow)
            return unkept(Unkept::Depth);
        KeepSlot* slot = cb->keepSlot(chain.structure, camera);
        if (!slot)
            return unkept(Unkept::Slot);
        auto record = [&]() {
            omw::wg::perf::unkept(slot->why);
            if (slot->backoff.ready(gKeepFrame))
                gKeepAsk = KeepAsk{ slot, drawable, leaf._parent };
            return false;
        };
        auto miss = [&](omw::wg::keep::Verdict v) {
            ++omw::wg::perf::gKeepMisses[static_cast<std::size_t>(v) & 7];
            if (v != omw::wg::keep::Verdict::None)
            {
                slot->record.valid = false;
                slot->why = Unkept::Moved;
                slot->backoff.refused(gKeepFrame);
            }
            return record();
        };
        if (!slot->record.valid || !slot->scene.valid)
            return miss(omw::wg::keep::Verdict::None);
        const StateInputs matrices(state, gRecorder.conv, slot->zeroToOne);
        KeepOps ops(matrices);
        std::uint64_t refound = 0;
        const std::uint64_t stamp = cb->keepStamp(static_cast<const osg::Geometry&>(*drawable));
        omw::wg::keep::Verdict v = omw::wg::keep::check(slot->record, chain, stamp, gLinkCounter.links(), ops, gKeepChanged, refound);
        // OT3-1029 (round 13): a shared block two StateSets pull apart in one pass: to the block of this chain's.
        if (v == omw::wg::keep::Verdict::Uniform && ops.conflict)
        {
            omw::wg::keep::Shared* conflict = ops.conflict;
            ops.conflict = nullptr;
            if (rejoinShared(*slot, *conflict, chain, matrices))
                v = omw::wg::keep::check(slot->record, chain, stamp, gLinkCounter.links(), ops, gKeepChanged, refound);
        }
        if (v != omw::wg::keep::Verdict::Keep)
            return miss(v);
        // the levels whose StateSet or uniforms are others now: those held instead
        for (std::uint32_t l = 0; refound; ++l, refound >>= 1)
            if (refound & 1)
                pinLevel(*slot, l, static_cast<const osg::StateSet*>(chain.sets[l]));
        // This frame's opaque depth copy answers its unit for the scene (StateInputs::texture): the full path.
        if (gOpaqueDepth.written && state.getFrameStamp())
            for (const omw::wg::keep::TextureUse& t : slot->record.textures)
                if (const auto* tex = gCasts.texture.cast(static_cast<const osg::StateAttribute*>(t.texture)))
                    if (opaqueDepthFor(gOpaqueDepth.mark, tex, state.getFrameStamp()->getFrameNumber(), gOpaqueDepth.written))
                        return miss(omw::wg::keep::Verdict::Texture);
        for (const std::uint32_t i : gKeepChanged)
        {
            const omw::wg::keep::Source& src = slot->record.sources[i];
            OmwWgpu::KeptDraw::Source& ks = slot->scene.sources[src.scene];
            const auto* u = static_cast<const osg::Uniform*>(src.uniform);
            OmwWgpu::UniformValue value;
            if (!StateInputs::valuesOf(*u, value))
                return miss(omw::wg::keep::Verdict::Uniform);
            value.source = u;
            value.version = src.version;
            value.token = 0;
            ks.value = value;
            if (!ks.dirty)
                slot->scene.dirtyList.push_back(src.scene);
            ks.dirty = true;
        }
        if (!Scene::instance().drawKept(slot->scene, matrices))
        {
            slot->record.valid = false;
            slot->why = Unkept::Moved;
            slot->backoff.refused(gKeepFrame);
            return record();
        }
        // The program's applied values as the full draw leaves them (a later draw reading a value its own
        // state lacks reads this one's, as on GL): replayed before the program's next uniform applies or at
        // the frame's end. Every kept draw of a program covers each name it asks (its own state answers them
        // all), so the last one's replay is what the replays of all of them would leave.
        const void* pcp = slot->record.program;
        if (PendingReplays::Slot* pending = gPendingReplay.of(pcp, true))
        {
            if (pending->record && pending->record != &slot->record)
                pending->record->pending = nullptr; // superseded
            pending->record = &slot->record;
            slot->record.pending = pcp;
        }
        else
        {
            slot->record.pending = pcp; // (no entry free: now)
            flushKeepReplay(slot->record);
        }
        slot->backoff.kept();
        if (gRecorder.rttOpen)
            ++gRecorder.rttDraws;
        return true;
    }

    // The cull visitor's reusable leaves (RecordingCullVisitor::reset). render() is RenderLeaf::render
    // (OSG 3.6.5) with the matrices and the StateSet applied by FastState, and no
    // applyModelViewAndProjectionUniformsIfRequired, whenever fastLeafNow(); else OSG's own.
    class WgRenderLeaf final : public osgUtil::RenderLeaf
    {
    public:
        WgRenderLeaf()
            : osgUtil::RenderLeaf(nullptr, nullptr, nullptr)
        {
        }

        void render(osg::RenderInfo& renderInfo, osgUtil::RenderLeaf* previous) override
        {
            osg::State& state = *renderInfo.getState();
            omw::wg::count::Cell* counted = nullptr; // OT3-2583
            if (counting() && _drawable && _drawable != gOurs && !state.getAbortRendering()) // gOurs: countFresh() has what it draws
            {
                const RecorderCallback* cb = recorderOf(_drawable->getDrawCallback());
                counted = &countLeaf(renderInfo, *this, cb ? cb->countAs : omw::wg::count::Kind::Other);
            }
            if (!fastLeafNow())
            {
                gLastDrawnLeaf = nullptr; // OT3-1514
                if (gBuiltinsStale.takeStale())
                    static_cast<FastState&>(state).refreshBuiltins();
                // OT3-1029 (round 11): OSG's leaf applies nothing under the previous leaf's StateGraph; when
                // kept leaves before it applied nothing either, the StateSet is applied here first.
                if (gOwedApply && previous && previous->_parent == _parent)
                    state.apply(_parent->getStateSet());
                gOwedApply = false;
                osgUtil::RenderLeaf::render(renderInfo, previous);
                return;
            }
            if (state.getAbortRendering())
                return;
            FastState& fast = static_cast<FastState&>(state);
            fast.setMatrices(_projection.get(), _modelview.get());
            // OSG's stack moves, always (a bin's StateSet is inserted by the depth of the previous leaf's
            // chain); the leaf's StateSet applied unless the leaf is kept.
            bool needApply = true;
            if (previous)
            {
                osgUtil::StateGraph* prev_rg = previous->_parent;
                osgUtil::StateGraph* prev_rg_parent = prev_rg->_parent;
                osgUtil::StateGraph* rg = _parent;
                if (prev_rg_parent != rg->_parent)
                    osgUtil::StateGraph::moveStateGraph(state, prev_rg_parent, rg->_parent);
                else if (rg == prev_rg)
                    needApply = false;
            }
            else
                osgUtil::StateGraph::moveStateGraph(state, nullptr, _parent->_parent);
            needApply = needApply || gOwedApply;
            ++omw::wg::perf::gFastLeaves;
            // OT3-1029 (round 9): how often the draw order repeats a state, and a mesh under it (what
            // instancing would merge: the same drawable, only the model-view between).
            if (previous && previous->_parent == _parent)
            {
                ++omw::wg::perf::gSameGraphLeaves;
                if (previous->_drawable == _drawable)
                    ++omw::wg::perf::gSameMeshLeaves;
            }
            // OT3-1029 (round 11): the leaf's draw kept from an earlier frame, nothing applied or gathered.
            if (keepDraw(renderInfo, fast, *this))
            {
                gOwedApply = needApply;
                gLastDrawnLeaf = nullptr; // OT3-1514: the scene bound the record's groups
                if (counted)
                    ++counted->kept;
                if (_dynamic)
                    state.decrementDynamicObjectCount();
                return;
            }
            if (needApply)
                fast.applyFast(_parent->getStateSet());
            gOwedApply = false;
            // OT3-1514 (BR1): nothing applied under the previous leaf's StateGraph (needApply covers an owed
            // apply), the previous leaf drew in full just before, and the same projection (a builtin with a
            // token: a reused block holds it): the scene may bind the previous draw's groups again.
            const bool sameProjection = previous
                && (previous->_projection == _projection
                    || (previous->_projection.valid() && _projection.valid() && *previous->_projection == *_projection));
            gSameState.arm(!needApply && previous && previous == gLastDrawnLeaf && sameProjection,
                omw::wg::glquiet::gUniformApplies, omw::wg::glquiet::gTextureBinds);
            const std::uint64_t binds = omw::wg::perf::gPassBinds;
            _drawable->draw(renderInfo);
            gSameState.disarm();
            // OT3-2367: one that drew nothing (a particle system without a living particle) bound nothing.
            gLastDrawnLeaf = omw::wg::perf::gPassBinds != binds ? this : nullptr;
            gKeepAsk = KeepAsk();
            if (_dynamic)
                state.decrementDynamicObjectCount();
        }
    };

    // OT3-2145: a pre-render stage whose texture GL clears although nothing is drawn (scene_logic
    // clearsUndrawnStage). OSG keeps one stage per camera and cull visitor, so this is set once for each.
    class ClearUndrawnStage : public osgUtil::RenderBin::DrawCallback
    {
    public:
        // After the camera's cull: its stage is the last one added for it to the stage it was culled in.
        static void install(const osg::Camera& camera, osgUtil::RenderStage& parent)
        {
            // Without attachments of its own (the ripples, the composite maps) a pass would be the canvas'.
            if (camera.getRenderTargetImplementation() != osg::Camera::FRAME_BUFFER_OBJECT
                || camera.getBufferAttachmentMap().empty())
                return;
            for (const auto& [order, stage] : parent.getPreRenderList())
                if (stage->getCamera() == &camera && !stage->getDrawCallback())
                    stage->setDrawCallback(new ClearUndrawnStage);
        }

        void drawImplementation(
            osgUtil::RenderBin* bin, osg::RenderInfo& info, osgUtil::RenderLeaf*& previous) override
        {
            const std::uint64_t opened = gRecorder.passesOpened;
            // OT3-2576: the new path's casters; null without ?wgenshadow=1. First, so that nothing the old path has bound goes stale.
            if (gStageWants && Scene::instance().ready() && info.getCurrentCamera() && gStageWants(*info.getCurrentCamera())
                && gRecorder.ensureFrameAndPass(info))
                gStageDraw(info);
            bin->drawImplementation(info, previous);
            if (Scene::instance().ready()
                && clearsUndrawnStage(
                    static_cast<std::uint32_t>(bin->getStage()->getClearMask()), opened, gRecorder.passesOpened))
                gRecorder.ensureFrameAndPass(info);
        }
    };

    class RecordingCullVisitor : public osgUtil::CullVisitor
    {
    public:
        RecordingCullVisitor() = default;
        RecordingCullVisitor(const RecordingCullVisitor& o)
            : osg::Object(o)
            , osgUtil::CullVisitor(o)
        {
        }

        osgUtil::CullVisitor* clone() const override { return new RecordingCullVisitor(*this); }

        // OT3-1029: every leaf this visitor hands out is a WgRenderLeaf (CullVisitor reuses its leaves:
        // createOrReuseRenderLeaf takes the next of _reuseRenderLeafList, a new osgUtil::RenderLeaf
        // only past its end). Before each cull the list is topped up to a quarter more than the last
        // cull used, and a plain leaf OSG made past its end last time is swapped for a WgRenderLeaf:
        // the list's reference goes (SceneView resets this visitor before it cleans the previous
        // StateGraphs, which still hold that leaf and free it then).
        void reset() override
        {
            const std::size_t used = _currentReuseRenderLeafIndex;
            osgUtil::CullVisitor::reset();
            if (leafMode() <= 0)
                return;
            auto& list = _reuseRenderLeafList;
            for (std::size_t i = mWgLeaves; i < list.size(); ++i)
                if (typeid(*list[i]) != typeid(WgRenderLeaf))
                    list[i] = new WgRenderLeaf;
            const std::size_t want = used + used / 4 + 64;
            while (list.size() < want)
                list.push_back(new WgRenderLeaf);
            mWgLeaves = list.size();
        }

        // OT3-982 (2): what CullVisitor::apply(osg::Camera&) clears a pre-render/post-render camera's
        // new stage with comes from the stage it is culled in (previous_stage): record that stage's
        // clear here, where OSG reads it (stageClearOf / clearAtCull).
        void apply(osg::Camera& camera) override
        {
            osgUtil::RenderStage* previous = nullptr;
            if (camera.getRenderOrder() != osg::Camera::NESTED_RENDER)
                if (osgUtil::RenderBin* bin = getCurrentRenderBin())
                    if ((previous = bin->getStage()))
                    {
                        const auto [it, added] = gCulledInClear.try_emplace(&camera);
                        if (added)
                            observer().watch(&camera);
                        const osg::Vec4& c = previous->getClearColor();
                        it->second.rgba[0] = c.r();
                        it->second.rgba[1] = c.g();
                        it->second.rgba[2] = c.b();
                        it->second.rgba[3] = c.a();
                        it->second.mask = static_cast<std::uint32_t>(previous->getClearMask());
                    }
            osgUtil::CullVisitor::apply(camera);
            if (previous && camera.getRenderOrder() == osg::Camera::PRE_RENDER && Scene::instance().ready())
                ClearUndrawnStage::install(camera, *previous); // OT3-2145
        }

        void apply(osg::Drawable& drawable) override
        {
            if (Scene::instance().ready())
                ownRecorder(drawable);
            osgUtil::CullVisitor::apply(drawable);
            // The leaf StateGraph's StateSet: the drawable's own, else the deepest one pushed on
            // the way down (the current StateGraph, back after the drawable's push/pop).
            if (auto* cb = recorderOf(drawable.getDrawCallback()))
            {
                const osg::StateSet* leaf = drawable.getStateSet();
                if (!leaf && getCurrentStateGraph())
                    leaf = getCurrentStateGraph()->getStateSet();
                cb->setLeaf(leaf);
                if (counting())
                    cb->countAs = countKind(getNodePath()); // OT3-2583
            }
        }

    private:
        std::size_t mWgLeaves = 0; // OT3-1029: _reuseRenderLeafList[0, mWgLeaves) are WgRenderLeaf
    };
}

namespace omw::wg
{
    void installSceneBridge()
    {
        // Before main() creates the viewer (omw_webgpu_start runs from onRuntimeInitialized), so
        // every SceneView's CullVisitor::create() clones this one.
        osgUtil::CullVisitor::prototype() = new RecordingCullVisitor;
        observer().onDeleted = [](void* object) {
            if (auto it = gShaders.find(static_cast<const osg::Shader*>(object)); it != gShaders.end())
            {
                forgetProgramShaders(object); // OT3-983: before its records go
                for (const auto& [defines, info] : it->second)
                    if (info.id != object)
                        Scene::instance().forgetObject(info.id); // a define variant's module cache entry
                gShaders.erase(it);
            }
            if (auto it = gTextures.find(static_cast<const osg::Texture*>(object)); it != gTextures.end())
            {
                forgetUpload(it->second); // OT3-1653
                gPendingReleases.erase(it->first);
                gTextures.erase(it);
            }
            gCulledInClear.erase(static_cast<const osg::Camera*>(object));
            gRecorder.oneShots.forget(object); // OT3-2084
            gCompositeTextures.erase(static_cast<const osg::Texture*>(object));
            ++gTextureMemoGen; // OT3-1023: textureSource's memo may hold either
            gQueryGeometries.erase(object);
        };
        std::printf("[gpu] scene bridge installed\n");
        omw::gen::installGlue(); // OT3-2587: does nothing without ?wgen=1
    }
}

// OT3-2587: what the new path asks of the bridge (gen_bridge.hpp).
namespace OmwWgpu::GenBridge
{
    const TextureSource* textureSource(const osg::Texture* texture)
    {
        return ::textureSource(texture);
    }

    GlDrawState pushedGlState(const osg::State& state)
    {
        TopReads reads{ state };
        return glStateFrom(reads);
    }

    const osg::Texture* pushedTexture(const osg::State& state, unsigned unit)
    {
        const auto* all = StateAccess::textureAttributes(state, unit);
        const osg::StateAttribute* top = all ? StateAccess::top(*all, osg::StateAttribute::TEXTURE) : nullptr;
        return top ? top->asTexture() : nullptr;
    }

    std::string shaderHash16(const osg::Shader* shader, osg::State& defines)
    {
        if (!shader || !gDrawnState)
            return {};
        return shaderInfoFor(shader, *gDrawnState,
            shader->getShaderDefines().empty() ? std::string() : defines.getDefineString(shader->getShaderDefines()))
            .hash16;
    }

    void setDrawable(const osg::Drawable* drawable, void (*draw)(osg::RenderInfo&))
    {
        gOurs = drawable;
        gOursDraw = draw;
    }

    void setStage(bool (*wants)(const osg::Camera&), void (*draw)(osg::RenderInfo&))
    {
        gStageWants = wants;
        gStageDraw = draw;
    }

    void setDrawCheck(DrawCheck check)
    {
        gDrawCheck = check;
    }

    bool counting()
    {
        return ::counting();
    }

    void countFresh(const osg::Camera& camera, const std::vector<omw::wg::count::Fresh>& shapes)
    {
        const omw::wg::count::Pass pass = countPass(&camera);
        for (const omw::wg::count::Fresh& shape : shapes)
            gCount.add(pass, countMasks(), shape);
    }

    bool passSettings(const osg::Camera* sceneCamera, unsigned frameNumber, PostSceneConfig& out)
    {
        MWRender::PostProcessor* pp = postProcessorOf(sceneCamera);
        if (!pp)
            return false;
        out = postSceneConfig(*pp, frameNumber);
        return true;
    }

    // As StateInputs::lookup answers it, but never from a program: ours was not applied, and the last one applied keeps
    // what ITS objects set.
    bool stateValue(osg::State& state, std::string_view name, UniformValue& out)
    {
        const auto& map = state.getUniformMap();
        const auto it = map.find(std::string(name));
        if (it == map.end() || it->second.uniformVec.empty() || !it->second.uniformVec.back().first)
            return false;
        return StateInputs::valuesOf(*it->second.uniformVec.back().first, out);
    }

    void remapProjection(osg::State& state, const PassConvention& convention, const float (&gl)[16], float (&out)[16])
    {
        osg::Matrixd p(gl);
        StateInputs::remap(p, convention, StateInputs(state, convention).zeroToOne());
        for (int i = 0; i < 16; ++i)
            out[i] = static_cast<float>(p.ptr()[i]);
    }

    const TextureSource* stateTexture(osg::State& state, std::string_view sampler)
    {
        UniformValue unit;
        if (!stateValue(state, sampler, unit) || !unit.ints || unit.count < 1 || unit.ints[0] < 0)
            return nullptr;
        return StateInputs(state, PassConvention()).texture(static_cast<std::uint32_t>(unit.ints[0]));
    }
}

// OT3-248: the bridge half of the terrain hook (components/terrain/terraindrawable.cpp, OMW_WEBGPU
// only): a TerrainDrawable culls itself, so it gets the recorder's draw callback here.
namespace Terrain::WebGpu
{
    void onCull(osg::Drawable& drawable)
    {
        if (Scene::instance().ready())
            ownRecorder(drawable);
        if (counting()) // OT3-2583
            if (auto* cb = recorderOf(drawable.getDrawCallback()))
                cb->countAs = omw::wg::count::Kind::Ground;
    }
}

// OT3-248: the bridge half of the composite-map hook (components/terrain/compositemaprenderer.cpp,
// OMW_WEBGPU only). False while WebGPU is not running: compile() then draws with GL as before.
namespace Terrain::WebGpu
{
    bool compileCompositeMap(CompositeMap& compositeMap, osg::RenderInfo& renderInfo)
    {
        if (!Scene::instance().ready() || !Scene::instance().inFrame())
            return false;
        gRecorder.recordCompositeMap(renderInfo, compositeMap);
        return true;
    }
}

// OT3-963: the bridge half of the distortion hook (apps/openmw/mwrender/distortion.cpp, OMW_WEBGPU
// only). False while WebGPU is not running: DistortionCallback then switches GL FBOs as before.
namespace MWRender::WebGpu
{
    bool drawDistortionBin(
        osgUtil::RenderBin* bin, osg::RenderInfo& renderInfo, osgUtil::RenderLeaf*& previous, const osg::Texture* target)
    {
        if (!Scene::instance().ready())
            return false;
        gRecorder.recordDistortionBin(bin, renderInfo, previous, target);
        return true;
    }
}

// OT3-982: the bridge half of the local map hold (apps/openmw/mwrender/localmap.cpp, OMW_WEBGPU
// only). A local map camera draws for a few frames and is then switched off for good; while the
// page has asked for WebGPU and the device is not up yet (omw_webgpu_start .. onDevice) those frames
// go to the hidden GL context only, and the map texture WebGPU samples stays empty. True then: the
// camera keeps its frames until WebGPU records them. False on a WebGL2 page (never started), once
// the device runs, and if it failed (the GL draw is then the real one).
namespace MWRender::WebGpu
{
    bool holdOneShotRtt()
    {
        return omw::wg::deviceStarting();
    }

    // OT3-2084: the camera's newest WebGPU picture has a hole: a draw was skipped because its pipeline is
    // still compiling, or the frame had no surface. The cameras that draw once and are then switched off
    // (characterpreview.cpp, localmap.cpp) draw again until it is false. False on a WebGL2 page.
    bool rttIncomplete(const osg::Camera* camera)
    {
        return Scene::instance().ready() && gRecorder.oneShots.incomplete(camera);
    }

    // OT3-2084: a render-to-texture picture that is to be copied once (a local map tile into the world map,
    // globalmap.cpp) is not there yet, or has a hole.
    bool rttTextureWaiting(const osg::Texture* texture)
    {
        return omw::wg::deviceStarting() || (Scene::instance().ready() && !gRecorder.oneShots.whole(texture));
    }
}

// Finding 1772: the bridge half of the guard on PostProcessor::makeTargets (apps/openmw/mwrender/postprocessor.cpp,
// OMW_WEBGPU only), which mends WebGL2's texture bindings. True while the device is coming up, while it runs and
// after it is lost (the page then reloads). False on a WebGL2 page, and when no device ever came up: GL draws then.
namespace MWRender::WebGpu
{
    bool ownsPicture()
    {
        static bool ran = false;
        ran = ran || Scene::instance().ready();
        return ran || omw::wg::deviceStarting();
    }
}

// OT3-2095: the bridge half of the texture filter options (apps/openmw/mwrender/renderingmanager.cpp
// updateTextureFiltering, OMW_WEBGPU only). textureSource keeps a texture's sampler with its upload, and a
// filter set in place moves nothing it is checked against. Read again here, once per change of the option;
// the pixels stay where they are.
namespace MWRender::WebGpu
{
    void textureFiltersChanged()
    {
        bool changed = false;
        for (auto& [tex, entry] : gTextures)
        {
            const SamplerDesc now = samplerOf(*tex);
            if (now.key() == entry.src.sampler.key())
                continue;
            entry.src.sampler = now;
            changed = true;
        }
        if (changed)
            Scene::instance().samplersChanged();
    }
}

// OT3-984: the bridge half of the opaque depth hook (apps/openmw/mwrender/transparentpass.cpp,
// OMW_WEBGPU only). False while WebGPU is not running: TransparentDepthBinCallback then blits on GL
// as before. True: the GL blit is skipped (it would reach only the hidden WebGL2 context); the
// scene depth was copied if a later draw samples it.
namespace MWRender::WebGpu
{
    bool copyOpaqueDepth(osgUtil::RenderBin* bin, osg::RenderInfo& renderInfo, const osg::Texture* target)
    {
        if (!Scene::instance().ready())
            return false;
        gRecorder.copyOpaqueDepth(bin, renderInfo, target);
        return true;
    }
}

// WG11 (OT3-253): the bridge half of the MyGUI hook (components/myguiplatform/myguiwebgpu.hpp).
namespace MyGUIPlatform::WebGpu
{
    void drawBatch(osg::RenderInfo& renderInfo, const void* vertices, std::size_t vertexCount, std::size_t arrayBytes)
    {
        gRecorder.recordGuiBatch(renderInfo, vertices, vertexCount, arrayBytes);
    }
}

// OT3-2583: the bridge half of omw_debug_wgcount (apps/openmw/engine.cpp, test builds: OMW_TEST_HOOKS is not set for
// this file, link-openmw.sh). Counts from now on, or no longer, without a new page.
namespace MWRender::WebGpu
{
    void setCounting(bool on)
    {
        gCounting = on;
    }
}
