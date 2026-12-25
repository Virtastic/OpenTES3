// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Finding 826 (OT3-2219): GL programs that are never compiled while WebGPU owns the scene.
//
// OSG applies every program to the hidden WebGL2 context too: Shader::PerContextShader::compileShader
// asks COMPILE_STATUS right after glCompileShader and Program::PerContextProgram::linkProgram asks
// LINK_STATUS right after glLinkProgram. Both wait on the main thread for the driver's compiler (on
// Windows ANGLE and D3D's fxc, 20 to 400 ms a program), for a program WebGPU never draws with. The
// first world frame makes about 25 of them at once: the 1 to 4 s freeze of the first cell.
//
// So while quiet, a shader whose source the WGSL bake holds gets its source but no compile, and a program
// whose shaders are all such is not linked: OSG's questions are answered here, from the baked modules'
// reflection. What OSG builds from the answers is what the bridge reads (PerContextProgram::isLinked, the
// uniform locations, and the last-applied list keyed by them): a uniform the WGSL reads has a location, one
// it never reads has none, exactly as a name GL's own compiler dropped.
//
// Real as before: a shader the bake lacks; a program that holds one (its baked shaders are compiled at the
// link, their source is in the context); everything while the context is loud (WebGL2 draws, or the
// device was lost). A program linked only here is never handed to a loud WebGL: glUseProgram binds none
// instead (emscripten's glUniform* throw on a program that was never linked).
//
// Plain C++17, no webgpu.h, no OSG: the host test is test/wg_gllink_test.cpp.

#pragma once

