// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1029: the WebGPU draw traversal as the engine runs it, in V8 without a page: the real OSG
// (deps/wasm64 libosg/libosgUtil, the bake's), the real bridge (osg/osg_wgpu_bridge.cpp, its
// OpenMW-only paths never reached), the real quiet layer (wg_glquiet.cpp) on a fake WebGL2 context
// (pre.js), the real Scene (wgpu_scene.cpp and the rest, against scene-bench's stubbed webgpu.h).
// scene-bench measures Scene::draw alone with a modelled bridge; this one measures everything the
// browser's frameMs holds: OSG's RenderLeaf/StateGraph walk and State::apply, the bridge's gathering,
// Scene::draw, the replay and the submit.
//
// The frame: osgUtil::SceneView culls and draws a Balmora-like graph every frame (the camera moves):
// 1477 drawables (BENCH_DRAWS) as 700 shared geometries under their own transforms, 150 material
// StateSets (a program of five, a diffuse texture, a specular one for one program, the material
// uniforms), 40 light-list StateSets pushed per object (LightBuffer mat4[16] + PointLightCount, as
// SceneUtil's LightListCallback pushes them), and the root's ~30 uniforms (fog, sun, near/far,
// shadow, clip plane...). The programs' GLSL is generated from the real WG5 reflections in
// ../scene-bench/reflect (the uniforms the GL compiler keeps active: those scene-bench's model keeps),
// and each reflection is written under its generated source's hash, so the bridge finds the module
// exactly as in the browser. BENCH_LIGHT_RUN=n gives runs of n objects one light list,
// BENCH_ORIENTATIONS=n draws each object's rotation from n (the normal matrix, and so the fragment
// block, is then the same for neighbouring draws, as the game's statics), BENCH_DRAWS=n the objects.
//
// OT3-1029 (round 11): what changes between frames, so kept draws (wg_keep.hpp) are checked against every
// way a draw's inputs move (BENCH_KEEP=0 draws every leaf in full; the checksums of the two must match):
// BENCH_LIGHT_FRESH=1 new light-list StateSets every frame with values that move with the frame (OpenMW's
// LightManager), BENCH_ANIMATE=n every n-th geometry's vertices dirtied every frame (skinning, morphs),
// BENCH_UNIFORM_EVERY=n every n-th material's diffuse uniform set every frame (a controller), BENCH_TEXSWAP=n
// a material's texture swapped every n frames, BENCH_STATE_EVERY=n a material's blending toggled every n
// frames, BENCH_MOVE=n every n-th object moved every frame, BENCH_HIDE=n every n-th object hidden every other
// frame (culled, then visible again), BENCH_FRAME_UNIFORM=1 the root's sun position set every frame (the
// game's frame uniforms: the sun, the shadow matrices as the camera moves).
//
// It prints the scene's own "[gpu] perf" lines (drawMs, frameMs, gatherMs, bindMs, replayMs as the
// browser's), its own timing of SceneView::draw + the swap a frame, and the writeBuffer checksum of
// every buffer write (two builds that must record the same frame print the same number).
#include "scene_logic.hpp"
#include "wg_perf.hpp"
#include "wgpu_scene.hpp"

#include <osg/BlendFunc>
#include <osg/CullFace>
#include <osg/Depth>
#include <osg/Geometry>
#include <osg/GraphicsContext>
#include <osg/MatrixTransform>
#include <osg/Program>
#include <osg/Texture2D>
#include <osgUtil/CullVisitor>
#include <osgUtil/SceneView>

#include <emscripten/emscripten.h>

#include <array>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <map>
#include <random>
#include <set>
#include <sstream>
#include <string>
#include <vector>

namespace omw::wg
{
    void installSceneBridge();
    void quietHiddenGl();
}

