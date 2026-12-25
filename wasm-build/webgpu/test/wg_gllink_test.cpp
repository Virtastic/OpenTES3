// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 826: while WebGPU owns the scene, a GL program whose shaders are both in the WGSL bake is
// neither compiled nor linked in the hidden WebGL2 context (each is a wait for the driver's compiler on
// the main thread), and OSG still gets the answers it builds its uniform map from. Everything else is
// compiled and linked as before: a shader the bake lacks, a program that mixes the two, a loud context.

#include "../wg_gllink.hpp"
#include "../wg_leaf.hpp"
#include "../wg_perf.hpp"
#include "check.hpp"

#include <cstring>
#include <map>
#include <set>
#include <string>
#include <utility>
#include <vector>

using namespace omw::wg::gllink;

namespace fakegl
{
    // A WebGL2 context as far as OSG's compile and link steps see it, counting what waits for the driver.
    int compiles = 0, links = 0, statusWaits = 0, blockQueries = 0;
    unsigned used = 0;
    struct Shader
    {
        std::string source;
        bool compiled = false;
    };
    std::map<unsigned, Shader> shaders;
    std::map<unsigned, std::vector<unsigned>> attached;
    std::set<unsigned> linked;

    void shaderSource(unsigned s, int n, const char** str, const int* len)
    {
        std::string all;
        for (int i = 0; i < n; ++i)
            all += len ? std::string(str[i], static_cast<std::size_t>(len[i])) : std::string(str[i]);
        shaders[s] = Shader{ all, false };
    }
    void compileShader(unsigned s)
    {
        ++compiles;
        shaders[s].compiled = shaders[s].source.find("error") == std::string::npos;
    }
    void getShaderiv(unsigned s, unsigned pname, int* out)
    {
        ++statusWaits;
        *out = pname == 0x8B81 ? shaders[s].compiled : pname == 0x8B84 ? 5 : 77;
    }
    void getShaderInfoLog(unsigned, int size, int* length, char* log)
    {
        ++statusWaits;
        std::strncpy(log, "real", static_cast<std::size_t>(size));
        if (length)
            *length = 4;
    }
    void deleteShader(unsigned s) { shaders.erase(s); }
    void getAttachedShaders(unsigned p, int max, int* count, unsigned* out)
    {
        int n = 0;
        for (unsigned s : attached[p])
            if (n < max)
                out[n++] = s;
        if (count)
            *count = n;
    }
    void linkProgram(unsigned p)
    {
        ++links;
        bool ok = !attached[p].empty();
        for (unsigned s : attached[p])
            ok = ok && shaders[s].compiled;
        if (ok)
            linked.insert(p);
        else
            linked.erase(p);
    }
    void getProgramiv(unsigned p, unsigned pname, int* out)
    {
        ++statusWaits;
        *out = pname == 0x8B82 ? linked.count(p) != 0 : pname == 0x8A36 ? 3 : pname == 0x8B86 ? 1 : 12;
    }
    void getProgramInfoLog(unsigned, int size, int* length, char* log)
    {
        ++statusWaits;
        std::strncpy(log, "real", static_cast<std::size_t>(size));
        if (length)
            *length = 4;
    }
    void getActiveUniform(unsigned, unsigned, int size, int*, int* arr, unsigned* type, char* name)
    {
        std::strncpy(name, "realUniform", static_cast<std::size_t>(size));
        *arr = 1;
        *type = 0x1406;
    }
    int getUniformLocation(unsigned, const char*) { return 41; }
    void validateProgram(unsigned) { ++statusWaits; }
    void deleteProgram(unsigned p)
    {
        attached.erase(p);
        linked.erase(p);
    }
    void useProgram(unsigned p) { used = p; }

    struct Extensions
    {
        void (*glShaderSource)(unsigned, int, const char**, const int*) = &shaderSource;
        void (*glCompileShader)(unsigned) = &compileShader;
        void (*glGetShaderiv)(unsigned, unsigned, int*) = &getShaderiv;
        void (*glGetShaderInfoLog)(unsigned, int, int*, char*) = &getShaderInfoLog;
        void (*glDeleteShader)(unsigned) = &deleteShader;
        void (*glGetAttachedShaders)(unsigned, int, int*, unsigned*) = &getAttachedShaders;
        void (*glLinkProgram)(unsigned) = &linkProgram;
        void (*glGetProgramiv)(unsigned, unsigned, int*) = &getProgramiv;
        void (*glGetProgramInfoLog)(unsigned, int, int*, char*) = &getProgramInfoLog;
        void (*glGetActiveUniform)(unsigned, unsigned, int, int*, int*, unsigned*, char*) = &getActiveUniform;
        int (*glGetUniformLocation)(unsigned, const char*) = &getUniformLocation;
        void (*glValidateProgram)(unsigned) = &validateProgram;
        void (*glDeleteProgram)(unsigned) = &deleteProgram;
        void (*glUseProgram)(unsigned) = &useProgram;
        void (*glProgramBinary)(unsigned, unsigned, const void*, int) = nullptr; // WebGL2 has none
    };

