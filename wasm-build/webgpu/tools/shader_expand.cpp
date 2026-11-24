// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-247 (WG5): expand shader permutations on the HOST exactly as the web engine does, without
// a browser. It compiles the engine's own components/shader/shadermanager.cpp with
// __EMSCRIPTEN__ (so the web-only $link merge, dedupe and GLES rewrite run) and then applies
// OSG's convertVertexShaderSourceToOsgBuiltIns (copied below from deps/src/osg State.cpp, with
// the state the web engine sets: setUseModelViewAndProjectionUniforms(true),
// setUseVertexAttributeAliasing(true), compact aliasing with 8 texture units). The result is the
// string the browser's glShaderSource receives, i.e. what ?shaderlog=1 captures.
//
// Never part of an engine build. Built and run by wasm-build/webgpu/permutations.mjs:
//   g++ -std=c++20 ... shader_expand.cpp -Wl,--unresolved-symbols=ignore-all -no-pie
// (the OSG symbols ShaderManager references, e.g. osg::Shader, are never called on this path).
//
// `shader_expand --fx-flat` prints the omwfx flat uniform block instead (see main).
// Input (argv[2]): a spec file of blocks
//   >compatibility/objects.vert            template (prefix added when it has no root)
//   key=value                               per-shader defines (one per line)
//   .                                       end of block
// and lines `@key=value` (global defines, before any block). Output (argv[3]): per block
//   === <index> <ok|fail> <byteLength>\n<source>\n
// Errors (undefined @define, missing file) go to stderr through the engine's own Log lines.

#include <algorithm>
#include <cassert>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <format>
#include <mutex>
#include <optional>
#include <regex>
#include <system_error>
#include <unordered_map>
#include <fstream>
#include <iostream>
#include <map>
#include <set>
#include <sstream>
#include <string>
#include <vector>

#include <osg/Program>
#include <osg/Shader>
#include <osg/Uniform>
#include <osgViewer/Viewer>

#include <components/debug/debuglog.hpp>
#include <components/files/conversion.hpp>
#include <components/misc/pathhelpers.hpp>
#include <components/misc/strings/algorithm.hpp>
#include <components/misc/strings/conversion.hpp>

// Reach ShaderManager's template cache and createSourceFromTemplate / mergeLinkedShadersForGLES.
#define private public
#define protected public
#define __EMSCRIPTEN__ 1
#include "../../../openmw/components/shader/shadermanager.cpp"
#include <components/fx/stateupdater.hpp>
#undef __EMSCRIPTEN__
#undef private
#undef protected

// components/files/conversion.cpp (parseIncludes names included files with it).
std::string Files::pathToUnicodeString(const std::filesystem::path& path)
{
    return path.string();
}
std::string Files::pathToUnicodeString(std::filesystem::path&& path)
{
    return path.string();
}

Debug::Level Log::sMinDebugLevel = Debug::Error;
bool Log::sWriteLevel = false;
Log::Log(Debug::Level level)
    : mShouldLog(level <= Debug::Error)
{
}
Log::~Log()
{
    if (mShouldLog)
        std::cout << std::endl;
}
Log& Log::operator<<(const std::filesystem::path& rhs)
{
    if (mShouldLog)
        std::cout << rhs.string();
    return *this;
}

