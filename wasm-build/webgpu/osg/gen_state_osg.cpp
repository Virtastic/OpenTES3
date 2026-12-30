// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// See gen_state_osg.hpp.
#include "gen_state_osg.hpp"

#include "../gen/gen_frame.hpp"
#include "../gen/gen_gpu.hpp"
#include "../gen/gen_pack.hpp"
#include "gen_bridge.hpp"

#include <osg/AlphaFunc>
#include <osg/Geometry>
#include <osg/PolygonMode>
#include <osg/Program>
#include <osg/StateSet>
#include <osg/Uniform>

#include <components/sceneutil/pbrlite.hpp>

#include <algorithm>
#include <cstdio>
#include <cstring>
#include <optional>
#include <typeinfo>

namespace omw::gen
{
    namespace
    {
        using SA = osg::StateAttribute;

        // What the state of the pipeline, the shaders or their uniforms say already, or what no shader of ours can see.
        bool known(SA::Type type)
        {
            switch (type)
            {
                case SA::MATERIAL: // its uniforms osg_FrontMaterial_* count
                case SA::PROGRAM:
                case SA::ALPHAFUNC: // alphaRef and the shader's own test
                case SA::BLENDFUNC:
                case SA::BLENDEQUATION:
                case SA::CULLFACE:
                case SA::FRONTFACE:
                case SA::DEPTH:
                case SA::COLORMASK:
                case SA::POLYGONOFFSET:
                case SA::POLYGONMODE: // looked at below
                case SA::STENCIL: // counts only with its mode
                case SA::SHADEMODEL:
                case SA::LIGHTMODEL:
                    return true;
                default:
                    return false;
            }
        }
        bool known(SA::GLMode mode)
        {
            switch (mode)
            {
                case GL_BLEND: // pushedGlState's
                case GL_DEPTH_TEST:
                case GL_CULL_FACE:
                case GL_POLYGON_OFFSET_FILL:
                case GL_SAMPLE_ALPHA_TO_COVERAGE:
                case GL_ALPHA_TEST: // the shader's
                case GL_LIGHTING:
                case GL_NORMALIZE:
                case GL_RESCALE_NORMAL:
                case GL_COLOR_MATERIAL:
                case GL_FOG:
                    return true;
                default:
                    return false;
            }
        }
        // The same for all shapes of the frame: a shape with its own has no place for it.
        bool ofTheFrame(std::string_view name)
        {
            for (const FrameMember& m : kFrameMembers)
                if (m.name == name)
                    return true;
            for (const FrameMember& m : kFrame2Members)
                if (m.name == name)
                    return true;
            return false;
        }

        const osg::Uniform* topUniform(const osg::State& s, std::string_view name)
        {
            const auto& all = s.getUniformMap();
            const auto it = all.find(std::string(name));
            return it == all.end() || it->second.uniformVec.empty() ? nullptr : it->second.uniformVec.back().first;
        }
        const osg::StateAttribute* topAttribute(const osg::State& s, SA::Type type)
        {
            const auto& all = s.getAttributeMap();
            const auto it = all.find(SA::TypeMemberPair(type, 0));
            return it == all.end() || it->second.attributeVec.empty() ? nullptr : it->second.attributeVec.back().first;
        }

        // A value only a newer tree sets at its root (windowGlow, OT3-1245, whiteWater, OT3-1264, flameBreath, OT3-1240: 0 as GL has it), or one that today's
        // path fills without a StateSet of the graph.
        bool mayLack(std::string_view name)
        {
            return name == "windowGlow" || name == "whiteWater" || name == "flameBreath" || name == "alphaRef";
        }

        class Pushed
        {
        public:
            explicit Pushed(osg::State& s)
                : mState(s)
            {
            }
            ~Pushed() { mState.popAllStateSets(); }
            void push(const osg::StateSet* s)
            {
                if (s)
                    mState.pushStateSet(s);
            }

        private:
            osg::State& mState;
        };
    }

    void StateReader::setBase(const std::vector<const osg::StateSet*>& base)
    {
        mBase.assign(base.begin(), base.end());
    }

    StateReader::Answer StateReader::never(const std::string& why)
    {
        if (mSaid.insert(why).second)
            std::printf("[gpu] wgen: stays on the old path: %s\n", why.c_str());
        return Answer::Never;
    }

    MaterialHandle StateReader::acquire(
        const std::vector<const osg::StateSet*>& chain, const osg::Geometry& shape, Answer* why)
    {
        MaterialDesc d;
        return take(read(chain, shape, d), d, why);
    }