    void reset()
    {
        compiles = links = statusWaits = 0;
        used = 0;
        shaders.clear();
        attached.clear();
        linked.clear();
    }
}

namespace
{
    // The bake: a source it holds, and the names its WGSL reads.
    bool baked(const std::string& source, std::vector<Name>& out)
    {
        if (source == "vertex")
        {
            out = { { "osg_ModelViewMatrix", 0x8B5C, 1 }, { "far", 0x1406, 1 } };
            return true;
        }
        if (source == "fragment")
        {
            out = { { "far", 0x1406, 1 }, { "LightBuffer", 0x8B5C, 32 }, { "diffuseMap", 0x8B5E, 1 } };
            return true;
        }
        return false;
    }

    // osg::Shader::PerContextShader::compileShader: source, compile, and the status at once.
    bool osgCompile(const fakegl::Extensions& e, unsigned shader, const char* source)
    {
        e.glShaderSource(shader, 1, &source, nullptr);
        e.glCompileShader(shader);
        int ok = 0, logSize = 0;
        e.glGetShaderiv(shader, 0x8B81, &ok);
        e.glGetShaderiv(shader, 0x8B84, &logSize);
        if (logSize > 1)
        {
            char log[64] = {};
            e.glGetShaderInfoLog(shader, 64, nullptr, log);
        }
        return ok == 1;
    }

    // osg::Program::PerContextProgram::linkProgram: link, status, the log, the blocks, the uniform map.
    bool osgLink(const fakegl::Extensions& e, unsigned program, std::map<std::string, int>& locations)
    {
        locations.clear();
        e.glLinkProgram(program);
        int ok = 0, logSize = 0, blocks = 0, count = 0, longest = 0;
        e.glGetProgramiv(program, 0x8B82, &ok);
        e.glGetProgramiv(program, 0x8B84, &logSize);
        if (!ok)
            return false;
        e.glGetProgramiv(program, 0x8A36, &blocks);
        fakegl::blockQueries += blocks;
        e.glGetProgramiv(program, 0x8B86, &count);
        e.glGetProgramiv(program, 0x8B87, &longest);
        std::vector<char> name(static_cast<std::size_t>(longest) + 1);
        for (int i = 0; i < count; ++i)
        {
            int size = 0;
            unsigned type = 0;
            e.glGetActiveUniform(program, static_cast<unsigned>(i), longest, nullptr, &size, &type, name.data());
            std::string n(name.data());
            if (!n.empty() && n.back() == ']')
                n.resize(n.find('['));
            const int at = e.glGetUniformLocation(program, n.c_str());
            if (at != -1)
                locations[n] = at;
        }
        return true;
    }
}

static void bakedProgramIsNotCompiled()
{
    fakegl::reset();
    fakegl::Extensions e;
    Programs<fakegl::Extensions> p;
    CHECK(p.install(e, &baked));
    CHECK(!p.install(e, &baked)); // once
    p.quiet(true);
    const Counts before = counts();
    CHECK(osgCompile(e, 1, "vertex"));
    CHECK(osgCompile(e, 2, "fragment"));
    fakegl::attached[10] = { 1, 2 };
    std::map<std::string, int> at;
    CHECK(osgLink(e, 10, at));
    // The driver was never asked for anything: that wait was the freeze.
    CHECK(fakegl::compiles == 0);
    CHECK(fakegl::links == 0);
    CHECK(fakegl::statusWaits == 0);
    CHECK(fakegl::blockQueries == 0);
    CHECK(counts().compilesSkipped - before.compilesSkipped == 2);
    CHECK(counts().linksSkipped - before.linksSkipped == 1);
    // OSG has every name the WGSL reads, once, each at its own place; an array keeps its elements apart.
    CHECK(at.size() == 4);
    CHECK(at.count("osg_ModelViewMatrix") && at.count("far") && at.count("LightBuffer") && at.count("diffuseMap"));
    std::set<int> distinct;
    for (const auto& [name, location] : at)
    {
        CHECK(location > 0);
        distinct.insert(location);
    }
    CHECK(distinct.size() == 4);
    CHECK(e.glGetUniformLocation(10, "LightBuffer[0]") == at["LightBuffer"]);
    CHECK(e.glGetUniformLocation(10, "LightBuffer[31]") == at["LightBuffer"] + 31);
    CHECK(e.glGetUniformLocation(10, "LightBuffer[32]") == -1);
    CHECK(!distinct.count(at["LightBuffer"] + 31));
    // A name the WGSL never reads has no place, as one GL's compiler dropped.
    CHECK(e.glGetUniformLocation(10, "lastShader") == -1);
    // The source still reached the context, so a real compile can follow without it.
    CHECK(fakegl::shaders[1].source == "vertex");
}

