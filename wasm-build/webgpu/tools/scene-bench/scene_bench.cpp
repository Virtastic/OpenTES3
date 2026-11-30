// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1023: the real Scene::draw (wgpu_scene.cpp) in V8, against stubbed webgpu.h calls and a
// DrawInputs modelled on the bridge's StateInputs (osg's last-applied uniform list as a std::map,
// the per-(program, id) slots, FindMemo, the builtin matrices), over a Balmora-like frame:
// 1477 draws, 5 programs from the real WG5 bake (objects/terrain reflections), 150 materials,
// 40 light lists (LightBuffer mat4[16]), 700 geometries, state-sorted as OSG's opaque bin.
#include "wgpu_scene.hpp"
#include "wg_perf.hpp"

#include <emscripten/emscripten.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <map>
#include <memory>
#include <random>
#include <set>
#include <string>
#include <vector>

using namespace OmwWgpu;

// OT3-1025: the same bench against a scene before value tokens (an A/B of that change).
#ifdef OMW_WGPU_UNIFORM_TOKENS
#define BENCH_TOKEN(out, t) ((out).token = (t))
#define BENCH_NEW_TOKEN() omw::wg::perf::newValueToken()
#else
#define BENCH_TOKEN(out, t) ((void)0)
#define BENCH_NEW_TOKEN() 0
#endif

namespace
{
    // ---- an osg::Uniform's shape (float or int array, a modified count) ----
    struct FakeUniform
    {
        std::vector<float> f;
        std::vector<std::int32_t> i;
        unsigned modified = 1;
        const std::vector<float>* getFloatArray() const { return f.empty() ? nullptr : &f; }
        const std::vector<std::int32_t>* getIntArray() const { return i.empty() ? nullptr : &i; }
    };
    using Applied = std::map<unsigned, std::pair<const FakeUniform*, unsigned>>;
    struct FakePcp
    {
        Applied applied;
        std::map<unsigned, int> locations; // by "osg name id"
        int getUniformLocation(unsigned id) const
        {
            auto it = locations.find(id);
            return it == locations.end() ? -1 : it->second;
        }
    };

    enum class Builtin : std::uint8_t { None, ModelView, Normal, Projection };
    struct Name
    {
        std::string name;
        unsigned osgId = 0;
        Builtin builtin = Builtin::None;
        bool projectionUniform = false;
        std::uint32_t sceneId = 0;
    };
    std::map<std::string, unsigned> gOsgIds;
    unsigned osgIdOf(const std::string& n)
    {
        auto [it, added] = gOsgIds.emplace(n, unsigned(gOsgIds.size()));
        return it->second;
    }
    Name makeName(std::string_view n)
    {
        Name r;
        r.name = std::string(n);
        r.osgId = osgIdOf(r.name);
        r.builtin = n == "osg_ModelViewMatrix" ? Builtin::ModelView
            : n == "osg_NormalMatrix"         ? Builtin::Normal
            : n == "osg_ProjectionMatrix"     ? Builtin::Projection
                                              : Builtin::None;
        r.projectionUniform = n == "projectionMatrix";
        return r;
    }
    omw::wg::perf::IdSlots<Name> gNames;
    std::uint64_t gApplies = 0; // OT3-1025: the quiet stubs' non-builtin glUniform count (wg_glquiet.hpp)
    // OT3-1025: the bridge holds the uniform (osg::ref_ptr) its token stands for; the bench's
    // uniforms live for the run, so a plain pointer with get() models it.
    struct HeldUniform
    {
        const FakeUniform* p = nullptr;
        HeldUniform& operator=(const FakeUniform* q)
        {
            p = q;
            return *this;
        }
        const FakeUniform* get() const { return p; }
    };
    struct Slot
    {
        int location = -1;
        omw::wg::perf::FindMemo<Applied> applied;
#ifdef OMW_WGPU_UNIFORM_TOKENS
        omw::wg::perf::SourceToken<HeldUniform> token; // OT3-1025
#endif
    };
#ifdef OMW_WGPU_UNIFORM_TOKENS
    using SlotOwner = omw::wg::perf::OwnerSlots<Slot>::Owner;
#else
    using SlotOwner = void;
#endif
    omw::wg::perf::OwnerSlots<Slot> gSlots;
    struct NormalMatrix { float f[9]; std::uint64_t token = 0; };
    omw::wg::perf::ValueMemo<13, NormalMatrix> gNormalMemo; // the bridge's key (OT3-1023): no translation
    struct Proj { float f[16]; std::uint64_t token = 0; };
    omw::wg::perf::ValueMemo<17, Proj> gProjMemo;