    MaterialHandle StateReader::acquireGround(
        const std::vector<const osg::StateSet*>& chain, const osg::Geometry& shape, Answer* why)
    {
        MaterialDesc d;
        return take(read(chain, shape, d, Surface::Ground), d, why);
    }

    MaterialHandle StateReader::take(Answer a, const MaterialDesc& d, Answer* why)
    {
        if (why)
            *why = a;
        return a == Answer::Yes ? mTable.acquire(d) : MaterialHandle();
    }

    StateReader::Answer StateReader::read(
        const std::vector<const osg::StateSet*>& chain, const osg::Geometry& shape, MaterialDesc& out, Surface surface)
    {
        // What the old path streams every frame, and what it draws without indices, is never on the card in the form we use.
        if (surface == Surface::Ground ? std::string_view(shape.className()) != "TerrainDrawable" : typeid(shape) != typeid(osg::Geometry))
            return never("a shape that moves by itself");
        if (shape.getNumPrimitiveSets() == 0 || !shape.getVertexArray())
            return never("an empty shape");
        for (unsigned i = 0; i < shape.getNumPrimitiveSets(); ++i)
        {
            const osg::PrimitiveSet* p = shape.getPrimitiveSet(i);
            if (!p->getDrawElements())
                return never("a shape without indices");
            if (p->getNumInstances() > 0)
                return never("an instanced shape");
        }

        if (!mState)
            mState = new osg::State;
        Pushed pushed(*mState);
        for (const auto& s : mBase)
            pushed.push(s);
        for (const osg::StateSet* s : chain)
            pushed.push(s);
        return readPushed(chain, out, surface);
    }