#include "wg_glquiet.hpp"

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace omw::wg::gllink
{
    constexpr unsigned kCompileStatus = 0x8B81;
    constexpr unsigned kLinkStatus = 0x8B82;
    constexpr unsigned kValidateStatus = 0x8B83;
    constexpr unsigned kInfoLogLength = 0x8B84;
    constexpr unsigned kActiveUniforms = 0x8B86;
    constexpr unsigned kActiveUniformMaxLength = 0x8B87;
    constexpr unsigned kActiveAttributes = 0x8B89;
    constexpr unsigned kActiveAttributeMaxLength = 0x8B8A;
    constexpr unsigned kActiveUniformBlocks = 0x8A36;
    constexpr unsigned kActiveUniformBlockMaxNameLength = 0x8A35;

    // One uniform or sampler the WGSL reads: its GL name without "[0]", its GL type, its element count.
    struct Name
    {
        std::string name;
        unsigned type = 0;
        int size = 1;
    };
    // The names the baked module(s) of `source` read; false when the bake does not hold that source.
    using Resolver = bool (*)(const std::string& source, std::vector<Name>& out);

    struct Counts
    {
        std::uint64_t compilesSkipped = 0, linksSkipped = 0;
        std::uint64_t compiles = 0, links = 0; // real ones, while quiet
    };
    inline Counts& counts()
    {
        static Counts c;
        return c;
    }

    // How often each identifier stands in a WGSL text. A module declares every uniform of its GLSL as a
    // struct member (and every sampler as a variable); one that stands nowhere else is never read.
    // naga writes a name that ends in a digit with an underscore after it (osg_TextureMatrix0_).
    class Identifiers
    {
    public:
        explicit Identifiers(std::string_view wgsl)
        {
            std::size_t i = 0;
            while (i < wgsl.size())
            {
                if (!word(wgsl[i]))
                {
                    ++i;
                    continue;
                }
                const std::size_t start = i;
                while (i < wgsl.size() && word(wgsl[i]))
                    ++i;
                ++mCount[wgsl.substr(start, i - start)];
            }
        }
        // Unknown under this name (0 times: renamed by the translator) counts as read.
        bool read(const std::string& name) const
        {
            const int n = times(name) + times(name + "_");
            return n != 1;
        }

    private:
        static bool word(char c)
        {
            return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_';
        }
        int times(const std::string& name) const
        {
            const auto it = mCount.find(name);
            return it == mCount.end() ? 0 : it->second;
        }
        std::unordered_map<std::string_view, int> mCount; // views into the text given
    };

    // Stands in front of an osg::GLExtensions-shaped object's compile, link and query entry points
    // (install once; they stay, and forward whatever is not answered here). One per process: the entry
    // points are plain function pointers.
    template <class Ext>
    class Programs
    {
        struct Linked
        {
            std::vector<Name> names;
            std::vector<int> at; // the location of names[i]; an array holds `size` places
            int longest = 0;
        };
        struct Shader // in the bake: given its source, compiled only if a real link needed it
        {
            std::vector<Name> names;
            bool compiled = false;
        };
        struct Original
        {
            decltype(Ext::glShaderSource) glShaderSource = nullptr;
            decltype(Ext::glCompileShader) glCompileShader = nullptr;
            decltype(Ext::glGetShaderiv) glGetShaderiv = nullptr;
            decltype(Ext::glGetShaderInfoLog) glGetShaderInfoLog = nullptr;
            decltype(Ext::glDeleteShader) glDeleteShader = nullptr;
            decltype(Ext::glGetAttachedShaders) glGetAttachedShaders = nullptr;
            decltype(Ext::glLinkProgram) glLinkProgram = nullptr;
            decltype(Ext::glGetProgramiv) glGetProgramiv = nullptr;
            decltype(Ext::glGetProgramInfoLog) glGetProgramInfoLog = nullptr;
            decltype(Ext::glGetActiveUniform) glGetActiveUniform = nullptr;
            decltype(Ext::glGetUniformLocation) glGetUniformLocation = nullptr;
            decltype(Ext::glValidateProgram) glValidateProgram = nullptr;
            decltype(Ext::glDeleteProgram) glDeleteProgram = nullptr;
            decltype(Ext::glUseProgram) glUseProgram = nullptr;
        };
        struct State
        {
            Original original;
            Resolver resolve = nullptr;
            bool quiet = false;
            std::unordered_map<unsigned, Shader> shaders;
            std::unordered_map<unsigned, Linked> programs; // linked here only
        };
        static State& state()
        {
            static State s;
            return s;
        }

    public:
        // True when this call put the entry points in place.
        bool install(Ext& e, Resolver resolve)
        {
            if (mInstalled)
                return false;
            if (!e.glShaderSource || !e.glCompileShader || !e.glGetShaderiv || !e.glGetShaderInfoLog || !e.glDeleteShader
                || !e.glGetAttachedShaders || !e.glLinkProgram || !e.glGetProgramiv || !e.glGetProgramInfoLog
                || !e.glGetActiveUniform || !e.glGetUniformLocation || !e.glDeleteProgram || !e.glUseProgram)
                return false;
            State& s = state();
            s = State();
            s.resolve = resolve;
            s.original = Original{ e.glShaderSource, e.glCompileShader, e.glGetShaderiv, e.glGetShaderInfoLog, e.glDeleteShader,
                e.glGetAttachedShaders, e.glLinkProgram, e.glGetProgramiv, e.glGetProgramInfoLog, e.glGetActiveUniform,
                e.glGetUniformLocation, e.glValidateProgram, e.glDeleteProgram, e.glUseProgram };
            e.glShaderSource = &shaderSource;
            e.glCompileShader = &compileShader;
            e.glGetShaderiv = &getShaderiv;
            e.glGetShaderInfoLog = &getShaderInfoLog;
            e.glDeleteShader = &deleteShader;
            e.glLinkProgram = &linkProgram;
            e.glGetProgramiv = &getProgramiv;
            e.glGetProgramInfoLog = &getProgramInfoLog;
            e.glGetActiveUniform = &getActiveUniform;
            e.glGetUniformLocation = &getUniformLocation;
            if (e.glValidateProgram)
                e.glValidateProgram = &validateProgram;
            e.glDeleteProgram = &deleteProgram;
            e.glUseProgram = &useProgram;
            mInstalled = true;
            return true;
        }
        bool installed() const { return mInstalled; }
        void quiet(bool on) { state().quiet = on; }

    private:
        static void shaderSource(unsigned shader, int count, const char** strings, const int* lengths)
        {
            State& s = state();
            s.original.glShaderSource(shader, count, strings, lengths);
            s.shaders.erase(shader);
            if (!s.quiet || !s.resolve)
                return;
            std::string source;
            for (int i = 0; i < count; ++i)
                if (lengths && lengths[i] >= 0)
                    source.append(strings[i], static_cast<std::size_t>(lengths[i]));
                else
                    source.append(strings[i]);
            std::vector<Name> names;
            if (s.resolve(source, names))
                s.shaders[shader] = Shader{ std::move(names), false };
        }

        static void compileShader(unsigned shader)
        {
            State& s = state();
            if (s.shaders.count(shader))
            {
                ++counts().compilesSkipped;
                return;
            }
            if (s.quiet)
                ++counts().compiles;
            s.original.glCompileShader(shader);
        }

        static void getShaderiv(unsigned shader, unsigned what, int* out)
        {
            State& s = state();
            if ((what == kCompileStatus || what == kInfoLogLength) && s.shaders.count(shader))
                *out = what == kCompileStatus ? 1 : 0;
            else
                s.original.glGetShaderiv(shader, what, out);
        }

        static void noLog(int size, int* length, char* log)
        {
            if (length)
                *length = 0;
            if (log && size > 0)
                *log = 0;
        }

        static void getShaderInfoLog(unsigned shader, int size, int* length, char* log)
        {
            State& s = state();
            if (s.shaders.count(shader))
                noLog(size, length, log);
            else
                s.original.glGetShaderInfoLog(shader, size, length, log);
        }

        static void deleteShader(unsigned shader)
        {
            state().shaders.erase(shader);
            state().original.glDeleteShader(shader);
        }

        static void linkProgram(unsigned program)
        {
            State& s = state();
            s.programs.erase(program);
            unsigned attached[16];
            int n = 0;
            s.original.glGetAttachedShaders(program, 16, &n, attached);
            int ours = 0;
            for (int i = 0; i < n; ++i)
                ours += s.shaders.count(attached[i]) ? 1 : 0;
            if (s.quiet && n > 0 && ours == n)
            {
                Linked linked;
                int next = 1;
                for (int i = 0; i < n; ++i)
                    for (const Name& name : s.shaders[attached[i]].names)
                        add(linked, name, next);
                s.programs[program] = std::move(linked);
                ++counts().linksSkipped;
                // OSG emptied the program's applied list for this link, and the bridge holds addresses in it until the
                // count of links moves. The counter may sit inside these entry points, where it sees no skipped link.
                glquiet::LinkCounter<Ext>::bump();
                return;
            }
            // A real link: the shaders held back are compiled now (WebGL has their source).
            for (int i = 0; i < n; ++i)
                if (const auto it = s.shaders.find(attached[i]); it != s.shaders.end() && !it->second.compiled)
                {
                    it->second.compiled = true;
                    if (s.quiet)
                        ++counts().compiles;
                    s.original.glCompileShader(attached[i]);
                }
            if (s.quiet)
                ++counts().links;
            s.original.glLinkProgram(program);
        }

        static void add(Linked& linked, const Name& name, int& next)
        {
            for (const Name& have : linked.names)
                if (have.name == name.name)
                    return; // both stages read it: one uniform
            linked.names.push_back(name);
            linked.at.push_back(next);
            next += name.size > 1 ? name.size : 1;
            const int length = static_cast<int>(name.name.size()) + 1;
            linked.longest = linked.longest < length ? length : linked.longest;
        }

        static void getProgramiv(unsigned program, unsigned what, int* out)
        {
            State& s = state();
            const auto it = s.programs.find(program);
            if (it == s.programs.end())
                return s.original.glGetProgramiv(program, what, out);
            switch (what)
            {
                case kLinkStatus:
                case kValidateStatus:
                    *out = 1;
                    break;
                case kActiveUniforms:
                    *out = static_cast<int>(it->second.names.size());
                    break;
                case kActiveUniformMaxLength:
                    *out = it->second.longest;
                    break;
                // Nothing reads the attributes (OSG binds them to fixed places before the link) nor the
                // blocks (their buffers are not bound while quiet) of a program that never draws.
                case kInfoLogLength:
                case kActiveAttributes:
                case kActiveAttributeMaxLength:
                case kActiveUniformBlocks:
                case kActiveUniformBlockMaxNameLength:
                    *out = 0;
                    break;
                default:
                    s.original.glGetProgramiv(program, what, out);
            }
        }

        static void getProgramInfoLog(unsigned program, int size, int* length, char* log)
        {
            State& s = state();
            if (s.programs.count(program))
                noLog(size, length, log);
            else
                s.original.glGetProgramInfoLog(program, size, length, log);
        }

        static void getActiveUniform(
            unsigned program, unsigned index, int size, int* length, int* elements, unsigned* type, char* name)
        {
            State& s = state();
            const auto it = s.programs.find(program);
            if (it == s.programs.end())
                return s.original.glGetActiveUniform(program, index, size, length, elements, type, name);
            if (index >= it->second.names.size())
                return noLog(size, length, name);
            const Name& n = it->second.names[index];
            std::size_t copied = 0;
            if (name && size > 0)
            {
                copied = n.name.size() < static_cast<std::size_t>(size) ? n.name.size() : static_cast<std::size_t>(size) - 1;
                std::memcpy(name, n.name.data(), copied);
                name[copied] = 0;
            }
            if (length)
                *length = static_cast<int>(copied);
            if (elements)
                *elements = n.size;
            if (type)
                *type = n.type;
        }

        static int getUniformLocation(unsigned program, const char* name)
        {
            State& s = state();
            const auto it = s.programs.find(program);
            if (it == s.programs.end())
                return s.original.glGetUniformLocation(program, name);
            std::string_view base(name);
            int element = 0;
            if (const std::size_t open = base.find('['); open != std::string_view::npos && base.back() == ']')
            {
                for (std::size_t i = open + 1; i + 1 < base.size(); ++i)
                {
                    if (base[i] < '0' || base[i] > '9' || element > 65535)
                        return -1;
                    element = element * 10 + (base[i] - '0');
                }
                base = base.substr(0, open);
            }
            const Linked& linked = it->second;
            for (std::size_t i = 0; i < linked.names.size(); ++i)
                if (linked.names[i].name == base)
                    return element < (linked.names[i].size > 1 ? linked.names[i].size : 1) ? linked.at[i] + element : -1;
            return -1;
        }

        static void validateProgram(unsigned program)
        {
            if (!state().programs.count(program))
                state().original.glValidateProgram(program);
        }

        static void deleteProgram(unsigned program)
        {
            state().programs.erase(program);
            state().original.glDeleteProgram(program);
        }

        static void useProgram(unsigned program)
        {
            state().original.glUseProgram(state().programs.count(program) ? 0u : program);
        }

        bool mInstalled = false;
    };
}