    // ---- the bridge's StateInputs, reduced to what Scene::draw asks ----
    class FakeInputs : public DrawInputs
    {
    public:
        FakeInputs(const FakePcp* pcp, const double* mv, const TextureSource* const* units, const std::set<unsigned>* inactive)
            : mPcp(pcp), mUnits(units), mInactive(inactive)
        {
            std::memcpy(mMv, mv, sizeof mMv);
        }
        bool uniform(std::string_view name, UniformValue& out) const override { return lookup(makeName(name), out); }
        bool uniformId(std::uint32_t id, std::string_view name, UniformValue& out) const override
        {
            if (special(name, out))
                return true;
            return lookup(gNames.get(id, [&] { Name n = makeName(name); n.sceneId = id; return n; }), out);
        }
#ifdef OMW_WGPU_UNIFORM_TOKENS
        // OT3-1025: the bridge's batch (StateInputs::uniformsId): one call per block, the program's
        // slots found once, and the previous answers kept while no non-builtin uniform was applied
        // (gApplies: the quiet stubs' glUniform count, moved by applyUniform below as the stubs see
        // PerContextProgram::apply's calls); only the builtins and the unanswered are asked again.
        void uniformsId(const UniformAsk* asks, std::size_t n, UniformValue* out, bool* found,
            UniformBatchMemo& memo) const override
        {
            auto* slots = gSlots.of(mPcp, 1);
            if (memo.owner == mPcp && memo.applies == gApplies && memo.volatileCount <= UniformBatchMemo::kVolatile)
            {
                for (std::size_t k = 0; k < memo.volatileCount; ++k)
                {
                    const std::size_t i = memo.volatileAsks[k];
                    found[i] = answer(asks[i], out[i], slots);
                }
                omw::wg::perf::gUniformAnswersKept += n - memo.volatileCount;
                return;
            }
            std::size_t volatiles = 0;
            for (std::size_t i = 0; i < n; ++i)
            {
                found[i] = answer(asks[i], out[i], slots);
                if (!found[i] || out[i].token == 0 || nameOf(asks[i]).builtin != Builtin::None
                    || nameOf(asks[i]).projectionUniform)
                {
                    if (volatiles < UniformBatchMemo::kVolatile)
                        memo.volatileAsks[volatiles] = static_cast<std::uint8_t>(i);
                    ++volatiles;
                }
            }
            const bool keep = volatiles <= UniformBatchMemo::kVolatile;
            memo.owner = keep ? mPcp : nullptr;
            memo.applies = gApplies;
            memo.volatileCount = static_cast<std::uint8_t>(keep ? volatiles : 0);
        }
        bool answer(const UniformAsk& a, UniformValue& o, SlotOwner* slots) const
        {
            o.token = 0;
            return lookup(nameOf(a), o, slots);
        }
        static const Name& nameOf(const UniformAsk& a)
        {
            return gNames.get(a.id, [&] { Name nm = makeName(a.name); nm.sceneId = a.id; return nm; });
        }
#endif
        const TextureSource* texture(std::uint32_t unit) const override { return unit < 8 ? mUnits[unit] : nullptr; }
        GlBinding glBinding(std::string_view name) const override
        {
            const unsigned id = osgIdOf(std::string(name));
            if (mInactive->count(id))
                return GlBinding::Inactive;
            return mPcp->applied.count(unsigned(mPcp->getUniformLocation(id))) ? GlBinding::Set : GlBinding::NeverSet;
        }

    protected:
        virtual bool special(std::string_view, UniformValue&) const { return false; }