    StateReader::Answer StateReader::readPushed(
        const std::vector<const osg::StateSet*>& chain, MaterialDesc& out, Surface surface)
    {
        namespace bridge = OmwWgpu::GenBridge;
        const bool ground = surface == Surface::Ground;
        out = MaterialDesc();

        for (const osg::StateSet* s : chain)
        {
            if (!s)
                continue;
            for (const auto& [type, attribute] : s->getAttributeList())
                if (!known(type.first))
                    return never(std::string("it has its own ") + attribute.first->className());
            for (const auto& [mode, value] : s->getModeList())
                if ((value & SA::ON) && !known(mode))
                {
                    char text[48];
                    std::snprintf(text, sizeof text, "it turns on GL mode 0x%04x", unsigned(mode));
                    return never(text);
                }
            for (const auto& [name, uniform] : s->getUniformList())
                if (ofTheFrame(name))
                    return never("it has its own " + name);
            if (s->getRenderBinMode() != osg::StateSet::INHERIT_RENDERBIN_DETAILS && !s->getBinName().empty()
                && s->getBinName() != "RenderBin")
                return never("it is drawn in the bin " + s->getBinName());
        }
        if (const auto* m = static_cast<const osg::PolygonMode*>(topAttribute(*mState, SA::POLYGONMODE)))
            if (m->getMode(osg::PolygonMode::FRONT) != osg::PolygonMode::FILL || m->getMode(osg::PolygonMode::BACK) != osg::PolygonMode::FILL)
                return never("it is drawn as lines or points");

        const OmwWgpu::GlDrawState gl = bridge::pushedGlState(*mState);
        std::optional<std::uint64_t> state = ground ? packGroundState(gl) : packState(gl);
        if (!state)
            return never("blending, or an unusual depth or cull state");
        // The shader visitor leaves the comparison on the shape (RemovedAlphaFunc); the value goes with the block, as alphaRef.
        const auto* test = ground || !cutoutsTaken() ? nullptr : static_cast<const osg::AlphaFunc*>(topAttribute(*mState, SA::ALPHAFUNC));
        const bool cut = test && test->getFunction() != osg::AlphaFunc::ALWAYS;
        if (cut && !(state = cutOutState(*state, test->getFunction())))
            return never("an unusual alpha test");
        out.state = *state;

        // The shaders and textures have to be the shape's own. What stands above the scene root changes while the game runs (shadows
        // switched on or off put another StateSet there, with a texture of its own on unit 0): nothing here may come from it.
        const auto own = [&](auto&& has) { return std::any_of(chain.begin(), chain.end(), [&](const osg::StateSet* s) { return s && has(*s); }); };

        // ---- the shaders ----
        const auto* program = static_cast<const osg::Program*>(topAttribute(*mState, SA::PROGRAM));
        if (!program || !own([&](const osg::StateSet& s) { return s.getAttribute(SA::PROGRAM) == program; }))
            return never("no shader of its own");
        const osg::Shader* stages[2] = {};
        for (unsigned i = 0; i < program->getNumShaders(); ++i)
        {
            const osg::Shader* s = program->getShader(i);
            const int stage = s->getType() == osg::Shader::VERTEX ? 0 : s->getType() == osg::Shader::FRAGMENT ? 1 : -1;
            if (stage < 0 || stages[stage])
                return never("a program of more than two shaders");
            stages[stage] = s;
        }
        if (!stages[0] || !stages[1])
            return never("a program of fewer than two shaders");
        const std::string vertex = bridge::shaderHash16(stages[0], *mState), fragment = bridge::shaderHash16(stages[1], *mState);
        if (vertex.empty() || fragment.empty())
            return Answer::NotYet;
        out.vertexModule = hashOfName(vertex);
        out.fragmentModule = hashOfName(fragment);

        // ---- its block ----
        // Not in the graph: SharedUniformStateUpdater hands these two to whatever has none of its own.
        for (int i = 0; i < 4; ++i)
        {
            out.block.matF0[i] = SceneUtil::kPbrDefaultF0[i];
            out.block.matParams[i] = SceneUtil::kPbrDefaultParams[i];
        }
        for (const MaterialMember& m : kMaterialMembers)
        {
            const GroundBase* base = ground ? groundBase(m.name) : nullptr;
            if (ground && !base)
                continue; // no shader of the ground reads it (gen-ground.mjs)
            const osg::Uniform* u = topUniform(*mState, m.name);
            if (!u)
            {
                if ((base && !base->needed) || (mayLack(m.name) && !(cut && m.name == "alphaRef")) || m.name == "matF0" || m.name == "matParams")
                    continue;
                return never("no " + std::string(m.name));
            }
            const osg::FloatArray* f = u->getFloatArray();
            const osg::IntArray* i = u->getIntArray();
            const void* values = f && !f->empty() ? static_cast<const void*>(&(*f)[0]) : i && !i->empty() ? &(*i)[0] : nullptr;
            const std::uint32_t count = static_cast<std::uint32_t>(f ? f->size() : i ? i->size() : 0);
            if (!values || !setMember(out.block, m.name, values, count, !f))
                return never(std::string(m.name) + " is of another type");
        }
        if (ground)
            for (const GroundMember& m : kGroundMembers)
            {
                const osg::Uniform* u = topUniform(*mState, m.name);
                if (!u && !m.needed)
                    continue;
                const osg::FloatArray* f = u ? u->getFloatArray() : nullptr;
                if (!f || f->empty() || !setGroundMember(out.ground, m.name, &(*f)[0], static_cast<std::uint32_t>(f->size())))
                    return never("the ground without a good " + std::string(m.name));
            }

        // ---- its maps ----
        for (std::uint32_t m = 0; m < mapCount(surface); ++m)
        {
            const osg::Uniform* u = topUniform(*mState, mapName(surface, m));
            int unit = -1;
            if (!u || !u->get(unit) || unit < 0)
                continue;
            const osg::Texture* texture = bridge::pushedTexture(*mState, static_cast<unsigned>(unit));
            if (!texture || !own([&](const osg::StateSet& s) { return s.getTextureAttribute(static_cast<unsigned>(unit), SA::TEXTURE) == texture; }))
                continue; // whoever reads it all the same is refused by Gpu
            const OmwWgpu::TextureSource* source = bridge::textureSource(texture);
            if (!source)
                return Answer::NotYet;
            if (source->renderTarget || source->storage || source->shadowCompare)
                return never("a surface that shows a picture drawn in the game");
            out.maps[m].texture = static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(source->id));
            out.maps[m].sampler = source->sampler.key();
        }
        return Answer::Yes;
    }

    bool StateReader::check(MaterialHandle h, const Gpu& gpu, const OmwWgpu::DrawInputs& in, const OmwWgpu::GlDrawState& gl,
        const std::string& vertexHash16, const std::string& fragmentHash16)
    {
        const MaterialDesc* d = mTable.get(h);
        if (!d)
            return true;
        bool same = true;
        const auto differs = [&](const std::string& what, const std::string& detail) {
            same = false;
            if (mSaid.insert("differs " + what).second)
                std::printf("[gpu] wgen: check: another %s than today's: %s\n", what.c_str(), detail.c_str());
        };
        if (d->vertexModule != hashOfName(vertexHash16) || d->fragmentModule != hashOfName(fragmentHash16))
        {
            char ours[40];
            std::snprintf(ours, sizeof ours, "%016llx %016llx", static_cast<unsigned long long>(d->vertexModule),
                static_cast<unsigned long long>(d->fragmentModule));
            differs("shader", std::string(ours) + ", not " + vertexHash16 + " " + fragmentHash16);
            return false; // what it reads is another question then
        }
        const Surface surface = surfaceOf(d->state);
        std::optional<std::uint64_t> state = surface == Surface::Ground ? packGroundState(gl) : packState(gl);
        if (state && surface == Surface::CutOut) // which comparison: the shader's name says so, and it is the same
            state = cutOutState(*state, testOf(d->state));
        if (!state || *state != d->state)
            differs("state", std::to_string(d->state) + ", not " + std::to_string(state.value_or(0)));
        for (const MaterialMember& m : kMaterialMembers)
        {
            if (!gpu.reads(d->vertexModule, false, m.name) && !gpu.reads(d->fragmentModule, true, m.name))
                continue;
            GpuMaterial theirs{};
            OmwWgpu::UniformValue v;
            if (in.uniform(m.name, v)
                && !setMember(theirs, m.name, v.floats ? static_cast<const void*>(v.floats) : v.ints, static_cast<std::uint32_t>(v.count), !v.floats))
            {
                differs(std::string(m.name), "its type");
                continue;
            }
            const auto* a = reinterpret_cast<const unsigned char*>(&d->block) + m.offset;
            const auto* b = reinterpret_cast<const unsigned char*>(&theirs) + m.offset;
            if (std::memcmp(a, b, m.count * 4) == 0)
                continue;
            std::string text;
            for (const unsigned char* from : { a, b })
            {
                text += from == b ? ", not" : "";
                for (std::uint32_t i = 0; i < m.count; ++i)
                {
                    float f;
                    std::int32_t n;
                    std::memcpy(&f, from + i * 4, 4);
                    std::memcpy(&n, from + i * 4, 4);
                    text += " " + (m.integer ? std::to_string(n) : std::to_string(f));
                }
            }
            differs(std::string(m.name), text);
        }
        if (surface == Surface::Ground)
            for (const GroundMember& m : kGroundMembers)
            {
                if (!gpu.reads(d->vertexModule, false, m.name) && !gpu.reads(d->fragmentModule, true, m.name))
                    continue;
                GpuGroundMore theirs{};
                OmwWgpu::UniformValue v;
                if (in.uniform(m.name, v) && (!v.floats || !setGroundMember(theirs, m.name, v.floats, static_cast<std::uint32_t>(v.count))))
                    differs(std::string(m.name), "its type");
                else if (std::memcmp(reinterpret_cast<const unsigned char*>(&d->ground) + m.offset,
                             reinterpret_cast<const unsigned char*>(&theirs) + m.offset, m.count * 4)
                    != 0)
                    differs(std::string(m.name), "the ground's");
            }
        const std::uint32_t maps = gpu.maps(d->fragmentModule, surface);
        for (std::uint32_t m = 0; m < mapCount(surface); ++m)
        {
            if (!(maps >> m & 1))
                continue;
            OmwWgpu::UniformValue unit;
            const OmwWgpu::TextureSource* t = in.uniform(mapName(surface, m), unit) && unit.ints && unit.count && unit.ints[0] >= 0
                ? in.texture(static_cast<std::uint32_t>(unit.ints[0]))
                : nullptr;
            if (!t)
                differs(std::string(mapName(surface, m)), "today's has none");
            else if (d->maps[m].texture != static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(t->id)))
                differs(std::string(mapName(surface, m)), t->name);
            else if (d->maps[m].sampler != t->sampler.key())
                differs(std::string(mapName(surface, m)) + " sampler", t->name);
        }
        return same;
    }

    MaterialHandle StateReader::pick(const Group& piece, const OmwWgpu::DrawInputs& in) const
    {
        const auto theirs = [&](std::string_view name) -> std::uint64_t {
            OmwWgpu::UniformValue unit;
            const OmwWgpu::TextureSource* t = in.uniform(name, unit) && unit.ints && unit.count && unit.ints[0] >= 0
                ? in.texture(static_cast<std::uint32_t>(unit.ints[0]))
                : nullptr;
            return t ? static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(t->id)) : 0;
        };
        const std::uint64_t diffuse = theirs("diffuseMap"), blend = theirs("blendMap");
        for (const Part& p : piece.parts)
            if (const MaterialDesc* d = mTable.get(p.material); d && d->maps[0].texture == diffuse
                && (d->maps[2].texture == 0 || d->maps[2].texture == blend)) // kGroundMapNames; no two passes share a blend map
                return p.material;
        return MaterialHandle();
    }
}
