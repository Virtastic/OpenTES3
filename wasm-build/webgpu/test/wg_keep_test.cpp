// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1029 (round 11): wg_keep.hpp, the check that keeps a draw from an earlier frame, on stand-ins shaped
// as osg::StateSet's containers (modes, attributes, texture modes and attributes, uniforms, defines):
// a leaf chain of three levels (the scene root's frame uniforms, a light list, the drawable's material)
// recorded once, then frames in which one thing moves at a time. Each must give the verdict the bridge
// relies on: kept (with exactly the sources that moved, found again in a new StateSet), or refused:
//   - a state change (an attribute added, one changed in place, a mode, a define, a uniform's override);
//   - a texture swap (another texture on a unit read; the same texture's contents);
//   - a light change (new light-list StateSet and uniforms every frame, OpenMW's LightManager; a value set
//     in place; the light count; another set of names);
//   - an animated or skinned mesh (the geometry's stamp);
//   - a moving object (the model-view is never part of the record: kept, nothing moved);
//   - a culled-then-visible object (frames without a check between: still kept, a change between found);
// and the pieces: OSG's stack rule (OVERRIDE / PROTECTED) for uniforms and textures, extendChain against
// buildChain, the per-pass memo, the apply replay, the backoff and the ?wgkeep switch.
#include "../wg_keep.hpp"
#include "check.hpp"

#include <algorithm>
#include <map>
#include <memory>
#include <string>
#include <utility>
#include <vector>

namespace K = omw::wg::keep;

namespace
{
    constexpr unsigned kOverride = 0x2, kProtected = 0x4; // osg::StateAttribute's bits
    constexpr unsigned kTexture = 0; // StateAttribute::TEXTURE's stand-in
    constexpr unsigned kBlend = 1, kProgram = 2, kDepth = 3;

    struct Uniform
    {
        unsigned id = 0;
        unsigned modified = 0;
        unsigned getNameID() const { return id; }
        unsigned getModifiedCount() const { return modified; }
    };
    struct Attribute
    {
        std::uint64_t content = 0; // what the bridge's attributeContent reads of it
    };
    template <class T>
    struct Ref // osg::ref_ptr's shape
    {
        T* p = nullptr;
        T* get() const { return p; }
        T* operator->() const { return p; }
    };
    using ModeList = std::map<unsigned, unsigned>;
    using AttributeList = std::map<std::pair<unsigned, unsigned>, std::pair<Ref<Attribute>, unsigned>>;
    using UniformList = std::map<std::string, std::pair<Ref<Uniform>, unsigned>>;
    using DefineList = std::map<std::string, std::pair<std::string, unsigned>>;
    struct Set // osg::StateSet's shape
    {
        ModeList modes;
        AttributeList attributes;
        std::vector<ModeList> textureModes;
        std::vector<AttributeList> textureAttributes;
        UniformList uniforms;
        DefineList defines;
        const ModeList& getModeList() const { return modes; }
        const AttributeList& getAttributeList() const { return attributes; }
        const std::vector<ModeList>& getTextureModeList() const { return textureModes; }
        const std::vector<AttributeList>& getTextureAttributeList() const { return textureAttributes; }
        const UniformList& getUniformList() const { return uniforms; }
        const DefineList& getDefineList() const { return defines; }
    };