    private:
        static bool set(UniformValue& out, const float* f, std::size_t n)
        {
            out.floats = f;
            out.ints = nullptr;
            out.count = n;
            return f != nullptr;
        }
        bool lookup(const Name& n, UniformValue& out, SlotOwner* slots = nullptr) const
        {
            if (n.builtin == Builtin::ModelView)
            {
                if (!mHaveMv)
                {
                    for (int k = 0; k < 16; ++k)
                        mMvF[k] = float(mMv[k]);
                    mHaveMv = true;
                }
                return set(out, mMvF, 16);
            }
            if (n.builtin == Builtin::Normal)
            {
                if (!mHaveNormal)
                {
                    double key[13];
                    std::memcpy(key, mMv, sizeof(double) * 12);
                    key[12] = mMv[15];
                    mNormal = gNormalMemo.get(key, [&] {
                        // the upper 3x3's inverse transpose (osg::Matrixd::invert on the affine MV)
                        const double* m = mMv;
                        const double a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
                        const double A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
                        const double det = a * A + b * B + c * C;
                        const double inv = det != 0 ? 1.0 / det : 0.0;
                        NormalMatrix r;
                        r.token = BENCH_NEW_TOKEN();
                        const double inv3[9] = { A * inv, -(b * i - c * h) * inv, (b * f - c * e) * inv, B * inv,
                            (a * i - c * g) * inv, -(a * f - c * d) * inv, C * inv, -(a * h - b * g) * inv, (a * e - b * d) * inv };
                        for (int r0 = 0; r0 < 3; ++r0)
                            for (int c0 = 0; c0 < 3; ++c0)
                                r.f[r0 * 3 + c0] = float(inv3[c0 * 3 + r0]);
                        return r;
                    });
                    mHaveNormal = true;
                }
                BENCH_TOKEN(out, mNormal.token);
                return set(out, mNormal.f, 9);
            }
            const FakeUniform* u = nullptr;
            bool fresh = false;
#ifdef OMW_WGPU_UNIFORM_TOKENS
            Slot& slot = slots ? gSlots.in(slots, n.sceneId, fresh) : gSlots.at(mPcp, n.sceneId, 1, fresh);
#else
            (void)slots;
            Slot& slot = gSlots.at(mPcp, n.sceneId, 1, fresh);
#endif
            if (fresh)
                slot.location = mPcp->getUniformLocation(n.osgId);
            if (slot.location >= 0)
                if (const auto* e = slot.applied.find(mPcp->applied, unsigned(slot.location)))
                    u = e->first;
            if (!u)
                return false;
            if (n.projectionUniform)
            {
                double key[17];
                for (int k = 0; k < 16; ++k)
                    key[k] = u->f[k];
                key[16] = 1;
                mProj = gProjMemo.get(key, [&] { Proj p; p.token = BENCH_NEW_TOKEN(); for (int k = 0; k < 16; ++k) p.f[k] = u->f[k] * (k == 10 ? 0.5f : 1.f); return p; });
                BENCH_TOKEN(out, mProj.token); // OT3-1025: the memo's computation
                return set(out, mProj.f, 16);
            }
#ifdef OMW_WGPU_UNIFORM_TOKENS
            out.token = slot.token.of(u, u->modified); // OT3-1025
#endif
            if (const auto* f = u->getFloatArray())
                return set(out, f->data(), f->size());
            if (const auto* i = u->getIntArray())
            {
                out.floats = nullptr;
                out.ints = i->data();
                out.count = i->size();
                return true;
            }
            return false;
        }

        const FakePcp* mPcp;
        double mMv[16];
        const TextureSource* const* mUnits;
        const std::set<unsigned>* mInactive;
        mutable bool mHaveMv = false, mHaveNormal = false;
        mutable float mMvF[16];
        mutable NormalMatrix mNormal;
        mutable Proj mProj;
    };

    std::mt19937 rng(1023);
    float rnd() { return std::uniform_real_distribution<float>(-1.f, 1.f)(rng); }
    FakeUniform* floats(std::size_t n)
    {
        auto* u = new FakeUniform;
        u->f.resize(n);
        for (float& x : u->f)
            x = rnd();
        return u;
    }
    FakeUniform* ints(std::int32_t v)
    {
        auto* u = new FakeUniform;
        u->i.push_back(v);
        return u;
    }

    struct Program
    {
        std::string vsHash, fsHash, vsTemplate, fsTemplate;
        std::string vsId, fsId; // addresses as ids
        FakePcp pcp;
    };
    struct Material
    {
        int program = 0;
        std::vector<std::pair<std::string, FakeUniform*>> uniforms;
        TextureSource* diffuse = nullptr;
        TextureSource* spec = nullptr;
    };
    struct Geometry
    {
        std::vector<float> pos, nrm, uv;
        std::vector<std::uint16_t> idx;
        char id;
        char prim;
    };
    struct Draw
    {
        int material, lights, geometry;
        double mv[16];
    };
}

