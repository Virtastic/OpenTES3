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
        std::uint64_t pass() const { return 1; }
        // (round 13) the bridge's: sync() and the moved values handed on; here counted.
        mutable int syncs = 0;
        mutable std::vector<std::string> synced; // the names each sync found moved
        bool syncShared(K::Shared& s, const K::Chain& c) const
        {
            ++syncs;
            std::uint64_t refound = 0;
            const bool ok = K::sync(s, c, *this, refound);
            synced.clear();
            for (const std::uint32_t i : s.changed)
                synced.push_back(s.sources[i].name);
            std::sort(synced.begin(), synced.end());
            return ok;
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
        const K::Chain c = w.chain();
        const auto sets = r.sets;
        const auto versions = r.versions;
        const K::Verdict v = K::check(r, c, w.geometry, w.epoch, ops, changed, refound);
        // Finding 1322: kept, the record is at the chain's levels, each of them; refused, it is as it was.
        for (std::uint32_t l = 0; l < std::min(c.depth, r.depth); ++l)
            if (v == K::Verdict::Keep ? r.sets[l] != c.sets[l] || r.uniforms[l] != c.uniforms[l] || r.versions[l] != c.versions[l]
                                      : r.sets[l] != sets[l] || r.versions[l] != versions[l])
                CHECK(!"the record's levels");
        return v;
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

    // Finding 1322: a level that did not change is not written into the record (each kept draw of a frame has one).
    void onlyMovedLevelsWritten()
    {
        World w;
        K::Record r = w.record();
        static const int mark = 0;
        for (std::uint32_t l = r.depth; l < K::kMaxDepth; ++l)
            r.sets[l] = &mark; // no level of the chain's: whoever writes all of them loses these
        Ops ops;
        std::vector<std::uint32_t> changed;
        std::uint64_t refound = 0;
        CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
        ++w.root->uniforms["fogColor"].first->modified;
        CHECK(check(r, w, ops, changed, refound) == K::Verdict::Keep);
        CHECK(r.depth < K::kMaxDepth && r.sets[r.depth] == &mark && r.sets[K::kMaxDepth - 1] == &mark);
    }

    // OT3-1029 (round 13): two leaves under the same root share its frame sources (wg_keep.hpp Shared, made
    // from the first record as the bridge's shareKeptBlocks does): their own level loops no longer carry them,
    // the first check of a frame that moved them syncs the shared block once, the second finds it in sync. A
    // root found again (new uniform objects) is followed, and so is a remapped source that moves (OT3-3491: the
    // caller remaps it once); a name gone refuses every record sharing it.
    void sharedFrameBlock()
    {
        World a;
        World b;
        b.root = a.root; // the same scene root
        K::Record ra = a.record(), rb = b.record();
        K::Shared sh;
        // the root level's sources (projectionMatrix, fogColor), as the bridge copies them
        for (const K::Source& src : ra.sources)
            if (src.level == 0)
            {
                K::Source c = src;
                c.scene = static_cast<std::uint32_t>(sh.sources.size());
                sh.sources.push_back(c);
            }
        CHECK(sh.sources.size() == 2);
        CHECK(sh.sortSources());
        CHECK(sh.levels == 1);
        sh.setLevels(a.chain());
        sh.valid = true;
        auto join = [&](K::Record& r) {
            for (K::Source& src : r.sources)
                for (std::uint32_t p = 0; p < sh.sources.size(); ++p)
                    if (sh.sources[p].name == src.name)
                    {
                        src.sharedAt = static_cast<std::int32_t>(p);
                        src.sharedRef = 0;
                    }
            r.shared = { &sh };
            CHECK(r.sortSources());
            // the own sources first, the shared ones out of every level's range
            CHECK(r.levelStart[0] == 0 && r.levelStart[1] == 0);
            CHECK(r.levelStart[K::kMaxDepth] == r.sources.size() - 2);
            CHECK(r.sources[r.sources.size() - 1].sharedAt >= 0 && r.sources[r.sources.size() - 2].sharedAt >= 0);
        };
        join(ra);
        join(rb);
        Ops ops;
        std::vector<std::uint32_t> changed;
        std::uint64_t refound = 0;
        auto keep = [&](K::Record& r, const World& w) { return check(r, w, ops, changed, refound) == K::Verdict::Keep; };
        CHECK(keep(ra, a) && keep(rb, b));
        CHECK(ops.syncs == 0);
        const std::uint64_t gen = sh.gen;
        for (int frame = 0; frame < 3; ++frame)
        {
            ++a.root->uniforms["fogColor"].first->modified;
            CHECK(keep(ra, a));
            CHECK(changed.empty()); // (the record's own: none moved)
            CHECK(ops.syncs == frame + 1);
            CHECK((ops.synced == std::vector<std::string>{ "fogColor" }));
            CHECK(keep(rb, b));
            CHECK(changed.empty());
            CHECK(ops.syncs == frame + 1); // already in sync: not read again
        }
        CHECK(sh.gen == gen + 3);
        const K::Source& fog = *std::find_if(sh.sources.begin(), sh.sources.end(), [](const K::Source& x) { return x.name == "fogColor"; });
        CHECK(fog.version == a.root->uniforms["fogColor"].first->modified);
        // the replay reads the shared block's uniform and count
        for (const K::Source& src : ra.sources)
            if (src.name == "fogColor")
                CHECK(ra.current(src).version == fog.version && ra.current(src).uniform == fog.uniform);
        // A record's own level still moves on its own (new light lists).
        a.freshLights();
        CHECK(keep(ra, a));
        CHECK((movedNames(ra, changed) == std::vector<std::string>{ "LightBuffer", "PointLightCount" }));
        CHECK(refound == (1ull << 1));
        // The root found again: another StateSet, a new fogColor object (projectionMatrix the same one), the same names.
        {
            Set* root = set();
            *root = *a.root;
            addUniform(*root, "fogColor", 2);
            a.root = b.root = root;
        }
        const int before = ops.syncs;
        CHECK(keep(ra, a));
        CHECK(ops.syncs == before + 1);
        CHECK(refound == 1); // (the record holds the new root too)
        CHECK(fog.uniform == a.root->uniforms["fogColor"].first.get());
        // OT3-3491: projectionMatrix moved (a new far plane, a zoom), set in place or as another object: listed as
        // moved once, for the caller to remap, and every sharer keeps its record.
        CHECK(keep(rb, b));
        for (int step = 0; step < 2; ++step)
        {
            const int syncs = ops.syncs;
            const std::uint64_t was = sh.gen;
            if (step == 0)
                ++a.root->uniforms["projectionMatrix"].first->modified;
            else
            {
                Set* root = set();
                *root = *a.root;
                addUniform(*root, "projectionMatrix", 1);
                a.root = b.root = root;
            }
            CHECK(keep(ra, a));
            CHECK(changed.empty());
            CHECK((ops.synced == std::vector<std::string>{ "projectionMatrix" }));
            CHECK(keep(rb, b));
            CHECK(ops.syncs == syncs + 1);
            CHECK(sh.valid && sh.gen == was + 1);
        }
        // A name gone from the root refuses too.
        {
            World c;
            K::Record rc = c.record();
            K::Shared s2;
            for (const K::Source& src : rc.sources)
                if (src.level == 0)
                {
                    K::Source x = src;
                    x.scene = static_cast<std::uint32_t>(s2.sources.size());
                    s2.sources.push_back(x);
                }
            CHECK(s2.sortSources());
            s2.setLevels(c.chain());
            s2.valid = true;
            Ops lose;
            lose.lose = true;
            std::uint64_t rf = 0;
            ++c.root->uniforms["fogColor"].first->modified;
            CHECK(!s2.inSync(c.chain()));
            Set* root = set(); // another StateSet: found again by name, which the ops lose
            *root = *c.root;
            c.root = root;
            CHECK(!K::sync(s2, c.chain(), lose, rf));
            CHECK(!s2.valid);
        }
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

    // OT3-2250: a render bin's own StateSet is under every leaf of it and not in the leaf's chain, so one that
    // holds anything rules them out; OSG gives its back-to-front bin one that is empty on the web.
    void binStates()
    {
        CHECK(K::holdsNothing(*set()));
        const auto with = [](auto&& put) {
            Set* s = set();
            put(*s);
            return !K::holdsNothing(*s);
        };
        CHECK(with([](Set& s) { s.modes[1] = 1; }));
        CHECK(with([](Set& s) { s.attributes[{ kBlend, 0 }] = { Ref<Attribute>{ attribute() }, 0 }; }));
        CHECK(with([](Set& s) { addUniform(s, "opaqueDepthTex", 1); }));
        CHECK(with([](Set& s) { s.defines["DISTORTION"] = { "1", 1 }; }));
        CHECK(with([](Set& s) { setTexture(s, 2, attribute()); }));
        CHECK(with([](Set& s) { s.textureModes = { {}, { { 1, 1 } } }; }));
        // units with nothing on them hold nothing
        Set* units = set();
        units->textureModes.resize(3);
        units->textureAttributes.resize(3);
        CHECK(K::holdsNothing(*units));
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

    // OT3-1875: the records of one drawable, as the live scenes ask for them: it is drawn `leaves` times a
    // frame (its instances, in the shadow, water and main cameras), and OpenMW's root state alternates
    // between two StateSets, so every key does too. Once every leaf was drawn under both, no frame
    // may need a new record, and every leaf must have one.
    struct SlotRun
    {
        std::size_t fresh = 0, without = 0, slots = 0;
    };
    SlotRun runSlots(unsigned leaves, unsigned cameras, unsigned frames = 40)
    {
        struct Slot
        {
            bool record = false;
        };
        K::SlotTable<Slot> table;
        static const int cam[4] = {};
        SlotRun r;
        for (std::uint64_t frame = 1; frame <= frames; ++frame)
            for (unsigned c = 0; c < cameras; ++c)
                for (unsigned i = 0; i < leaves; ++i)
                {
                    Slot* s = table.take(100 + frame % 2, &cam[c], frame, [](Slot& x) { x.record = false; });
                    if (frame + 4 > frames)
                    {
                        r.without += !s;
                        r.fresh += s && !s->record;
                    }
                    if (s)
                        s->record = true;
                }
        r.slots = table.size();
        return r;
    }
    void slots()
    {
        for (const unsigned leaves : { 1u, 2u, 3u, 5u, 8u, 20u, 40u })
            for (const unsigned cameras : { 1u, 3u })
            {
                const SlotRun r = runSlots(leaves, cameras);
                if (r.fresh || r.without)
                    std::printf("  %u leaves in %u cameras: %zu recorded again, %zu without a record in 4 frames\n", leaves,
                        cameras, r.fresh, r.without);
                CHECK(r.fresh == 0);
                CHECK(r.without == 0);
                CHECK(r.slots == 2 * leaves * cameras); // one for each leaf and parity, no more
            }
        // The leaf that comes n-th takes the n-th slot, also when fewer came the frame before.
        struct Slot
        {
            unsigned leaf = ~0u;
        };
        K::SlotTable<Slot> t;
        const auto empty = [](Slot& x) { x.leaf = ~0u; };
        for (unsigned i = 0; i < 5; ++i)
            t.take(7, nullptr, 1, empty)->leaf = i;
        for (unsigned i = 0; i < 3; ++i)
            CHECK(t.take(7, nullptr, 2, empty)->leaf == i);
        for (unsigned i = 0; i < 5; ++i)
            CHECK(t.take(7, nullptr, 3, empty)->leaf == i);
        // Another structure: the five are live still, so it grows; long after, the oldest is emptied and reused.
        CHECK(t.take(8, nullptr, 4, empty)->leaf == ~0u && t.size() == 6);
        CHECK(t.take(9, nullptr, 100, empty)->leaf == ~0u && t.size() == 6);
        // The sweep takes out what is out of use, and leaves the rest where a leaf finds it.
        std::vector<std::unique_ptr<Slot>> gone;
        t.take(7, nullptr, 101, empty)->leaf = 70;
        t.sweep(101, 50, gone);
        CHECK(t.size() == 2);
        CHECK(gone.size() == 4 && std::all_of(gone.begin(), gone.end(), [](const auto& x) { return x != nullptr; }));
        CHECK(t.take(7, nullptr, 102, empty)->leaf == 70);
        CHECK(t.take(9, nullptr, 102, empty) != nullptr && t.size() == 2);
        // No more than kMost, and none of the live ones is taken for the leaf past them.
        K::SlotTable<Slot> full;
        for (std::size_t i = 0; i < K::SlotTable<Slot>::kMost; ++i)
            full.take(1, nullptr, 1, empty)->leaf = 1;
        CHECK(full.take(1, nullptr, 1, empty) == nullptr);
        CHECK(full.take(2, nullptr, 2, empty) == nullptr);
        CHECK(full.take(1, nullptr, 2, empty)->leaf == 1);
    }

    // Finding 1321: a record holds through what happens to others, and through nothing that happens to its own.
    void movedRecords()
    {
        static int objects[4000];
        auto moved = std::make_unique<K::Moved>();
        std::vector<K::Names> records(400);
        const auto own = [](std::size_t r, std::size_t i) { return &objects[r * 5 + i]; };
        for (std::size_t r = 0; r < records.size(); ++r)
        {
            for (std::size_t i = 0; i < 5; ++i)
                K::Moved::name(records[r], own(r, i));
            K::Moved::name(records[r], nullptr); // nothing named
            moved->seal(records[r]);
        }
        const auto holding = [&] {
            std::size_t n = 0;
            for (const K::Names& r : records)
                n += moved->holds(r) ? 1 : 0;
            return n;
        };
        CHECK(holding() == records.size());
        moved->one(&objects[3999]); // an object of no record: few or none share its bucket
        CHECK(holding() >= records.size() - 4);
        for (std::size_t i = 0; i < 5; ++i) // each of its own, whichever it is
        {
            moved->seal(records[7]);
            CHECK(moved->holds(records[7]));
            moved->one(own(7, i));
            CHECK(!moved->holds(records[7]));
            moved->one(own(7, i)); // gone, and another one at its address gone: still not the record's
            CHECK(!moved->holds(records[7]));
        }
        for (K::Names& r : records)
            moved->seal(r);
        for (std::size_t i = 0; i < 30; ++i) // a frame of streaming: most of the picture stays
            moved->one(&objects[3000 + i]);
        CHECK(holding() >= records.size() * 9 / 10 && holding() <= records.size());
        moved->all();
        CHECK(holding() == 0);
        K::Names many;
        for (std::size_t i = 0; i <= K::Names::kMost; ++i)
            K::Moved::name(many, &objects[i]);
        moved->seal(many);
        CHECK(many.over && !moved->holds(many));
        many.clear();
        moved->seal(many);
        CHECK(!many.over && moved->holds(many));
    }

    // OT3-2413 (finding 1320): the graph's nodes made anew, by whether the state above the scene stays one object.
    void graphChurn()
    {
        const auto run = [](bool turns, bool moves) {
            K::GraphChurn c;
            static int root[2], light[3], mesh[40];
            std::size_t looked = 0;
            for (std::uint64_t f = 0; f < 70; ++f)
            {
                c.start(f);
                if (!c.collecting())
                    continue;
                ++looked;
                for (int i = 0; i < 40; ++i)
                {
                    const int l = moves && i == 0 ? static_cast<int>(f % 2) + 1 : 0;
                    const void* path[3] = { &root[turns ? f % 2 : 0], &light[l], &mesh[i] };
                    c.add(path, 3);
                    c.add(path, 3); // a second leaf or pass under it: the same node
                }
            }
            CHECK(looked == 4); // frames 0, 1, 64 and 65 of 70
            return std::pair<std::size_t, std::size_t>{ c.made(), c.nodes() };
        };
        CHECK((run(true, false) == std::pair<std::size_t, std::size_t>{ 40, 40 }));
        CHECK((run(false, false) == std::pair<std::size_t, std::size_t>{ 0, 40 }));
        CHECK((run(false, true) == std::pair<std::size_t, std::size_t>{ 1, 40 }));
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
    sharedFrameBlock();
    animated();
    culledThenVisible();
    stackRule();
    binStates();
    memoAndReplay();
    slots();
    movedRecords();
    onlyMovedLevelsWritten();
    graphChurn();
    switches();
    std::printf("wg_keep_test: %d checks, %d failed\n", omwcheck::passes() + omwcheck::failures(), omwcheck::failures());
    return omwcheck::failures() ? 1 : 0;
}