    // Objects live for the whole test (the bridge holds what a record names: an address is an identity).
    std::vector<std::unique_ptr<Uniform>> gUniforms;
    std::vector<std::unique_ptr<Attribute>> gAttributes;
    std::vector<std::unique_ptr<Set>> gSets;
    Uniform* uniform(unsigned id)
    {
        gUniforms.push_back(std::make_unique<Uniform>(Uniform{ id, 1 }));
        return gUniforms.back().get();
    }
    Attribute* attribute(std::uint64_t content = 0)
    {
        gAttributes.push_back(std::make_unique<Attribute>(Attribute{ content }));
        return gAttributes.back().get();
    }
    Set* set()
    {
        gSets.push_back(std::make_unique<Set>());
        return gSets.back().get();
    }
    void addUniform(Set& s, const std::string& name, unsigned id, unsigned value = 0)
    {
        s.uniforms[name] = { Ref<Uniform>{ uniform(id) }, value };
    }
    void setTexture(Set& s, unsigned unit, Attribute* tex, unsigned value = 0)
    {
        if (s.textureAttributes.size() <= unit)
            s.textureAttributes.resize(unit + 1);
        s.textureAttributes[unit][{ kTexture, 0 }] = { Ref<Attribute>{ tex }, value };
    }

    std::uint64_t content(const Attribute* a) { return a ? a->content : 0; }

    K::SetHash hashOf(const Set& s) { return K::hashSet(s, kTexture, content); }

    K::Chain chainOf(const std::vector<const Set*>& sets)
    {
        K::Chain c;
        K::buildChain(sets.data(), sets.size(), kTexture, kOverride, kProtected,
            [&](const Set& s) -> const K::SetHash& {
                static K::SetHash h;
                h = hashOf(s);
                return h;
            },
            c);
        return c;
    }

    // The bridge's KeepOps: uniforms by name, versions, the textures' contents (by texture, as recorded).
    struct Ops
    {
        std::map<const void*, bool> textureChanged;
        bool lose = false; // uniformAt finds nothing (a name the level no longer has)
        const void* uniformAt(const void* set, const std::string& name) const
        {
            if (lose || !set)
                return nullptr;
            const auto& list = static_cast<const Set*>(set)->uniforms;
            const auto it = list.find(name);
            return it != list.end() ? it->second.first.get() : nullptr;
        }
        std::uint32_t versionOf(const void* u) const { return static_cast<const Uniform*>(u)->modified; }
        bool textureCurrent(const K::TextureUse& t) const
        {
            const auto it = textureChanged.find(t.texture);
            return it == textureChanged.end() || !it->second;
        }
    };

    // The leaf: root (frame uniforms; projectionMatrix answered remapped), a light list, the material.
    struct World
    {
        Set* root = set();
        Set* light = set();
        Set* material = set();
        Attribute* program = attribute(7);
        Attribute* diffuse = attribute(100);
        std::uint64_t geometry = 0x51;
        std::uint64_t epoch = 3;
        std::vector<std::string> asked = { "projectionMatrix", "fogColor", "LightBuffer", "PointLightCount", "diffuseColor",
            "diffuseMap" };

        World()
        {
            addUniform(*root, "projectionMatrix", 1);
            addUniform(*root, "fogColor", 2);
            root->modes[0x0b71] = 1; // depth test
            root->attributes[{ kDepth, 0 }] = { Ref<Attribute>{ attribute(0x203) }, 0 };
            freshLights();
            material->attributes[{ kProgram, 0 }] = { Ref<Attribute>{ program }, 0 };
            addUniform(*material, "diffuseColor", 5);
            addUniform(*material, "diffuseMap", 6);
            setTexture(*material, 0, diffuse);
        }
        // OpenMW's light lists: a new StateSet with new uniforms, the same names, every frame.
        void freshLights()
        {
            Set* l = set();
            addUniform(*l, "LightBuffer", 3);
            addUniform(*l, "PointLightCount", 4);
            light = l;
        }
        std::vector<const Set*> sets() const { return { root, light, material }; }
        K::Chain chain() const { return chainOf(sets()); }