EM_JS(int, bench_gl_create, (), {
    var ctx = globalThis.__omwBenchMakeFakeGl();
    var canvas = { getContext: function() { return ctx; }, width: 1920, height: 1080, addEventListener: function() {},
        removeEventListener: function() {} };
    ctx.canvas = canvas;
    var h = GL.createContext(canvas, { majorVersion: 2, minorVersion: 0, enableExtensionsByDefault: 1 });
    if (!h) return 0;
    GL.makeContextCurrent(h);
    return 1;
});

EM_JS(int, bench_env_int, (const char* name, int fallback), {
    var v = typeof process !== 'undefined' ? process.env[UTF8ToString(Number(name))] : undefined;
    return v === undefined || v === '' ? fallback : (+v | 0);
});

EM_JS(double, bench_perf_field, (const char* name), {
    var p = globalThis.__omwWgpuPerf;
    var v = p ? p[UTF8ToString(Number(name))] : undefined;
    return typeof v === 'number' ? v : -1;
});

namespace
{
    // The engine's context: a canvas the page owns. Every call succeeds and does nothing.
    class BenchContext : public osg::GraphicsContext
    {
    public:
        BenchContext()
        {
            _traits = new Traits;
            _traits->width = 1920;
            _traits->height = 1080;
        }
        bool valid() const override { return true; }
        bool realizeImplementation() override { return true; }
        bool isRealizedImplementation() const override { return true; }
        void closeImplementation() override {}
        bool makeCurrentImplementation() override { return true; }
        bool makeContextCurrentImplementation(GraphicsContext*) override { return true; }
        bool releaseContextImplementation() override { return true; }
        void bindPBufferToTextureImplementation(GLenum) override {}
        void swapBuffersImplementation() override {}
    };

    std::mt19937 rng(1029);
    float rnd() { return std::uniform_real_distribution<float>(-1.f, 1.f)(rng); }

    struct ReflectUniform
    {
        std::string type, name;
        int array = 0;
    };
    struct Reflection
    {
        std::string text, templ, stage;
        std::vector<ReflectUniform> uniforms;
        std::vector<std::pair<std::string, std::string>> textures; // (kind, name)
        std::vector<std::string> inputs;
    };

    Reflection readReflection(const std::string& path)
    {
        Reflection r;
        std::ifstream f(path);
        std::stringstream ss;
        ss << f.rdbuf();
        r.text = ss.str();
        std::istringstream lines(r.text);
        std::string line;
        while (std::getline(lines, line))
        {
            std::istringstream w(line);
            std::string kind;
            w >> kind;
            if (kind == "#")
                w >> r.templ;
            else if (kind == "stage")
                w >> r.stage;
            else if (kind == "uniform")
            {
                ReflectUniform u;
                int g, b, off;
                w >> g >> b >> off >> u.type >> u.array >> u.name;
                r.uniforms.push_back(u);
            }
            else if (kind == "texture")
            {
                int g, b, unit;
                std::string dim, sampleKind, name;
                w >> g >> b >> unit >> dim >> sampleKind >> name;
                r.textures.push_back({ sampleKind, name });
            }
            else if (kind == "input")
            {
                int loc;
                std::string semantic, name;
                w >> loc >> semantic >> name;
                r.inputs.push_back(name);
            }
        }
        if (r.text.empty())
            std::printf("osg-bench: cannot read %s\n", path.c_str());
        return r;
    }

    // What the GL compiler drops (scene-bench's model: ~14 inactive, ~38 asks a draw remain).
    const std::set<std::string> kInactive = { "clipPlane", "osg_ViewMatrixInverse", "distortionStrength", "osg_Fog_scale",
        "osg_Fog_density", "specStrength", "osg_TextureMatrix0", "osg_TextureMatrix1", "osg_FrontMaterial_specular",
        "osg_FrontMaterial_shininess", "gridSize", "clusterFar", "shadowSpaceMatrix0", "maximumShadowMapDistance",
        "shadowFadeStart", "shadowTexture0", "reflectionMap", "lastShader", "sky", "opaqueDepthTex" };