namespace
{
    // ---- osg::State::convertVertexShaderSourceToOsgBuiltIns (deps/src/osg/src/osg/State.cpp) ----
    // OSG 3.6 applies it to EVERY stage (Shader.cpp compileShader: its stage check is commented out).
    bool osgReplace(std::string& str, const std::string& original, const std::string& phrase)
    {
        if (original.empty())
            return false;
        bool replaced = false;
        std::string::size_type pos = 0;
        while ((pos = str.find(original, pos)) != std::string::npos)
        {
            std::string::size_type end = pos + original.size();
            if (end < str.size())
            {
                char c = str[end];
                if ((c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z'))
                {
                    pos = end;
                    continue;
                }
            }
            replaced = true;
            str.replace(pos, original.size(), phrase);
        }
        return replaced;
    }

    void replaceAndInsert(std::string& source, std::string::size_type declPos, const std::string& from,
        const std::string& to, const std::string& qualifier, const std::string& prefix)
    {
        if (osgReplace(source, from, to))
            source.insert(declPos, qualifier + prefix + to + std::string(";\n"));
    }

    // State_Utils::substitudeEnvVars with an empty DisplaySettings: every $NAME is erased.
    void substituteEnvVars(std::string& str)
    {
        std::string::size_type pos = 0;
        while (pos < str.size() && ((pos = str.find_first_of("$'\"", pos)) != std::string::npos))
        {
            if (str[pos] == '"' || str[pos] == '\'')
            {
                std::string::size_type q = pos++;
                pos = str.find(str[q], pos);
                if (pos != std::string::npos)
                    ++pos;
            }
            else
            {
                std::string::size_type start = pos++;
                pos = str.find_first_not_of(
                    "ABCDEFGHIJKLMNOPQRTSUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_", pos);
                str.erase(start, (pos != std::string::npos ? pos : str.size()) - start);
                pos = start;
            }
        }
    }

    void convertToOsgBuiltIns(std::string& source)
    {
        substituteEnvVars(source);
        std::string attributeQualifier("attribute ");
        std::string::size_type declPos = source.rfind("#version ");
        if (declPos != std::string::npos)
        {
            declPos = source.find(" ", declPos);
            declPos = source.find_first_not_of(std::string(" "), declPos);
            std::string versionNumber(source, declPos, 3);
            if (atoi(versionNumber.c_str()) >= 130)
                attributeQualifier = "in ";
            declPos = source.find('\n', declPos);
            declPos = declPos != std::string::npos ? declPos + 1 : source.length();
        }
        else
            declPos = 0;
        std::string::size_type extPos = source.rfind("#extension ");
        if (extPos != std::string::npos)
        {
            declPos = source.find('\n', extPos);
            declPos = declPos != std::string::npos ? declPos + 1 : source.length();
        }
        // setUseModelViewAndProjectionUniforms(true)
        osgReplace(source, "ftransform()", "gl_ModelViewProjectionMatrix * gl_Vertex");
        replaceAndInsert(source, declPos, "gl_ModelViewMatrix", "osg_ModelViewMatrix", "uniform ", "mat4 ");
        replaceAndInsert(
            source, declPos, "gl_ModelViewProjectionMatrix", "osg_ModelViewProjectionMatrix", "uniform ", "mat4 ");
        replaceAndInsert(source, declPos, "gl_ProjectionMatrix", "osg_ProjectionMatrix", "uniform ", "mat4 ");
        replaceAndInsert(source, declPos, "gl_NormalMatrix", "osg_NormalMatrix", "uniform ", "mat3 ");
        // setUseVertexAttributeAliasing(true), resetVertexAttributeAlias(compact=true, 8 units)
        replaceAndInsert(source, declPos, "gl_Vertex", "osg_Vertex", attributeQualifier, "vec4 ");
        replaceAndInsert(source, declPos, "gl_Normal", "osg_Normal", attributeQualifier, "vec3 ");
        replaceAndInsert(source, declPos, "gl_Color", "osg_Color", attributeQualifier, "vec4 ");
        replaceAndInsert(source, declPos, "gl_SecondaryColor", "osg_SecondaryColor", attributeQualifier, "vec4 ");
        replaceAndInsert(source, declPos, "gl_FogCoord", "osg_FogCoord", attributeQualifier, "float ");
        for (int i = 0; i < 8; ++i)
            replaceAndInsert(source, declPos, "gl_MultiTexCoord" + std::to_string(i),
                "osg_MultiTexCoord" + std::to_string(i), attributeQualifier, "vec4 ");
    }

    // ShaderManager::getShader's text path (shadermanager.cpp), minus the osg::Shader it wraps.
    bool expand(Shader::ShaderManager& m, std::string templateName, const Shader::ShaderManager::DefineMap& defines,
        std::string& out)
    {
        if (getRootPrefix(templateName).empty())
            templateName = "compatibility/" + templateName;
        auto templateIt = m.mShaderTemplates.find(templateName);
        if (templateIt == m.mShaderTemplates.end())
        {
            std::ifstream stream(m.mPath / templateName);
            if (stream.fail())
            {
                std::cerr << "Failed to open shader " << (m.mPath / templateName) << "\n";
                return false;
            }
            std::stringstream buffer;
            buffer << stream.rdbuf();
            int fileNumber = 1;
            std::string source = buffer.str();
            std::set<std::filesystem::path> insertedPaths;
            if (!addLineDirectivesAfterConditionalBlocks(source)
                || !parseIncludes(m.mPath, source, templateName, fileNumber, {}, insertedPaths))
                return false;
            templateIt = m.mShaderTemplates.insert(std::make_pair(templateName, source)).first;
        }
        std::string shaderSource = templateIt->second;
        std::vector<std::string> linkedShaderNames;
        if (!m.createSourceFromTemplate(shaderSource, linkedShaderNames, templateName, defines))
            return false;
        m.mergeLinkedShadersForGLES(shaderSource, linkedShaderNames, defines, getShaderType(templateName));
        convertToOsgBuiltIns(shaderSource);
        out = std::move(shaderSource);
        return true;
    }
}

int main(int argc, char** argv)
{
    // The flat omw_* uniform declarations the web build puts in every omwfx pass header
    // (fx/stateupdater.cpp sFlatDefinition, fx/pass.cpp @uboStruct on __EMSCRIPTEN__).
    if (argc == 2 && std::string(argv[1]) == "--fx-flat")
    {
        std::fputs(Fx::StateUpdater::UniformData::getFlatDefinition("omw_").c_str(), stdout);
        return 0;
    }
    if (argc != 4)
    {
        std::cerr << "usage: shader_expand <shader dir> <spec file> <out file>\n";
        return 2;
    }
    std::cout.rdbuf(std::cerr.rdbuf()); // the engine's Log lines go to stderr
    Shader::ShaderManager m;
    m.setShaderPath(argv[1]);
    std::ifstream spec(argv[2]);
    std::ofstream out(argv[3], std::ios::binary);
    if (!spec || !out)
    {
        std::cerr << "cannot open spec or output\n";
        return 2;
    }
    Shader::ShaderManager::DefineMap globals;
    std::string line, tmpl;
    Shader::ShaderManager::DefineMap defines;
    bool inBlock = false, globalsSet = false;
    int index = 0, failures = 0;
    auto kv = [](const std::string& s, Shader::ShaderManager::DefineMap& map) {
        const std::size_t eq = s.find('=');
        if (eq == std::string::npos)
            return false;
        map[s.substr(0, eq)] = s.substr(eq + 1);
        return true;
    };
    while (std::getline(spec, line))
    {
        if (!inBlock)
        {
            if (line.empty())
                continue;
            if (line[0] == '@')
            {
                if (!kv(line.substr(1), globals))
                    return 2;
                continue;
            }
            if (line[0] != '>')
            {
                std::cerr << "bad spec line: " << line << "\n";
                return 2;
            }
            if (!globalsSet)
            {
                m.mGlobalDefines = globals;
                globalsSet = true;
            }
            tmpl = line.substr(1);
            defines.clear();
            inBlock = true;
            continue;
        }
        if (line == ".")
        {
            std::string src;
            const bool ok = expand(m, tmpl, defines, src);
            if (!ok)
            {
                ++failures;
                std::cerr << "expand failed: block " << index << " " << tmpl << "\n";
            }
            out << "=== " << index << " " << (ok ? "ok" : "fail") << " " << src.size() << "\n" << src << "\n";
            ++index;
            inBlock = false;
            continue;
        }
        if (!kv(line, defines))
        {
            std::cerr << "bad define line: " << line << "\n";
            return 2;
        }
    }
    return failures ? 1 : 0;
}