        // What the bridge's completeKeep makes after a full draw.
        K::Record record() const
        {
            K::Record r;
            const K::Chain c = chain();
            const std::vector<const Set*> s = sets();
            for (std::uint32_t i = 0; i < asked.size(); ++i)
            {
                int level = -1;
                const void* top = K::uniformTop(s.data(), s.size(), asked[i], kOverride, kProtected, level);
                CHECK(top != nullptr && level >= 0);
                K::Source src;
                src.name = asked[i];
                src.level = static_cast<std::uint8_t>(level);
                src.uniform = top;
                src.version = static_cast<const Uniform*>(top)->modified;
                src.scene = i;
                src.projection = asked[i] == "projectionMatrix";
                r.sources.push_back(src);
            }
            CHECK(r.sortSources());
            r.textures.push_back(K::TextureUse{ 0, c.textures[0], nullptr });
            r.geometry = geometry;
            r.epoch = epoch;
            r.setChain(c);
            r.valid = true;
            return r;
        }
    };

    K::Verdict check(K::Record& r, const World& w, Ops& ops, std::vector<std::uint32_t>& changed, std::uint64_t& refound)
    {
        return K::check(r, w.chain(), w.geometry, w.epoch, ops, changed, refound);
    }
    K::Verdict check(K::Record& r, const World& w)
    {
        Ops ops;
        std::vector<std::uint32_t> changed;
        std::uint64_t refound = 0;
        return check(r, w, ops, changed, refound);
    }
    // The names of the sources check() said moved.
    std::vector<std::string> movedNames(const K::Record& r, const std::vector<std::uint32_t>& changed)
    {
        std::vector<std::string> n;
        for (const std::uint32_t i : changed)
            n.push_back(r.sources[i].name);
        std::sort(n.begin(), n.end());
        return n;
    }

    void unchangedAndMoving()
    {
        World w;
        K::Record r = w.record();
        Ops ops;
        std::vector<std::uint32_t> changed;
        std::uint64_t refound = 0;
        // A frame like the last one, the object moved (only its model-view: never in the record).
        CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
        CHECK(changed.empty() && refound == 0);
        CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
        // no record
        K::Record none;
        CHECK(check(none, w) == K::Verdict::None);
        // a program linked since
        K::Record e = w.record();
        w.epoch = 4;
        CHECK(check(e, w) == K::Verdict::Epoch);
    }

    void stateChanges()
    {
        {
            World w;
            K::Record r = w.record();
            w.material->attributes[{ kBlend, 0 }] = { Ref<Attribute>{ attribute(0x302) }, 0 }; // blending on
            CHECK(check(r, w) == K::Verdict::Chain);
        }
        {
            World w;
            K::Record r = w.record();
            w.program->content = 8; // the program's shaders swapped in place
            CHECK(check(r, w) == K::Verdict::Chain);
        }
        {
            World w;
            K::Record r = w.record();
            w.root->modes[0x0b44] = 1; // face culling on
            CHECK(check(r, w) == K::Verdict::Chain);
        }
        {
            World w;
            K::Record r = w.record();
            w.material->defines["FORCE_OPAQUE"] = { "1", 0 };
            CHECK(check(r, w) == K::Verdict::Chain);
        }
        {
            World w;
            K::Record r = w.record();
            w.root->uniforms["fogColor"].second = kOverride; // overrides now: another answer for the name
            CHECK(check(r, w) == K::Verdict::Chain);
        }
        {
            // a uniform added to the material: another set of names
            World w;
            K::Record r = w.record();
            addUniform(*w.material, "emissiveMult", 9);
            CHECK(check(r, w) == K::Verdict::Chain);
        }
        {
            // the chain one level deeper (another StateGraph)
            World w;
            K::Record r = w.record();
            Set* extra = set();
            K::Chain c = chainOf({ w.root, w.light, extra, w.material });
            Ops ops;
            std::vector<std::uint32_t> changed;
            std::uint64_t refound = 0;
            CHECK(K::check(r, c, w.geometry, w.epoch, ops, changed, refound) == K::Verdict::Chain);
        }
    }