static void unbakedShaderIsCompiledAsBefore()
{
    fakegl::reset();
    fakegl::Extensions e;
    Programs<fakegl::Extensions> p;
    p.install(e, &baked);
    p.quiet(true);
    CHECK(osgCompile(e, 1, "vertex"));
    CHECK(osgCompile(e, 2, "a mod's own"));
    CHECK(fakegl::compiles == 1);
    CHECK(!osgCompile(e, 3, "an error of a mod's own")); // still told
    fakegl::attached[10] = { 1, 2 };
    std::map<std::string, int> at;
    CHECK(osgLink(e, 10, at)); // the baked half is compiled now: a real link needs both
    CHECK(fakegl::links == 1);
    CHECK(fakegl::shaders[1].compiled && fakegl::shaders[2].compiled);
    CHECK(at.size() == 1 && at.count("realUniform"));
    // The same vertex shader in a program that is baked whole: nothing more to compile.
    const int compiles = fakegl::compiles;
    CHECK(osgCompile(e, 4, "fragment"));
    fakegl::attached[11] = { 1, 4 };
    CHECK(osgLink(e, 11, at));
    CHECK(fakegl::compiles == compiles);
    CHECK(fakegl::links == 1);
    CHECK(at.count("LightBuffer"));
}

static void loudContextAndHandles()
{
    fakegl::reset();
    fakegl::Extensions e;
    Programs<fakegl::Extensions> p;
    p.install(e, &baked);
    std::map<std::string, int> at;
    // Loud (no WebGPU, or its device lost): everything real.
    CHECK(osgCompile(e, 1, "vertex"));
    CHECK(osgCompile(e, 2, "fragment"));
    fakegl::attached[10] = { 1, 2 };
    CHECK(osgLink(e, 10, at));
    CHECK(fakegl::compiles == 2 && fakegl::links == 1);
    e.glUseProgram(10);
    CHECK(fakegl::used == 10);
    // Made while quiet, then loud: WebGL is never handed a program it did not link (emscripten's uniform
    // calls throw on one), and a shader made while quiet is compiled when a real program needs it.
    p.quiet(true);
    CHECK(osgCompile(e, 3, "vertex"));
    CHECK(osgCompile(e, 4, "fragment"));
    fakegl::attached[11] = { 3, 4 };
    CHECK(osgLink(e, 11, at));
    p.quiet(false);
    e.glUseProgram(11);
    CHECK(fakegl::used == 0);
    e.glUseProgram(10);
    CHECK(fakegl::used == 10);
    fakegl::attached[12] = { 3, 4 };
    CHECK(osgLink(e, 12, at));
    CHECK(fakegl::linked.count(12) == 1);
    e.glUseProgram(12);
    CHECK(fakegl::used == 12);
    // A deleted program's or shader's name comes back for another one: nothing is remembered of the old.
    p.quiet(true);
    CHECK(osgCompile(e, 5, "vertex"));
    e.glDeleteShader(5);
    e.glDeleteProgram(11);
    int v = 0;
    e.glGetShaderiv(5, 0x8B81, &v);
    CHECK(v == 0);
    e.glGetProgramiv(11, 0x8B82, &v);
    CHECK(v == 0);
    // A program linked again after a shader of it changed answers for the new one.
    CHECK(osgCompile(e, 6, "vertex"));
    CHECK(osgCompile(e, 7, "fragment"));
    fakegl::attached[13] = { 6, 7 };
    CHECK(osgLink(e, 13, at) && at.size() == 4);
    CHECK(osgCompile(e, 7, "a mod's own"));
    CHECK(osgLink(e, 13, at) && at.count("realUniform"));
    e.glUseProgram(13);
    CHECK(fakegl::used == 13);
}