    // GLSL ES 3.00 declaring what the reflection's module reads and the GL compiler keeps.
    std::string glslFor(const Reflection& r)
    {
        std::string s = "#version 300 es\nprecision highp float;\nprecision highp int;\n";
        for (const ReflectUniform& u : r.uniforms)
            if (!kInactive.count(u.name))
                s += "uniform " + u.type + " " + u.name + (u.array ? "[" + std::to_string(u.array) + "]" : "") + ";\n";
        for (const auto& [kind, name] : r.textures)
            if (!kInactive.count(name))
                s += std::string("uniform ") + (kind == "depth" ? "sampler2DShadow " : "sampler2D ") + name + ";\n";
        if (r.stage == "vertex")
            for (const std::string& in : r.inputs)
                s += "in vec4 " + in + ";\n";
        s += "void main() {}\n";
        return s;
    }

    // osg::Uniform helpers.
    osg::Uniform* floats(const char* name, int n)
    {
        switch (n)
        {
            case 1:
                return new osg::Uniform(name, rnd());
            case 2:
                return new osg::Uniform(name, osg::Vec2f(rnd(), rnd()));
            case 3:
                return new osg::Uniform(name, osg::Vec3f(rnd(), rnd(), rnd()));
            case 4:
                return new osg::Uniform(name, osg::Vec4f(rnd(), rnd(), rnd(), rnd()));
            default:
            {
                osg::Matrixf m;
                for (int i = 0; i < 16; ++i)
                    m.ptr()[i] = rnd();
                return new osg::Uniform(name, m);
            }
        }
    }
}