    void textureSwaps()
    {
        {
            World w;
            K::Record r = w.record();
            setTexture(*w.material, 0, attribute(101)); // another texture on the unit read
            CHECK(check(r, w) == K::Verdict::Texture);
        }
        {
            World w;
            K::Record r = w.record();
            Ops ops;
            ops.textureChanged[w.diffuse] = true; // the same texture, another image
            std::vector<std::uint32_t> changed;
            std::uint64_t refound = 0;
            CHECK(check(r, w, ops, changed, refound) == K::Verdict::Texture);
        }
        {
            // a unit the draw does not read: kept
            World w;
            K::Record r = w.record();
            setTexture(*w.root, 5, attribute(102));
            CHECK(check(r, w) == K::Verdict::Keep);
        }
    }

    void lightChanges()
    {
        {
            // a new light-list StateSet, new uniforms, the same names: kept, both light sources found again
            World w;
            K::Record r = w.record();
            const K::Record before = r;
            w.freshLights();
            Ops ops;
            std::vector<std::uint32_t> changed;
            std::uint64_t refound = 0;
            CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
            CHECK((movedNames(r, changed) == std::vector<std::string>{ "LightBuffer", "PointLightCount" }));
            CHECK(refound == (1ull << 1));
            for (const std::uint32_t i : changed)
                CHECK(r.sources[i].uniform == w.light->uniforms.at(r.sources[i].name).first.get());
            CHECK(r.sets[1] == w.light);
            CHECK(before.sets[1] != w.light);
            // and the next frame like it: nothing moved
            CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
            CHECK(changed.empty() && refound == 0);
        }
        {
            // a light's value set in place: that source alone, no level found again
            World w;
            K::Record r = w.record();
            ++w.light->uniforms["LightBuffer"].first->modified;
            Ops ops;
            std::vector<std::uint32_t> changed;
            std::uint64_t refound = 0;
            CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
            CHECK((movedNames(r, changed) == std::vector<std::string>{ "LightBuffer" }));
            CHECK(refound == 0);
            CHECK(r.sources[changed[0]].version == w.light->uniforms["LightBuffer"].first->modified);
        }
        {
            // the light count
            World w;
            K::Record r = w.record();
            ++w.light->uniforms["PointLightCount"].first->modified;
            Ops ops;
            std::vector<std::uint32_t> changed;
            std::uint64_t refound = 0;
            CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
            CHECK((movedNames(r, changed) == std::vector<std::string>{ "PointLightCount" }));
        }
        {
            // a light list with another name: another structure
            World w;
            K::Record r = w.record();
            addUniform(*w.light, "LightShadow", 11);
            CHECK(check(r, w) == K::Verdict::Chain);
        }
        {
            // found again, but nothing there (the bridge's map lost it): refused, the record as it was
            World w;
            K::Record r = w.record();
            const K::Record before = r;
            w.freshLights();
            Ops ops;
            ops.lose = true;
            std::vector<std::uint32_t> changed;
            std::uint64_t refound = 0;
            CHECK(check(r, w, ops, changed, refound) == K::Verdict::Uniform);
            CHECK(r.sets == before.sets);
            for (std::size_t i = 0; i < r.sources.size(); ++i)
                CHECK(r.sources[i].uniform == before.sources[i].uniform);
        }
        {
            // a remapped projection that changed refuses (after another moved source: nothing changed in r)
            World w;
            K::Record r = w.record();
            const K::Record before = r;
            ++w.material->uniforms["diffuseColor"].first->modified;
            ++w.root->uniforms["projectionMatrix"].first->modified;
            CHECK(check(r, w) == K::Verdict::Uniform);
            for (std::size_t i = 0; i < r.sources.size(); ++i)
                CHECK(r.sources[i].version == before.sources[i].version);
            CHECK(r.versions == before.versions);
        }
    }