static void namesTheWgslReads()
{
    const std::string wgsl = "struct OmwFrameUniforms {\n    gridSize: vec3<f32>,\n    far: f32,\n    matF0_: vec4<f32>,\n"
                             "    playerPos1_: vec4<f32>,\n}\nvar lastShader: texture_2d<f32>;\nvar diffuseMap: texture_2d<f32>;\n"
                             "fn main_1() { let _e1 = unnamed.far; let _e2 = unnamed.matF0_;\n"
                             "    let _e3 = textureSample(diffuseMap, diffuseMap_smp, uv); let farther = 1.0; }\n";
    const Identifiers ids(wgsl);
    CHECK(ids.read("far"));
    CHECK(ids.read("matF0"));
    CHECK(ids.read("diffuseMap"));
    CHECK(!ids.read("gridSize"));
    CHECK(!ids.read("lastShader"));
    CHECK(!ids.read("playerPos1"));
    CHECK(ids.read("bumpMapMatrix")); // the translator renamed it: nobody can tell, so it is asked
}

// The bridge keeps, per program, the address of each entry in OSG's applied list until the count of links
// moves (OwnerSlots, applyThrough). OSG empties that list at every link, so a skipped one has to count too:
// after one that did not, a write went into freed memory (s1010: a Lua table read as a boolean, then a trap).
static void skippedLinkStartsTheSlotsOver(bool counterFirst)
{
    struct Uniform
    {
        unsigned getModifiedCount() const { return 1; }
    };
    struct Pointer
    {
        const Uniform* p = nullptr;
        const Uniform* get() const { return p; }
        Pointer& operator=(const Uniform* u)
        {
            p = u;
            return *this;
        }
    };
    using Entry = std::pair<Pointer, unsigned>;

    fakegl::reset();
    fakegl::Extensions e;
    Programs<fakegl::Extensions> p;
    omw::wg::glquiet::LinkCounter<fakegl::Extensions> counter;
    if (counterFirst) // the bridge: counted from the first recorded frame on, quiet one frame later
        CHECK(counter.install(e));
    CHECK(p.install(e, &baked));
    p.quiet(true);
    if (!counterFirst)
        CHECK(counter.install(e));
    CHECK(osgCompile(e, 1, "vertex"));
    CHECK(osgCompile(e, 2, "fragment"));
    CHECK(osgCompile(e, 3, "not baked"));
    fakegl::attached[10] = { 1, 2 };
    fakegl::attached[11] = { 1, 3 };

    std::map<unsigned, Entry> applied; // PerContextProgram::_lastAppliedUniformList
    std::map<std::string, int> at;
    omw::wg::perf::OwnerSlots<omw::wg::leaf::AppliedSlot<Entry>> slots;
    const Uniform first, second;
    const auto link = [&](unsigned program) {
        const std::uint64_t before = counter.links();
        applied.clear();
        CHECK(osgLink(e, program, at));
        CHECK(counter.links() != before);
    };
    const auto apply = [&](const Uniform& u) {
        bool fresh = false;
        auto& slot = slots.at(&applied, 3, counter.links(), fresh);
        CHECK(fresh); // else slot.entry is an address in the list the link emptied
        if (!fresh)
            return;
        omw::wg::leaf::applyThrough(
            slot, fresh, u, [] { return 7; }, [&](int l) -> Entry& { return applied[static_cast<unsigned>(l)]; },
            [](int) {});
        CHECK(applied.size() == 1 && applied[7].first.get() == &u);
    };
    const Counts before = counts();
    link(10);
    apply(first);
    link(10); // the same program again (a light setting), or another at its address (a post pass)
    apply(second);
    CHECK(counts().linksSkipped - before.linksSkipped == 2);
    CHECK(fakegl::links == 0);
    link(11); // a real link counts as it did
    apply(first);
    CHECK(fakegl::links == 1);
}

int main()
{
    bakedProgramIsNotCompiled();
    unbakedShaderIsCompiledAsBefore();
    loudContextAndHandles();
    namesTheWgslReads();
    skippedLinkStartsTheSlotsOver(true);
    skippedLinkStartsTheSlotsOver(false);
    return CHECK_DONE();
}