int main(int argc, char** argv)
{
    const int frames = argc > 1 ? std::atoi(argv[1]) : 300;
    const std::string reflectDir = argc > 2 ? argv[2] : "reflect";
    const std::string wgslDir = argc > 3 ? argv[3] : "wgsl";
    const int drawCount = bench_env_int("BENCH_DRAWS", 1477);
    const int lightRun = std::max(1, bench_env_int("BENCH_LIGHT_RUN", 1));
    const int orientations = bench_env_int("BENCH_ORIENTATIONS", 0);

    if (!bench_gl_create())
    {
        std::printf("osg-bench: no fake WebGL2 context\n");
        return 1;
    }
    // As omw_webgpu_start: the bridge before any SceneView exists (its CullVisitor prototype).
    omw::wg::installSceneBridge();
    OmwWgpu::Scene& scene = OmwWgpu::Scene::instance();
    scene.setWgslRoot(wgslDir);

    osg::ref_ptr<BenchContext> gc = new BenchContext;
    osg::ref_ptr<osg::State> state = new osg::State;
    state->setGraphicsContext(gc.get());
    state->setContextID(osg::GraphicsContext::createNewContextID());
    gc->setState(state.get());
    state->initializeExtensionProcs();
    // engine.cpp IdentifyOpenGLOperation (__EMSCRIPTEN__).
    state->setUseModelViewAndProjectionUniforms(true);
    state->setUseVertexAttributeAliasing(true);

    // ---- programs: three objects pairs (one with a specular map) and terrain ----
    std::vector<std::array<std::string, 2>> pairs = { { "0419e21257202e70", "211f85c7473557a3" },
        { "0419e21257202e70", "1be9ab1743e3ccf2" }, { "09180406cd05a1a2", "20f7acb68d1d9c09" },
        { "0419e21257202e70", "389ca08c9094f934" }, { "b0025b8f55619016", "0017d31ead3e8a8f" } };
    // OT3-1029 (round 7): <reflect dir>/pairs.txt names five (vertex, fragment) hash pairs of another
    // bake instead (three objects, an objects with a specular map second, terrain last): the
    // reflections of today's shaders (LightBuffer[32], OT3-1032) and of the shared uniform blocks.
    if (std::ifstream pf(reflectDir + "/pairs.txt"); pf)
    {
        std::vector<std::array<std::string, 2>> read;
        std::string v, f;
        while (pf >> v >> f)
            read.push_back({ v, f });
        if (read.size() == 5)
            pairs = read;
        std::printf("osg-bench: programs from %s/pairs.txt (%zu)\n", reflectDir.c_str(), read.size());
    }
    std::vector<osg::ref_ptr<osg::Program>> programs;
    std::map<std::string, osg::ref_ptr<osg::Shader>> shaders;
    auto shaderFor = [&](const std::string& hash, bool vertex) {
        const std::string key = hash + (vertex ? "v" : "f");
        if (auto it = shaders.find(key); it != shaders.end())
            return it->second;
        const Reflection r
            = readReflection(reflectDir + "/" + hash + (vertex ? ".vert" : ".frag") + ".wgsl.reflect");
        // OT3-1029 (round 8): each reflection its own GLSL (its hash in a comment), as each of the
        // game's programs has its own source. The declarations alone made the objects programs' fragment
        // stages one module (three of four reflections declare the same uniforms), so four osg::Programs
        // shared one WebGPU program and its blocks' batches went from one program to another every few
        // draws (42% answered in full). BENCH_SHARED_MODULES=1: the old collapsed modules.
        const std::string glsl = glslFor(r)
            + (bench_env_int("BENCH_SHARED_MODULES", 0) ? std::string() : "// " + hash + "\n");
        std::string converted = glsl;
        state->convertVertexShaderSourceToOsgBuiltIns(converted); // what the bridge hashes
        const std::string hash16 = OmwWgpu::sha256Hex(converted).substr(0, 16);
        const std::string base = wgslDir + "/" + hash16 + (vertex ? ".vert" : ".frag") + ".wgsl";
        std::ofstream(base) << "// osg-bench: the module's code is not compiled (stubbed webgpu.h)\n";
        std::ofstream(base + ".reflect") << r.text;
        osg::ref_ptr<osg::Shader> sh = new osg::Shader(vertex ? osg::Shader::VERTEX : osg::Shader::FRAGMENT, glsl);
        sh->setName(r.templ); // "compatibility/objects.vert": the bridge's template name
        shaders[key] = sh;
        return sh;
    };
    for (const auto& p : pairs)
    {
        osg::ref_ptr<osg::Program> prog = new osg::Program;
        prog->addShader(shaderFor(p[0], true));
        prog->addShader(shaderFor(p[1], false));
        programs.push_back(prog);
    }

    // ---- the root's state (renderingmanager/lightmanager/shadow/fog uniforms, depth, culling) ----
    osg::ref_ptr<osg::Group> root = new osg::Group;
    osg::StateSet* rs = root->getOrCreateStateSet();
    rs->setAttributeAndModes(new osg::Depth(osg::Depth::LEQUAL), osg::StateAttribute::ON);
    rs->setAttributeAndModes(new osg::CullFace(osg::CullFace::BACK), osg::StateAttribute::ON);
    for (const auto& [name, n] : std::vector<std::pair<const char*, int>>{ { "emissiveMult", 1 }, { "specStrength", 1 },
             { "distortionStrength", 1 }, { "clipPlane", 4 }, { "near", 1 }, { "far", 1 }, { "screenRes", 2 },
             { "skyBlendingStart", 1 }, { "osg_Fog_color", 4 }, { "osg_Fog_start", 1 }, { "osg_Fog_end", 1 },
             { "osg_Fog_scale", 1 }, { "osg_Fog_density", 1 }, { "alphaRef", 1 }, { "projectionMatrix", 16 },
             { "osg_ViewMatrixInverse", 16 }, { "gridSize", 3 }, { "clusterFar", 1 }, { "sun_position", 4 },
             { "sun_diffuse", 4 }, { "sun_ambient", 4 }, { "sun_specular", 4 }, { "maximumShadowMapDistance", 1 },
             { "shadowFadeStart", 1 }, { "shadowSpaceMatrix0", 16 } })
        rs->addUniform(floats(name, n));
    for (const auto& [name, unit] : std::vector<std::pair<const char*, int>>{ { "shadowTexture0", 4 },
             { "reflectionMap", 5 }, { "lastShader", 6 }, { "sky", 7 }, { "opaqueDepthTex", 8 } })
        rs->addUniform(new osg::Uniform(name, unit));

    // ---- light lists (SceneUtil LightListCallback's per-object StateSets) ----
    std::vector<osg::ref_ptr<osg::StateSet>> lightLists(40);
    for (auto& l : lightLists)
    {
        l = new osg::StateSet;
        // BENCH_LIGHTS: the light list's size (16 in scene-bench's reflections; 32 since OT3-1032,
        // reflect-lb32/ and reflect-shared/).
        const unsigned lights = static_cast<unsigned>(std::max(1, bench_env_int("BENCH_LIGHTS", 16)));
        osg::ref_ptr<osg::Uniform> buf = new osg::Uniform(osg::Uniform::FLOAT_MAT4, "LightBuffer", lights);
        for (unsigned i = 0; i < lights; ++i)
        {
            osg::Matrixf m;
            for (int k = 0; k < 16; ++k)
                m.ptr()[k] = rnd();
            buf->setElement(i, m);
        }
        l->addUniform(buf);
        l->addUniform(new osg::Uniform("PointLightCount", int(1 + rng() % 8)));
    }

    // ---- textures and materials ----
    std::vector<osg::ref_ptr<osg::Texture2D>> textures;
    for (int t = 0; t < 220; ++t)
    {
        osg::ref_ptr<osg::Image> img = new osg::Image;
        img->allocateImage(4, 4, 1, GL_RGBA, GL_UNSIGNED_BYTE);
        for (int k = 0; k < 64; ++k)
            img->data()[k] = static_cast<unsigned char>(rng());
        img->setFileName("tex" + std::to_string(t));
        osg::ref_ptr<osg::Texture2D> tex = new osg::Texture2D(img);
        tex->setFilter(osg::Texture::MIN_FILTER, osg::Texture::LINEAR);
        tex->setFilter(osg::Texture::MAG_FILTER, osg::Texture::LINEAR);
        tex->setUnRefImageDataAfterApply(false);
        textures.push_back(tex);
    }
    std::vector<osg::ref_ptr<osg::StateSet>> materials(150);
    for (std::size_t m = 0; m < materials.size(); ++m)
    {
        osg::ref_ptr<osg::StateSet> s = new osg::StateSet;
        const int program = m < 10 ? 4 : int(m % 4);
        s->setAttributeAndModes(programs[program].get(), osg::StateAttribute::ON);
        s->setTextureAttributeAndModes(0, textures[m % textures.size()].get(), osg::StateAttribute::ON);
        if (program == 1)
            s->setTextureAttributeAndModes(1, textures[(m * 7 + 3) % textures.size()].get(), osg::StateAttribute::ON);
        for (const auto& [name, n] : std::vector<std::pair<const char*, int>>{ { "osg_FrontMaterial_emission", 4 },
                 { "osg_FrontMaterial_ambient", 4 }, { "osg_FrontMaterial_diffuse", 4 },
                 { "osg_FrontMaterial_specular", 4 }, { "osg_FrontMaterial_shininess", 1 } })
            s->addUniform(floats(name, n));
        s->addUniform(new osg::Uniform("colorMode", int(m % 3)));
        s->addUniform(new osg::Uniform("diffuseMap", 0));
        if (program == 1)
            s->addUniform(new osg::Uniform("specularMap", 1));
        materials[m] = s;
    }

    // ---- 700 shared geometries (each with its material), 1477 placed objects ----
    std::vector<osg::ref_ptr<osg::Geometry>> geoms(700);
    for (std::size_t g = 0; g < geoms.size(); ++g)
    {
        osg::ref_ptr<osg::Geometry> geom = new osg::Geometry;
        const int verts = 24 + int(rng() % 400);
        osg::ref_ptr<osg::Vec3Array> v = new osg::Vec3Array(verts);
        osg::ref_ptr<osg::Vec3Array> n = new osg::Vec3Array(verts);
        osg::ref_ptr<osg::Vec2Array> uv = new osg::Vec2Array(verts);
        for (int i = 0; i < verts; ++i)
        {
            (*v)[i].set(rnd(), rnd(), rnd());
            (*n)[i].set(0, 0, 1);
            (*uv)[i].set(rnd(), rnd());
        }
        geom->setVertexArray(v);
        geom->setNormalArray(n, osg::Array::BIND_PER_VERTEX);
        geom->setTexCoordArray(0, uv, osg::Array::BIND_PER_VERTEX);
        osg::ref_ptr<osg::DrawElementsUShort> idx = new osg::DrawElementsUShort(GL_TRIANGLES);
        for (int i = 0; i < (verts - 2) * 3; ++i)
            idx->push_back(static_cast<unsigned short>(i % verts));
        geom->addPrimitiveSet(idx);
        geom->setUseVertexBufferObjects(true);
        geom->setStateSet(materials[g % materials.size()].get());
        geom->setCullingActive(false);
        geoms[g] = geom;
    }
    std::vector<osg::ref_ptr<osg::MatrixTransform>> objects;
    for (int d = 0; d < drawCount; ++d)
    {
        osg::ref_ptr<osg::MatrixTransform> t = new osg::MatrixTransform;
        objects.push_back(t);
        // BENCH_ORIENTATIONS=n: each object's rotation from n (unrotated statics, terrain chunks)
        const float angle = orientations > 0 ? float(rng() % unsigned(orientations)) * 0.37f : rnd();
        t->setMatrix(osg::Matrix::rotate(angle, osg::Vec3(0, 0, 1)) * osg::Matrix::translate(rnd() * 500, rnd() * 500 + 800, rnd() * 50));
        // a run of `lightRun` objects shares a light list (neighbouring objects in OpenMW)
        t->setStateSet(lightLists[(d / lightRun) % lightLists.size()].get());
        t->addChild(geoms[rng() % geoms.size()].get());
        t->setCullingActive(false);
        root->addChild(t);
    }

    // ---- the view ----
    osg::ref_ptr<osgUtil::SceneView> sv = new osgUtil::SceneView;
    sv->setDefaults(osgUtil::SceneView::COMPILE_GLOBJECTS_AT_INIT);
    sv->setState(state.get());
    sv->setSceneData(root.get());
    sv->setViewport(0, 0, 1920, 1080);
    sv->setProjectionMatrixAsPerspective(60.0, 1920.0 / 1080.0, 1.0, 10000.0);
    sv->getCamera()->setGraphicsContext(gc.get());
    sv->setComputeNearFarMode(osg::CullSettings::DO_NOT_COMPUTE_NEAR_FAR);
    osg::ref_ptr<osg::FrameStamp> fs = new osg::FrameStamp;
    sv->setFrameStamp(fs.get());

    const int lightFresh = bench_env_int("BENCH_LIGHT_FRESH", 0);
    const int animate = bench_env_int("BENCH_ANIMATE", 0);
    const int uniformEvery = bench_env_int("BENCH_UNIFORM_EVERY", 0);
    const int texSwap = bench_env_int("BENCH_TEXSWAP", 0);
    const int stateEvery = bench_env_int("BENCH_STATE_EVERY", 0);
    const int move = bench_env_int("BENCH_MOVE", 0);
    const int hide = bench_env_int("BENCH_HIDE", 0);
    const int frameUniform = bench_env_int("BENCH_FRAME_UNIFORM", 0);
    const unsigned lightCount = static_cast<unsigned>(std::max(1, bench_env_int("BENCH_LIGHTS", 16)));
    std::vector<osg::Matrix> placed;
    for (const auto& t : objects)
        placed.push_back(t->getMatrix());
    osg::ref_ptr<osg::BlendFunc> benchBlend = new osg::BlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
    // What moves between frames (round 11), before the frame's cull, as OpenMW's update traversal would.
    auto change = [&](int f) {
        if (lightFresh)
        {
            std::vector<osg::ref_ptr<osg::StateSet>> fresh(lightLists.size());
            for (std::size_t i = 0; i < fresh.size(); ++i)
            {
                fresh[i] = new osg::StateSet;
                osg::ref_ptr<osg::Uniform> buf = new osg::Uniform(osg::Uniform::FLOAT_MAT4, "LightBuffer", lightCount);
                for (unsigned k = 0; k < lightCount; ++k)
                {
                    osg::Matrixf m;
                    for (int e = 0; e < 16; ++e)
                        m.ptr()[e] = std::sin(0.01f * f + 0.37f * float(i * 16 + k) + float(e));
                    buf->setElement(k, m);
                }
                fresh[i]->addUniform(buf);
                fresh[i]->addUniform(new osg::Uniform("PointLightCount", int(1 + (i + unsigned(f) / 50) % 8)));
            }
            for (std::size_t d = 0; d < objects.size(); ++d)
                objects[d]->setStateSet(fresh[(d / static_cast<std::size_t>(lightRun)) % fresh.size()].get());
            lightLists.swap(fresh);
        }
        if (animate)
            for (std::size_t g = 0; g < geoms.size(); g += static_cast<std::size_t>(animate))
            {
                auto* v = static_cast<osg::Vec3Array*>(geoms[g]->getVertexArray());
                (*v)[0].x() = 0.001f * float(f % 100);
                v->dirty();
            }
        if (uniformEvery)
            for (std::size_t m = 0; m < materials.size(); m += static_cast<std::size_t>(uniformEvery))
                materials[m]->getUniform("osg_FrontMaterial_diffuse")->set(osg::Vec4f(std::sin(0.02f * f), 0.5f, 0.25f, 1.f));
        if (texSwap && f % texSwap == 0)
            materials[13]->setTextureAttributeAndModes(0, textures[(13 + std::size_t(f / texSwap)) % textures.size()].get(),
                osg::StateAttribute::ON);
        if (stateEvery && f % stateEvery == 0)
        {
            if ((f / stateEvery) % 2)
                materials[21]->setAttributeAndModes(benchBlend.get(), osg::StateAttribute::ON);
            else
                materials[21]->removeAttribute(benchBlend.get());
        }
        if (move)
            for (std::size_t d = 0; d < objects.size(); d += static_cast<std::size_t>(move))
                objects[d]->setMatrix(placed[d] * osg::Matrix::translate(0.f, 0.f, 0.05f * float(f % 40)));
        if (frameUniform)
            rs->getUniform("sun_position")->set(osg::Vec4f(std::cos(0.003f * f), std::sin(0.003f * f), 0.5f, 0.f));
        if (hide)
            for (std::size_t d = 0; d < objects.size(); d += static_cast<std::size_t>(hide))
                objects[d]->setNodeMask(f % 2 ? 0u : ~0u);
    };
#ifdef OMW_WGPU_BLOCK_SUM
    if (const char* log = std::getenv("BENCH_SUMLOG"))
        omw::wg::perf::gBlockSumLog = std::fopen(log, "w");
#endif
    double drawSum = 0, cullSum = 0;
    int measured = 0;
    std::uint64_t keptBefore = 0; // OT3-1029 (round 11): kept draws in the measured frames
    for (int f = 0; f < frames; ++f)
    {
        fs->setFrameNumber(static_cast<unsigned>(f + 1));
        fs->setReferenceTime(f / 60.0);
        sv->setViewMatrixAsLookAt(osg::Vec3(0.01f * f, -10.f, 50.f), osg::Vec3(0.01f * f, 800.f, 0.f), osg::Vec3(0, 0, 1));
        change(f);
        omw::wg::quietHiddenGl(); // omw_webgpu.cpp drawFrame, before the viewer's frame
        const double c0 = emscripten_get_now();
        sv->cull(); // OT3-1162: timed too (the cull is the same work on both renderers)
        const double t0 = emscripten_get_now();
        sv->draw();
        gc->swapBuffers(); // the bridge's EndFrameSwap: the scene's endFrame (finish + submit)
        const double t1 = emscripten_get_now();
        if (f + 1 == frames / 3)
            keptBefore = omw::wg::perf::gKeptDraws;
        if (f >= frames / 3)
        {
            drawSum += t1 - t0;
            cullSum += t0 - c0;
            ++measured;
        }
    }
    const double draws = bench_perf_field("draws");
    std::printf("osg-bench: frames %d (measured %d), objects %d, light run %d, orientations %d\n", frames, measured,
        drawCount, lightRun, orientations);
    std::printf("osg-bench: SceneView::draw + swap %.3f ms a frame, %.3f us a draw (%.0f draws a frame)\n",
        drawSum / measured, drawSum / measured * 1000.0 / (draws > 0 ? draws : drawCount), draws);
    std::printf("osg-bench: SceneView::cull %.3f ms a frame, cull %.3f us a draw\n", cullSum / measured,
        cullSum / measured * 1000.0 / (draws > 0 ? draws : drawCount));
    const char* fields[] = { "drawMs", "frameMs", "gatherMs", "bindMs", "replayMs", "submitMs", "lookups", "reused",
        "uniformKiB", "same", "kept", "glSkipped", "osgFinds", "leaves", "texMemo", "bgMemo", "sparse", "applied", "direct", "records", "slices", "sameGraph", "sameMesh",
        "keptDraws", "keepMiss", "keepRecords" };
    std::printf("osg-bench: last perf window:");
    for (const char* f : fields)
        std::printf(" %s=%.2f", f, bench_perf_field(f));
    std::printf("\n");
    // OT3-1029 (round 11): the share of the measured frames' draws drawn from their kept record.
    std::printf("osg-bench: kept draws %.1f a frame (%.1f%% of %d objects)\n",
        double(omw::wg::perf::gKeptDraws - keptBefore) / measured,
        100.0 * double(omw::wg::perf::gKeptDraws - keptBefore) / measured / drawCount, drawCount);
    // OT3-1029 (round 13): the kept draws' shared frame blocks (records joined, blocks made, syncs: a sync a
    // frame per shared block whose sources moved, not one a draw).
    std::printf("osg-bench: shared blocks: %llu joins, %llu made, %.2f syncs a frame\n",
        static_cast<unsigned long long>(omw::wg::perf::gKeepSharedJoins),
        static_cast<unsigned long long>(omw::wg::perf::gKeepSharedMade),
        double(omw::wg::perf::gKeepSharedSyncs) / frames);
    const double frameMs = bench_perf_field("frameMs"), drawMs = bench_perf_field("drawMs"),
                 gatherMs = bench_perf_field("gatherMs"), replayMs = bench_perf_field("replayMs"),
                 submitMs = bench_perf_field("submitMs");
    if (frameMs > 0 && draws > 0)
        std::printf("osg-bench: per draw (us): frame %.3f = Scene::draw %.3f + gather %.3f + OSG traversal %.3f + replay "
                    "%.3f + submit %.3f\n",
            frameMs * 1000 / draws, drawMs * 1000 / draws, gatherMs * 1000 / draws,
            (frameMs - drawMs - gatherMs - replayMs - submitMs) * 1000 / draws, replayMs * 1000 / draws,
            submitMs * 1000 / draws);
#ifdef OMW_WGPU_BLOCK_SUM
    // OT3-1029 (round 9): CXXX=-DOMW_WGPU_BLOCK_SUM: what every draw's shaders read from its uniform blocks
    // (the bytes at each bound slice, in draw order): equal for two builds that bind the same contents.
    std::printf("osg-bench: block contents checksum %016llx\n", static_cast<unsigned long long>(omw::wg::perf::gBlockSum));
    // OT3-1029 (round 12): the same by name, whatever block holds each (reflect-shared = reflect-frame).
    std::printf("osg-bench: named contents checksum %016llx\n", static_cast<unsigned long long>(omw::wg::perf::gNamedSum));
#endif
    return 0;
}