    // OT3-1029 (round 12): the frame uniforms move every frame (the sun, the shadow matrices: the root's values
    // set in place). Each frame reports exactly the source that moved, with its new count, and a level found
    // again at the same time (new light lists) reports its sources too; then nothing.
    void frameUniformsEveryFrame()
    {
        World w;
        K::Record r = w.record();
        Ops ops;
        std::vector<std::uint32_t> changed;
        std::uint64_t refound = 0;
        for (int frame = 0; frame < 5; ++frame)
        {
            ++w.root->uniforms["fogColor"].first->modified;
            CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
            CHECK((movedNames(r, changed) == std::vector<std::string>{ "fogColor" }));
            CHECK(refound == 0);
            CHECK(r.sources[changed[0]].version == w.root->uniforms["fogColor"].first->modified);
        }
        w.freshLights();
        ++w.root->uniforms["fogColor"].first->modified;
        CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
        CHECK((movedNames(r, changed) == std::vector<std::string>{ "LightBuffer", "PointLightCount", "fogColor" }));
        CHECK(refound == (1ull << 1));
        ++w.light->uniforms["PointLightCount"].first->modified; // the new light list's, set in place
        CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
        CHECK((movedNames(r, changed) == std::vector<std::string>{ "PointLightCount" }));
        CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
        CHECK(changed.empty());
    }

    void animated()
    {
        World w;
        K::Record r = w.record();
        w.geometry = 0x52; // a skinned or morphed mesh's arrays, dirtied
        CHECK(check(r, w) == K::Verdict::Geometry);
    }

    void culledThenVisible()
    {
        World w;
        K::Record r = w.record();
        // frames without the leaf (culled): nothing checked; a light list per frame meanwhile
        w.freshLights();
        w.freshLights();
        Ops ops;
        std::vector<std::uint32_t> changed;
        std::uint64_t refound = 0;
        CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
        CHECK((movedNames(r, changed) == std::vector<std::string>{ "LightBuffer", "PointLightCount" }));
        // culled again, its material's colour set meanwhile
        ++w.material->uniforms["diffuseColor"].first->modified;
        CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
        CHECK((movedNames(r, changed) == std::vector<std::string>{ "diffuseColor" }));
    }

    void stackRule()
    {
        Set* root = set();
        Set* leaf = set();
        addUniform(*root, "a", 1, kOverride);
        addUniform(*leaf, "a", 2);
        addUniform(*root, "b", 3, kOverride);
        addUniform(*leaf, "b", 4, kProtected);
        addUniform(*root, "c", 5);
        addUniform(*leaf, "c", 6);
        const std::vector<const Set*> s = { root, leaf };
        int level = -1;
        CHECK(K::uniformTop(s.data(), 2, "a", kOverride, kProtected, level) == root->uniforms["a"].first.get());
        CHECK(level == 0);
        CHECK(K::uniformTop(s.data(), 2, "b", kOverride, kProtected, level) == leaf->uniforms["b"].first.get());
        CHECK(level == 1);
        CHECK(K::uniformTop(s.data(), 2, "c", kOverride, kProtected, level) == leaf->uniforms["c"].first.get());
        CHECK(K::uniformTop(s.data(), 2, "d", kOverride, kProtected, level) == nullptr);
        CHECK(level == -1);
        // textures: the same rule per unit
        Attribute* t0 = attribute();
        Attribute* t1 = attribute();
        setTexture(*root, 0, t0, kOverride);
        setTexture(*leaf, 0, t1);
        setTexture(*leaf, 2, t1);
        const K::Chain c = chainOf(s);
        CHECK(c.textures[0] == t0);
        CHECK(c.textures[1] == nullptr);
        CHECK(c.textures[2] == t1);
        // extendChain level by level is buildChain
        K::Chain a, b;
        K::extendChain<Set>(nullptr, root, hashOf(*root), kTexture, kOverride, kProtected, a);
        K::extendChain(&a, leaf, hashOf(*leaf), kTexture, kOverride, kProtected, b);
        CHECK(b.depth == c.depth && b.structure == c.structure && b.textures == c.textures);
        CHECK(b.uniforms[0] == c.uniforms[0] && b.uniforms[1] == c.uniforms[1]);
        // too deep: never kept
        std::vector<const Set*> deep(K::kMaxDepth + 1, root);
        CHECK(chainOf(deep).overflow);
    }