int main(int argc, char** argv)
{
    const int frames = argc > 1 ? std::atoi(argv[1]) : 300;
    Scene& scene = Scene::instance();
    scene.setWgslRoot(argc > 2 ? argv[2] : "wgsl");

    // Programs: three objects pairs, one with a specular map, and terrain.
    std::vector<Program> programs = {
        { "0419e21257202e70", "211f85c7473557a3", "compatibility/objects.vert", "compatibility/objects.frag" },
        { "0419e21257202e70", "1be9ab1743e3ccf2", "compatibility/objects.vert", "compatibility/objects.frag" },
        { "09180406cd05a1a2", "20f7acb68d1d9c09", "compatibility/objects.vert", "compatibility/objects.frag" },
        { "0419e21257202e70", "389ca08c9094f934", "compatibility/objects.vert", "compatibility/objects.frag" },
        { "b0025b8f55619016", "0017d31ead3e8a8f", "compatibility/terrain.vert", "compatibility/terrain.frag" },
    };
    // Uniforms the GL compiler dropped (OT3-983's skipUniformAsk): ~14, so ~38 asks a draw remain.
    std::set<unsigned> inactive;
    for (const char* n : { "clipPlane", "osg_ViewMatrixInverse", "distortionStrength", "osg_Fog_scale", "osg_Fog_density",
             "specStrength", "osg_TextureMatrix0", "osg_TextureMatrix1", "osg_FrontMaterial_specular",
             "osg_FrontMaterial_shininess", "gridSize", "clusterFar", "shadowSpaceMatrix0", "maximumShadowMapDistance",
             "shadowFadeStart", "shadowTexture0", "reflectionMap", "lastShader", "sky", "opaqueDepthTex" })
        inactive.insert(osgIdOf(n));

    // Root uniforms (applied once to every program).
    std::vector<std::pair<std::string, FakeUniform*>> globals = {
        { "osg_Fog_color", floats(4) }, { "osg_Fog_start", floats(1) }, { "osg_Fog_end", floats(1) },
        { "screenRes", floats(2) }, { "near", floats(1) }, { "far", floats(1) }, { "skyBlendingStart", floats(1) },
        { "sun_position", floats(4) }, { "sun_diffuse", floats(4) }, { "sun_ambient", floats(4) },
        { "sun_specular", floats(4) }, { "projectionMatrix", floats(16) }, { "alphaRef", floats(1) },
        { "emissiveMult", floats(1) }, { "diffuseMap", ints(0) }, { "specularMap", ints(1) },
    };
    std::vector<std::vector<std::pair<std::string, FakeUniform*>>> lightLists(40);
    for (auto& l : lightLists)
        l = { { "LightBuffer", floats(256) }, { "PointLightCount", ints(1 + int(rng() % 8)) } };

    // Textures: 220 distinct 4x4 RGBA8 images.
    static std::uint8_t texel[64];
    std::vector<std::unique_ptr<TextureSource>> textures;
    for (int t = 0; t < 220; ++t)
    {
        auto s = std::make_unique<TextureSource>();
        s->id = s.get();
        s->version = 1;
        s->name = "tex" + std::to_string(t);
        s->width = s->height = 4;
        s->internalFormat = 0x8058; // GL_RGBA8
        s->pixelFormat = 0x1908;    // GL_RGBA
        s->dataType = 0x1401;       // GL_UNSIGNED_BYTE
        s->layers.resize(1);
        s->layers[0].levels.push_back({ texel, sizeof texel });
        s->wantsMips = false;
        s->sampler.mipmapped = false;
        textures.push_back(std::move(s));
    }

    std::vector<Material> materials(150);
    for (std::size_t m = 0; m < materials.size(); ++m)
    {
        Material& M = materials[m];
        M.program = m < 10 ? 4 : int(m % 4);
        M.uniforms = { { "osg_FrontMaterial_emission", floats(4) }, { "osg_FrontMaterial_ambient", floats(4) },
            { "osg_FrontMaterial_diffuse", floats(4) }, { "osg_FrontMaterial_specular", floats(4) },
            { "osg_FrontMaterial_shininess", floats(1) }, { "colorMode", ints(int(m % 3)) } };
        M.diffuse = textures[m % textures.size()].get();
        M.spec = textures[(m * 7 + 3) % textures.size()].get();
    }

    std::vector<Geometry> geoms(700);
    for (Geometry& g : geoms)
    {
        const int verts = 24 + int(rng() % 400);
        g.pos.resize(verts * 3);
        g.nrm.resize(verts * 3);
        g.uv.resize(verts * 2);
        for (float& x : g.pos)
            x = rnd();
        g.idx.resize((verts - 2) * 3);
        for (std::size_t i = 0; i < g.idx.size(); ++i)
            g.idx[i] = std::uint16_t(i % verts);
    }

    // OT3-1025: how alike neighbouring draws are (node: environment variables). The default is
    // OT3-1023's frame: every draw its own light list and orientation, so no uniform block is ever
    // bound again (reused=0). The real balmora-street frame reuses ~38% of its blocks (88b3e8a1:
    // reused 830 of 2199 a frame, nearly all fragment blocks: the same light list and normal matrix
    // as the previous draw of the program). BENCH_LIGHT_RUN=n gives runs of n draws one light list
    // (OpenMW's per-object light lists repeat for neighbouring objects), BENCH_ORIENTATIONS=n draws
    // each orientation from n (unrotated statics, terrain chunks).
    const int lightRun = std::max(1, EM_ASM_INT({ return +(typeof process !== 'undefined' && process.env.BENCH_LIGHT_RUN || 1); }));
    const int orientations = EM_ASM_INT({ return +(typeof process !== 'undefined' && process.env.BENCH_ORIENTATIONS || 0); });
    // 1477 draws sorted by (program, material), as OSG's opaque bin sorts by state graph.
    std::vector<Draw> draws(1477);
    for (Draw& d : draws)
    {
        d.material = int(rng() % materials.size());
        d.lights = int(rng() % lightLists.size());
        d.geometry = int(rng() % geoms.size());
        for (int k = 0; k < 16; ++k)
            d.mv[k] = (k % 5 == 0) ? 1.0 : 0.0;
        d.mv[12] = rnd() * 1000;
        d.mv[13] = rnd() * 1000;
        d.mv[14] = rnd() * 1000;
        const float angle = orientations > 0 ? float(rng() % unsigned(orientations)) * 0.37f : rnd();
        d.mv[0] = std::cos(angle);
        d.mv[1] = std::sin(angle);
    }
    std::sort(draws.begin(), draws.end(), [&](const Draw& a, const Draw& b) {
        const int pa = materials[a.material].program, pb = materials[b.material].program;
        return pa != pb ? pa < pb : a.material != b.material ? a.material < b.material : a.lights < b.lights;
    });
    if (lightRun > 1)
        for (std::size_t i = 0; i < draws.size(); ++i)
            if (i % std::size_t(lightRun) != 0 && draws[i].material == draws[i - 1].material)
                draws[i].lights = draws[i - 1].lights;

    // Every program's shader ids (the osg::Shader addresses on the real path).
    for (Program& p : programs)
    {
        p.vsId = p.vsHash + "v";
        p.fsId = p.fsHash + "f";
    }
    auto ensureLocation = [](FakePcp& pcp, unsigned id) {
        auto [it, added] = pcp.locations.emplace(id, int(pcp.locations.size()));
        return unsigned(it->second);
    };
    auto applyUniform = [&](FakePcp& pcp, const std::string& n, const FakeUniform* u) {
        const unsigned id = osgIdOf(n);
        if (inactive.count(id))
            return;
        auto& e = pcp.applied[ensureLocation(pcp, id)];
        if (e.first != u || e.second != u->modified)
        {
            e = { u, u->modified };
            ++gApplies; // PerContextProgram::apply's glUniform* call
        }
    };
    for (Program& p : programs)
    {
        // every reflected name gets a location (as a linked GL program)
        for (const char* n : { "osg_ModelViewMatrix", "osg_NormalMatrix", "osg_FrontMaterial_emission", "osg_FrontMaterial_ambient",
                 "osg_FrontMaterial_diffuse", "colorMode", "screenRes", "projectionMatrix", "LightBuffer", "PointLightCount",
                 "sun_position", "sun_diffuse", "sun_ambient", "sun_specular", "near", "far", "osg_Fog_color", "osg_Fog_start",
                 "osg_Fog_end", "alphaRef", "emissiveMult", "skyBlendingStart", "diffuseMap", "specularMap" })
            ensureLocation(p.pcp, osgIdOf(n));
        for (const auto& [n, u] : globals)
            applyUniform(p.pcp, n, u);
    }

    GlDrawState gl;
    gl.depthTest = true;
    gl.cull = true;
    const TextureSource* units[8] = {};
    DrawSource d;
    PassTarget target;
    target.surface = true;
    target.clearColor = target.clearDepth = true;

    std::uint64_t drawn = 0;
    auto frame = [&](int f, bool drawIt) {
        for (Draw& dr : draws)
        {
            dr.mv[12] += 0.01; // the camera moves a little every frame: every model-view changes
            const Material& M = materials[dr.material];
            Program& P = programs[M.program];
            // OSG's applyUniformList: the material's and the light list's uniforms to the program
            for (const auto& [n, u] : M.uniforms)
                applyUniform(P.pcp, n, u);
            for (const auto& [n, u] : lightLists[dr.lights])
                applyUniform(P.pcp, n, u);
            units[0] = M.diffuse;
            units[1] = M.spec;
            const Geometry& G = geoms[dr.geometry];
            d.vertex = ShaderSource{ P.vsTemplate, P.vsHash, nullptr, P.vsId.data(), "vert" };
            d.fragment = ShaderSource{ P.fsTemplate, P.fsHash, nullptr, P.fsId.data(), "frag" };
            d.streams.clear();
            d.primitives.clear();
            VertexStream s;
            s.data = G.pos.data();
            s.count = G.pos.size() / 3;
            d.streams.push_back(s);
            s.slot = VertexSlot::Normal;
            s.data = G.nrm.data();
            d.streams.push_back(s);
            s.slot = VertexSlot::TexCoord;
            s.components = 2;
            s.data = G.uv.data();
            d.streams.push_back(s);
            PrimitiveSource p;
            p.id = &G.prim;
            p.version = 1;
            p.indices = G.idx.data();
            p.count = std::uint32_t(G.idx.size());
            d.primitives.push_back(p);
            d.geometryId = &G.id;
            d.geometryVersion = 1;
            d.gl = gl;
            FakeInputs inputs(&P.pcp, dr.mv, units, &inactive);
            d.inputs = &inputs;
            if (drawIt)
                drawn += scene.draw(d) ? 1 : 0;
        }
        (void)f;
    };
    double withScene = 0, modelOnly = 0;
    int measured = 0;
    for (int f = 0; f < frames; ++f)
    {
        if (!scene.beginFrame(std::uint64_t(f + 1)))
        {
            std::printf("beginFrame failed\n");
            return 1;
        }
        scene.beginPass(target);
        const double t0 = emscripten_get_now();
        frame(f, true);
        const double t1 = emscripten_get_now();
        scene.endFrame();
        const double t2 = emscripten_get_now();
        frame(f, false);
        const double t3 = emscripten_get_now();
        if (f >= frames / 3)
        {
            withScene += t1 - t0;
            modelOnly += t3 - t2;
            ++measured;
        }
    }
    const double sceneMs = withScene - modelOnly, osgModelMs = modelOnly;
    const double perFrame = sceneMs / measured;
    std::printf("frames %d (measured %d), draws a frame %zu, drawn %llu\n", frames, measured, draws.size(),
        (unsigned long long)drawn);
    std::printf("Scene::draw (with the asks): %.3f ms a frame, %.3f us a draw (model of the gathering: %.3f ms)\n",
        perFrame, perFrame * 1000.0 / double(draws.size()), osgModelMs / measured);
#ifdef OMW_WGPU_UNIFORM_TOKENS
    std::printf("answers kept by the inputs (OT3-1025): %.1f a draw\n",
        double(omw::wg::perf::gUniformAnswersKept) / double(frames) / double(draws.size()));
#endif
    const FrameStats& st = scene.lastFrameStats();
    std::printf("last frame: draws=%llu skipped=%llu missingUniforms=%llu unusedUniforms=%llu glDefaultUniforms=%llu "
                "missingTextures=%llu unusedTextures=%llu\n",
        (unsigned long long)st.draws, (unsigned long long)st.skipped, (unsigned long long)st.missingUniforms,
        (unsigned long long)st.unusedUniforms, (unsigned long long)st.glDefaultUniforms,
        (unsigned long long)st.missingTextures, (unsigned long long)st.unusedTextures);
    return 0;
}