    void memoAndReplay()
    {
        K::SerialMemo<int, 64> memo; // 16 values a serial
        int keys[40];
        bool fresh = false;
        int* first = memo.find(&keys[0], 1, fresh);
        CHECK(first && fresh);
        *first = 5;
        CHECK(memo.find(&keys[0], 1, fresh) == first && !fresh && *first == 5);
        for (int i = 1; i < 16; ++i)
            CHECK(memo.find(&keys[i], 1, fresh) != nullptr && fresh);
        CHECK(memo.find(&keys[16], 1, fresh) == nullptr); // a quarter full: the caller computes
        CHECK(memo.find(&keys[0], 1, fresh) == first && !fresh); // still found
        CHECK(memo.find(&keys[0], 2, fresh) != nullptr && fresh); // another pass: every value stale
        CHECK(memo.find(&keys[17], 2, fresh) != nullptr && fresh);

        // replayApplies: the program's last-applied entries as the full draw leaves them
        // (osg::ref_ptr<const Uniform> assigned from a raw pointer)
        struct Ptr
        {
            const Uniform* p = nullptr;
            const Uniform* get() const { return p; }
            Ptr& operator=(const Uniform* q)
            {
                p = q;
                return *this;
            }
        };
        struct PEntry
        {
            Ptr first;
            unsigned second = 0;
        };
        Uniform* u1 = uniform(1);
        Uniform* u2 = uniform(2);
        PEntry e1, e2;
        e1.first.p = u1;
        e1.second = u1->modified; // already as the draw applies it
        K::Record r;
        K::Source s1, s2, s3;
        s1.uniform = u1;
        s1.version = u1->modified;
        s1.entry = &e1;
        s1.location = 0;
        s2.uniform = u2;
        s2.version = 7;
        s2.entry = &e2;
        s2.location = 1;
        s3.uniform = u2; // no location: never replayed
        r.sources = { s1, s2, s3 };
        std::vector<int> issued;
        const std::size_t n = K::replayApplies<PEntry, const Uniform*>(r, [&](const K::Source& s) {
            issued.push_back(s.location);
        });
        CHECK(n == 1);
        CHECK((issued == std::vector<int>{ 1 }));
        CHECK(e2.first.get() == u2 && e2.second == 7);
        const std::size_t again = K::replayApplies<PEntry, const Uniform*>(r, [&](const K::Source&) {});
        CHECK(again == 0); // nothing left to apply
    }

    void switches()
    {
        K::Backoff b;
        CHECK(b.ready(10));
        b.refused(10);
        CHECK(b.ready(10)); // the first time: recorded again at once
        b.refused(11);
        CHECK(!b.ready(11) && b.ready(12));
        for (int i = 0; i < 10; ++i)
            b.refused(100);
        CHECK(b.wait == 64 && !b.ready(162) && b.ready(163));
        b.kept();
        b.refused(200);
        CHECK(b.ready(200));
        CHECK(K::keepWanted(-1, -1));
        CHECK(!K::keepWanted(0, 1));
        CHECK(K::keepWanted(1, 0));
        CHECK(!K::keepWanted(-1, 0));
        CHECK(std::string(K::verdictName(K::Verdict::Texture)) == "texture");
    }
}

int main()
{
    unchangedAndMoving();
    stateChanges();
    textureSwaps();
    lightChanges();
    frameUniformsEveryFrame();
    animated();
    culledThenVisible();
    stackRule();
    memoAndReplay();
    switches();
    std::printf("wg_keep_test: %d checks, %d failed\n", omwcheck::passes() + omwcheck::failures(), omwcheck::failures());
    return omwcheck::failures() ? 1 : 0;
}
