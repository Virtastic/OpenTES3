// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-983: the per-draw cost of the WebGPU scene path (wgpu_scene.cpp, osg/osg_wgpu_bridge.cpp),
// its counters and the small caches that keep it down. Pure C++17 (no webgpu.h, no OSG), so it
// compiles on the host: test/wg_perf_test.cpp (run by server/test/webgpu-logic.test.ts).
//
// Why. On the Arc A750 the WebGPU exterior frame cost 3-7x WebGL2 (s992 on 833e1eaf, balmora-port
// p50 194 ms vs 26 ms at 2785 draws: ~60 us of CPU per draw) and the engine's own frame time
// tracked it, so the cost was CPU-side in the recording. What a draw did there:
//   - every reflected uniform (an objects draw: 23 in the vertex block, 30 in the fragment block)
//     and every sampler unit (5 textures + 5 samplers) was looked up BY NAME through the bridge:
//     a std::string built from the name, osg::Uniform::getNameID (a global mutex and a
//     std::map<std::string> of every uniform name the engine ever made), the program's location
//     map, its last-applied map, and on a miss two more string-keyed maps: ~66 of those per draw;
//   - each uniform the program never received (17720 a frame at balmora-port) and each declared
//     but unbound texture (9451 a frame) built its log key and log line (four std::strings) and
//     probed a std::set<std::string> before logOnce said "already logged";
//   - the vertex layout of a static geometry was rebuilt (a dozen vectors) on every draw, the
//     pipeline key was encoded three times per primitive (hash + equality), and setPipeline,
//     setVertexBuffer (the constant attribute every draw), setIndexBuffer and setBindGroup were
//     issued per draw even when the pass already had exactly that bound.
// The pieces below are what replaces them: NameTable (dense ids for reflected names, so the
// bridge resolves a name once), EncoderStateCache (skips a set* the pass already has), SeenKeys
// (log-once without building the line), and FramePerf/PerfWindow, the "[gpu] perf" line that
// shows the per-frame breakdown in every capture.

#pragma once

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <string_view>
#include <typeinfo>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace omw::wg::perf
{
    // ---- dense ids for reflected names ----------------------------------------------------------
    // The scene interns every uniform and sampler name of a module when it loads the module; a
    // DrawInputs implementation (the bridge) resolves the name behind an id once (osg nameID, a
    // builtin matrix) and then indexes by id. Ids are stable for the run and never reused.
    class NameTable
    {
    public:
        static constexpr std::uint32_t kNone = 0xFFFFFFFFu;

        std::uint32_t intern(std::string_view name)
        {
            const std::string key(name);
            const auto it = mIds.find(key);
            if (it != mIds.end())
                return it->second;
            const std::uint32_t id = static_cast<std::uint32_t>(mNames.size());
            mNames.push_back(key);
            mIds.emplace(key, id);
            return id;
        }
        std::uint32_t find(std::string_view name) const
        {
            const auto it = mIds.find(std::string(name));
            return it == mIds.end() ? kNone : it->second;
        }
        const std::string& name(std::uint32_t id) const
        {
            static const std::string empty;
            return id < mNames.size() ? mNames[id] : empty;
        }
        std::size_t size() const { return mNames.size(); }

    private:
        std::unordered_map<std::string, std::uint32_t> mIds;
        std::vector<std::string> mNames;
    };

    // Per-id slots filled on first use: get(id, resolve) calls resolve() only the first time an id
    // is asked for (the bridge's osg nameID and builtin kind per reflected name).
    template <class V>
    class IdSlots
    {
    public:
        template <class F>
        const V& get(std::uint32_t id, F&& resolve)
        {
            if (id >= mFilled.size())
            {
                mFilled.resize(static_cast<std::size_t>(id) + 1, 0);
                mValues.resize(static_cast<std::size_t>(id) + 1);
            }
            if (!mFilled[id])
            {
                mValues[id] = resolve();
                mFilled[id] = 1;
                ++mResolved;
            }
            return mValues[id];
        }
        std::size_t resolved() const { return mResolved; }

    private:
        std::vector<std::uint8_t> mFilled;
        std::vector<V> mValues;
        std::size_t mResolved = 0;
    };

    // ---- log once, without building the line -------------------------------------------------------
    // A key made of a few integers (a name id, a unit, an object address); first() is true once per
    // key, so the caller builds its strings only then.
    inline std::uint64_t mixKey(std::uint64_t a, std::uint64_t b, std::uint64_t c = 0)
    {
        std::uint64_t h = 0x9e3779b97f4a7c15ull;
        for (const std::uint64_t v : { a, b, c })
        {
            h ^= v + 0x9e3779b97f4a7c15ull + (h << 6) + (h >> 2);
            h *= 0xff51afd7ed558ccdull;
            h ^= h >> 33;
        }
        return h;
    }
    class SeenKeys
    {
    public:
        bool first(std::uint64_t key) { return mSeen.insert(key).second; }
        std::size_t size() const { return mSeen.size(); }

    private:
        std::unordered_set<std::uint64_t> mSeen;
    };

    // ---- redundant render pass state ---------------------------------------------------------------
    // What the open render pass encoder has bound. WebGPU keeps the pipeline, bind groups, vertex and
    // index buffers bound across draws (and bind groups across pipeline changes; a draw validates
    // compatibility), so a set* with exactly what is bound is redundant: each call answers whether
    // it must be issued and records it. reset() for every new pass encoder (nothing is bound).
    // Handles are opaque (WGPU objects); a released object whose address is reused cannot be bound
    // here, because the scene drops nothing while a pass is open.
    class EncoderStateCache
    {
    public:
        static constexpr std::size_t kGroups = 4, kSlots = 8, kOffsets = 8;

        void reset()
        {
            mPipeline = nullptr;
            for (Group& g : mGroups)
                g = Group();
            for (Slot& s : mSlots)
                s = Slot();
            mIndex = Index();
        }

        bool pipeline(const void* p)
        {
            if (p && p == mPipeline)
                return skip();
            mPipeline = p;
            return issue();
        }

        bool bindGroup(std::uint32_t index, const void* group, const std::uint32_t* offsets, std::size_t count)
        {
            if (index >= kGroups || count > kOffsets || !group)
                return issue(); // not tracked: always issued (and forgets the slot)
            Group& g = mGroups[index];
            bool same = g.group == group && g.count == count;
            for (std::size_t i = 0; same && i < count; ++i)
                same = g.offsets[i] == offsets[i];
            if (same)
                return skip();
            g.group = group;
            g.count = count;
            for (std::size_t i = 0; i < count; ++i)
                g.offsets[i] = offsets[i];
            return issue();
        }

        bool vertexBuffer(std::uint32_t slot, const void* buffer, std::uint64_t offset, std::uint64_t size)
        {
            if (slot >= kSlots || !buffer)
                return issue();
            Slot& s = mSlots[slot];
            if (s.buffer == buffer && s.offset == offset && s.size == size)
                return skip();
            s.buffer = buffer;
            s.offset = offset;
            s.size = size;
            return issue();
        }

        bool indexBuffer(const void* buffer, std::uint32_t format, std::uint64_t offset, std::uint64_t size)
        {
            if (!buffer)
                return issue();
            if (mIndex.buffer == buffer && mIndex.format == format && mIndex.offset == offset && mIndex.size == size)
                return skip();
            mIndex.buffer = buffer;
            mIndex.format = format;
            mIndex.offset = offset;
            mIndex.size = size;
            return issue();
        }

        std::uint64_t issued() const { return mIssued; }
        std::uint64_t skipped() const { return mSkipped; }
        void clearCounts() { mIssued = mSkipped = 0; }

    private:
        bool issue()
        {
            ++mIssued;
            return true;
        }
        bool skip()
        {
            ++mSkipped;
            return false;
        }
        struct Group
        {
            const void* group = nullptr;
            std::size_t count = 0;
            std::array<std::uint32_t, kOffsets> offsets{};
        };
        struct Slot
        {
            const void* buffer = nullptr;
            std::uint64_t offset = 0, size = 0;
        };
        struct Index
        {
            const void* buffer = nullptr;
            std::uint32_t format = 0;
            std::uint64_t offset = 0, size = 0;
        };
        const void* mPipeline = nullptr;
        std::array<Group, kGroups> mGroups{};
        std::array<Slot, kSlots> mSlots{};
        Index mIndex;
        std::uint64_t mIssued = 0, mSkipped = 0;
    };

    // ---- OT3-1017: the scene pass's encoder calls, replayed by one JS call -------------------------------
    // After EncoderStateCache a draw still issued ~4.9 render pass calls (1d7e11cf balmora: encoder=
    // 5682 issued for 1466 draws, plus the draw), and each was its own wasm -> JS crossing through
    // emdawnwebgpu's wrapper: under MEMORY64 every pointer and uint64 argument arrives as a BigInt and
    // is converted (bigintToI53Checked), then WebGPU.getJsObject looks up the pass and the object, then
    // the GPURenderPassEncoder method runs. PassCommands records the same calls, with the same
    // arguments in the same order, as 32-bit words in wasm memory; the scene replays them into the
    // pass with one JS call (wgpu_scene.cpp omw_wg_pass_replay_js) before anything could invalidate a
    // handle (a release), before the pass ends, and when the list passes kFlushWords. The calls that
    // reach the GPURenderPassEncoder are identical, so the picture is.
    //
    // Word format (what the JS replay reads; decodePassCommands is its host twin). A handle or a
    // uint64 is two words, low then high; a size of WGPU_WHOLE_SIZE (all ones) replays as undefined.
    //   1 SetPipeline          pipeline(2)                                              3 words
    //   2 SetBindGroup         index, group(2), count, offsets[count]                   5 + count
    //   3 SetVertexBuffer      slot, buffer(2), offset(2), size(2)                      8
    //   4 SetIndexBuffer       buffer(2), format (WGPUIndexFormat), offset(2), size(2)  8
    //   5 Draw                 vertexCount, instanceCount, firstVertex, firstInstance   5
    //   6 DrawIndexed          indexCount, instanceCount, firstIndex, baseVertex (int32 bits), firstInstance  6
    //   7 SetViewport          x, y, w, h, minDepth, maxDepth (float bits)              7
    //   8 BeginOcclusionQuery  queryIndex                                               2
    //   9 EndOcclusionQuery                                                             1
    enum class PassOp : std::uint32_t
    {
        SetPipeline = 1,
        SetBindGroup = 2,
        SetVertexBuffer = 3,
        SetIndexBuffer = 4,
        Draw = 5,
        DrawIndexed = 6,
        SetViewport = 7,
        BeginOcclusionQuery = 8,
        EndOcclusionQuery = 9,
    };

    class PassCommands
    {
    public:
        // ~10 draws' worth short of 256 KiB: a balmora frame (~1500 draws, ~25 words each) is one
        // replay per pass; the list never grows past this between two replays.
        static constexpr std::size_t kFlushWords = std::size_t(1) << 16;
        static constexpr std::uint64_t kWholeSize = ~std::uint64_t(0);

        void setPipeline(const void* pipeline)
        {
            op(PassOp::SetPipeline);
            handle(pipeline);
        }
        void setBindGroup(std::uint32_t index, const void* group, const std::uint32_t* offsets, std::size_t count)
        {
            op(PassOp::SetBindGroup);
            mWords.push_back(index);
            handle(group);
            mWords.push_back(static_cast<std::uint32_t>(count));
            mWords.insert(mWords.end(), offsets, offsets + count);
        }
        void setVertexBuffer(std::uint32_t slot, const void* buffer, std::uint64_t offset, std::uint64_t size)
        {
            op(PassOp::SetVertexBuffer);
            mWords.push_back(slot);
            handle(buffer);
            u64(offset);
            u64(size);
        }
        void setIndexBuffer(const void* buffer, std::uint32_t format, std::uint64_t offset, std::uint64_t size)
        {
            op(PassOp::SetIndexBuffer);
            handle(buffer);
            mWords.push_back(format);
            u64(offset);
            u64(size);
        }
        void draw(std::uint32_t vertexCount, std::uint32_t instanceCount, std::uint32_t firstVertex,
            std::uint32_t firstInstance)
        {
            op(PassOp::Draw);
            mWords.insert(mWords.end(), { vertexCount, instanceCount, firstVertex, firstInstance });
        }
        void drawIndexed(std::uint32_t indexCount, std::uint32_t instanceCount, std::uint32_t firstIndex,
            std::int32_t baseVertex, std::uint32_t firstInstance)
        {
            op(PassOp::DrawIndexed);
            mWords.insert(mWords.end(),
                { indexCount, instanceCount, firstIndex, static_cast<std::uint32_t>(baseVertex), firstInstance });
        }
        void setViewport(float x, float y, float w, float h, float minDepth, float maxDepth)
        {
            op(PassOp::SetViewport);
            for (float v : { x, y, w, h, minDepth, maxDepth })
            {
                std::uint32_t bits;
                std::memcpy(&bits, &v, 4);
                mWords.push_back(bits);
            }
        }
        void beginOcclusionQuery(std::uint32_t index)
        {
            op(PassOp::BeginOcclusionQuery);
            mWords.push_back(index);
        }
        void endOcclusionQuery() { op(PassOp::EndOcclusionQuery); }

        const std::uint32_t* data() const { return mWords.data(); }
        std::size_t words() const { return mWords.size(); }
        std::size_t commands() const { return mCommands; }
        bool empty() const { return mCommands == 0; }
        bool full() const { return mWords.size() >= kFlushWords; }
        // After a replay (or to drop a list whose pass is gone): the capacity is kept.
        void clear()
        {
            mWords.clear();
            mCommands = 0;
        }

    private:
        void op(PassOp o)
        {
            mWords.push_back(static_cast<std::uint32_t>(o));
            ++mCommands;
        }
        void handle(const void* p) { u64(static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(p))); }
        void u64(std::uint64_t v)
        {
            mWords.push_back(static_cast<std::uint32_t>(v));
            mWords.push_back(static_cast<std::uint32_t>(v >> 32));
        }
        std::vector<std::uint32_t> mWords;
        std::size_t mCommands = 0;
    };

    // The host twin of the JS replay: calls `v` once per recorded command, in order, with the decoded
    // arguments (handles as uint64, sizes as recorded). False on a malformed list (an unknown op or a
    // command running past `count`), which the JS replay also refuses.
    struct PassCommandVisitor
    {
        virtual ~PassCommandVisitor() = default;
        virtual void setPipeline(std::uint64_t) {}
        virtual void setBindGroup(std::uint32_t, std::uint64_t, const std::uint32_t*, std::uint32_t) {}
        virtual void setVertexBuffer(std::uint32_t, std::uint64_t, std::uint64_t, std::uint64_t) {}
        virtual void setIndexBuffer(std::uint64_t, std::uint32_t, std::uint64_t, std::uint64_t) {}
        virtual void draw(std::uint32_t, std::uint32_t, std::uint32_t, std::uint32_t) {}
        virtual void drawIndexed(std::uint32_t, std::uint32_t, std::uint32_t, std::int32_t, std::uint32_t) {}
        virtual void setViewport(const float*) {}
        virtual void beginOcclusionQuery(std::uint32_t) {}
        virtual void endOcclusionQuery() {}
    };

    inline bool decodePassCommands(const std::uint32_t* w, std::size_t count, PassCommandVisitor& v)
    {
        auto u64 = [&](std::size_t k) { return std::uint64_t(w[k]) | (std::uint64_t(w[k + 1]) << 32); };
        std::size_t i = 0;
        while (i < count)
        {
            std::size_t need = 0;
            switch (static_cast<PassOp>(w[i]))
            {
                case PassOp::SetPipeline: need = 3; break;
                case PassOp::SetBindGroup: need = i + 4 < count ? 5 + std::size_t(w[i + 4]) : 5; break;
                case PassOp::SetVertexBuffer:
                case PassOp::SetIndexBuffer: need = 8; break;
                case PassOp::Draw: need = 5; break;
                case PassOp::DrawIndexed: need = 6; break;
                case PassOp::SetViewport: need = 7; break;
                case PassOp::BeginOcclusionQuery: need = 2; break;
                case PassOp::EndOcclusionQuery: need = 1; break;
                default: return false;
            }
            if (i + need > count)
                return false;
            switch (static_cast<PassOp>(w[i]))
            {
                case PassOp::SetPipeline: v.setPipeline(u64(i + 1)); break;
                case PassOp::SetBindGroup: v.setBindGroup(w[i + 1], u64(i + 2), w + i + 5, w[i + 4]); break;
                case PassOp::SetVertexBuffer: v.setVertexBuffer(w[i + 1], u64(i + 2), u64(i + 4), u64(i + 6)); break;
                case PassOp::SetIndexBuffer: v.setIndexBuffer(u64(i + 1), w[i + 3], u64(i + 4), u64(i + 6)); break;
                case PassOp::Draw: v.draw(w[i + 1], w[i + 2], w[i + 3], w[i + 4]); break;
                case PassOp::DrawIndexed:
                    v.drawIndexed(w[i + 1], w[i + 2], w[i + 3], static_cast<std::int32_t>(w[i + 4]), w[i + 5]);
                    break;
                case PassOp::SetViewport:
                {
                    float f[6];
                    std::memcpy(f, w + i + 1, sizeof f);
                    v.setViewport(f);
                    break;
                }
                case PassOp::BeginOcclusionQuery: v.beginOcclusionQuery(w[i + 1]); break;
                case PassOp::EndOcclusionQuery: v.endOcclusionQuery(); break;
            }
            i += need;
        }
        return true;
    }

    // The setting: on unless the page says otherwise. `url` is the value of a `wgbatch=0|1` query
    // parameter (-1 absent), `flag` globalThis.__omwWgpuBatch (1 true, 0 false, -1 unset); the URL
    // wins. Off, every call goes straight to emdawnwebgpu as before (the fallback).
    inline bool passBatchingWanted(int url, int flag)
    {
        if (url == 0 || url == 1)
            return url == 1;
        if (flag == 0 || flag == 1)
            return flag == 1;
        return true;
    }

    // OT3-1503 (WT1): whether Scene::draw times its calls (drawMs, gatherMs, bindMs: about 1,500
    // performance.now() reads a frame, 0.6-0.8 ms in Chrome). `url` is ?wgperf=0|1 (-1 absent), `flag`
    // globalThis.__omwWgpuPerfTimers (1 true, 0 false, -1 unset), `testBuild` 1 in an OMW_TEST_HOOKS
    // bake. The URL wins, then the flag; with neither, a test bake times and a release bake does not.
    inline bool drawTimersWanted(int url, int flag, int testBuild)
    {
        if (url == 0 || url == 1)
            return url == 1;
        if (flag == 0 || flag == 1)
            return flag == 1;
        return testBuild == 1;
    }

    // ---- OT3-1514 (BR1): bindResources' same-state fast path -----------------------------------------
    // The setting, as passBatchingWanted: `url` the `wgfastbind=0|1` query parameter (-1 absent), `flag`
    // globalThis.__omwWgpuFastBind (1 true, 0 false, -1 unset); the URL wins; on by default. Off, every
    // draw asks every uniform and texture unit again (the path before BR1).
    inline bool fastBindWanted(int url, int flag)
    {
        return passBatchingWanted(url, flag);
    }

    // The bridge's side: whether the draw in progress is under the state the previous draw left. The leaf
    // arms it when it is under the previous leaf's StateGraph with nothing applied (OSG's leaf applies
    // nothing either), the previous leaf drew in full (not kept: a kept draw bound its record's groups),
    // and the projection is the same; then it holds at the scene's ask only while no non-builtin uniform
    // was applied (wg_glquiet.hpp gUniformApplies: a drawImplementation that sets uniforms itself moves it)
    // and no texture was bound (gTextureBinds: a drawable that binds or uploads a texture itself) since.
    struct SameStateGate
    {
        bool armed = false;
        std::uint64_t uniforms = 0;
        std::uint64_t textures = 0;
        void arm(bool sameState, std::uint64_t uniformApplies, std::uint64_t textureBinds)
        {
            armed = sameState;
            uniforms = uniformApplies;
            textures = textureBinds;
        }
        void disarm() { armed = false; }
        bool holds(std::uint64_t uniformApplies, std::uint64_t textureBinds) const
        {
            return armed && uniformApplies == uniforms && textureBinds == textures;
        }
    };

    // The scene's side: what the last full bindResources of a render pass bound, so the next draw of the
    // same program under the same state (SameStateGate) binds it again without asking anything but the
    // per-draw matrices: per group, a texture group's kept bind group with its miss notes (as a
    // TextureBindMemo hit replays them), and per uniform block whether its slice may be bound again (no
    // answer without a token: those are asked every draw, the builtin matrices) and which slice. Valid only
    // for the program, pass, frame, bind group epoch and texture generation it was committed with.
    class LastBind
    {
    public:
        struct Key
        {
            const void* program = nullptr;
            const void* pass = nullptr;
            std::uint64_t frame = 0;
            std::uint64_t bindGroupEpoch = 0;
            std::uint64_t texGen = 0;
            bool operator==(const Key& o) const
            {
                return program == o.program && pass == o.pass && frame == o.frame && bindGroupEpoch == o.bindGroupEpoch
                    && texGen == o.texGen;
            }
        };
        struct Block
        {
            bool reusable = false;
            std::uint32_t chunk = 0;
            std::uint64_t offset = 0;
        };
        struct Group
        {
            bool textureKept = false;
            const void* bindGroup = nullptr;
            std::vector<std::uint64_t> notes;
            std::vector<Block> blocks;
        };

        // A full bind starts: nothing holds until commit().
        void begin(std::size_t groups)
        {
            mValid = false;
            mGroups.resize(groups);
            for (Group& g : mGroups)
            {
                g.textureKept = false;
                g.bindGroup = nullptr;
                g.notes.clear();
                g.blocks.clear();
            }
        }
        void block(std::size_t g, std::size_t bi, bool reusable, std::uint32_t chunk, std::uint64_t offset)
        {
            if (g >= mGroups.size())
                return;
            std::vector<Block>& blocks = mGroups[g].blocks;
            if (blocks.size() <= bi)
                blocks.resize(bi + 1);
            blocks[bi] = Block{ reusable, chunk, offset };
        }
        void textures(std::size_t g, const void* bindGroup, const std::vector<std::uint64_t>& notes)
        {
            if (g >= mGroups.size())
                return;
            Group& group = mGroups[g];
            group.textureKept = bindGroup != nullptr;
            group.bindGroup = bindGroup;
            group.notes = notes;
        }
        void commit(const Key& key)
        {
            mKey = key;
            mValid = true;
        }
        void invalidate() { mValid = false; }
        bool matches(const Key& key) const { return mValid && mKey == key; }
        // Null unless the committed bind holds group g's texture bind group / block bi's slice again.
        const Group* textureGroup(std::size_t g) const
        {
            return mValid && g < mGroups.size() && mGroups[g].textureKept ? &mGroups[g] : nullptr;
        }
        const Block* reusableBlock(std::size_t g, std::size_t bi) const
        {
            if (!mValid || g >= mGroups.size() || bi >= mGroups[g].blocks.size())
                return nullptr;
            const Block& b = mGroups[g].blocks[bi];
            return b.reusable ? &b : nullptr;
        }

    private:
        Key mKey;
        bool mValid = false;
        std::vector<Group> mGroups;
    };

    // ---- the per-frame breakdown ---------------------------------------------------------------------
    struct FramePerf
    {
        std::uint64_t draws = 0; // Scene::draw calls that drew
        std::uint64_t primitives = 0; // draw/drawIndexed issued
        std::uint64_t pipelinesCreated = 0;
        std::uint64_t bindGroupsCreated = 0;
        std::uint64_t writeBuffers = 0, writeBufferBytes = 0; // wgpuQueueWriteBuffer (rings, geometry, indices)
        std::uint64_t writeTextures = 0, writeTextureBytes = 0;
        std::uint64_t uniformBlocks = 0, uniformBlocksReused = 0, uniformBytes = 0; // ring bytes packed
        std::uint64_t uniformLookups = 0; // DrawInputs uniform asks (by id or by name)
        std::uint64_t encoderCalls = 0, encoderSkipped = 0; // set* issued / skipped as redundant
        std::uint64_t geometryUploads = 0; // static vertex buffers (re)written
        // OT3-984: opaque depth writes (a depth copy, or a resolve pass under MSAA), each with one
        // scene-pass reopen; 0 in a frame where nothing samples opaqueDepthTex.
        std::uint64_t opaqueDepthCopies = 0;
        double drawMs = 0; // inside Scene::draw (CPU: recording + caches)
        double frameMs = 0; // Scene::beginFrame .. endFrame (the bridge's whole recorded frame)
        double submitMs = 0; // endFrame: ring uploads, finish, submit
        // OT3-1074 follow-up (OT3-1065 pass 176): wall ms inside wgpuDeviceCreateRenderPipeline,
        // wgpuDeviceCreateComputePipeline and wgpuDeviceCreateShaderModule (the JS-side call; the
        // browser may compile later, on the GPU process, so read it with pipelinesCreated).
        double pipelineMs = 0;
        // OT3-983 (b7c67860 follow-up): OSG state calls (glUniform*, glUseProgram, glBindVertexArray,
        // glEnable/glDisable, blend/depth/cull/mask state) the quiet hidden GL context swallowed this
        // frame (wg_glquiet.hpp QuietExtensions, wg_glquiet.cpp): each would have been a wasm -> JS
        // call into WebGL.
        std::uint64_t glSkipped = 0;
        // OT3-983 (5e0d6f72 follow-up): std::map searches of OSG's bookkeeping the bridge still made
        // this frame (gOsgFinds: the State stack and program uniform memos' misses, the location
        // finds of fresh slots; ~70-90 a draw before them), draws whose vertex attribute list came
        // from their geometry's kept plan, and pipelines found by the previous primitive's key bytes.
        std::uint64_t osgFinds = 0;
        std::uint64_t attributePlansReused = 0;
        std::uint64_t pipelineKeyMemo = 0;
        // OT3-1017: replays of the scene pass's recorded encoder calls (omw_wg_pass_replay_js: one JS
        // call each) and the calls they carried; both 0 with ?wgbatch=0 (each call its own crossing).
        std::uint64_t passReplays = 0;
        std::uint64_t passCommands = 0;
        // OT3-1020: draws whose vertices came from the geometry arena (wg_arena.hpp: no vertex or
        // index buffer of their own to bind), and where the recorded frame's time goes beside drawMs:
        // the bridge's input gathering of a geometry draw before Scene::draw (its shaders, arrays,
        // GL state), bindResources inside it (uniform asks and packing, textures, bind groups), and
        // the replays' GPURenderPassEncoder calls (Blink and the Dawn wire: what OT3-1017's Chrome
        // trace was to split out). frameMs - drawMs - gatherMs - replayMs - submitMs is OSG's draw
        // traversal and the pass changes.
        std::uint64_t arenaDraws = 0;
        double gatherMs = 0;
        double bindMs = 0;
        double replayMs = 0;
        // OT3-1023: Scene::draw calls this frame and those it timed (DrawTimeSampler): drawMs,
        // gatherMs and bindMs are the timed draws' sums scaled by drawCalls / timedDraws.
        std::uint64_t drawCalls = 0, timedDraws = 0;
        // OT3-1023: bind groups found by their program group's memo (the previous key), not the map.
        std::uint64_t bindGroupMemo = 0;
        // OT3-1025: block members whose answer carried the value token of their last write
        // (ValueToken): their bytes are already in the program's mirror, neither compared nor copied.
        std::uint64_t uniformsSame = 0;
        // OT3-1025: answers the bridge kept from the block's previous batch without asking (no
        // non-builtin glUniform* since: gUniformAnswersKept, per-frame difference).
        std::uint64_t uniformsKept = 0;
        // OT3-1029: leaves the bridge's WebGPU leaf drew (WgRenderLeaf: no builtin matrix uniforms,
        // uniform applies through per-program slots; gFastLeaves, per-frame difference).
        std::uint64_t fastLeaves = 0;
        // OT3-1029 (round 7): texture groups bound from their program group's TextureBindMemo (the
        // sources on their units seen before: no texture, sampler or bind group lookup).
        std::uint64_t textureGroupMemo = 0;
        // OT3-1029 (round 7): uniform blocks gone through only at the asks their kept batch answered
        // again (UniformBatchMemo::sparse) and the unfound ones.
        std::uint64_t uniformBatchesSparse = 0;
        // OT3-1029 (round 8): answers taken from the WebGPU leaf's record of what it applied
        // (gAppliedAnswers, per-frame difference), and per-draw matrix blocks filled straight from
        // the draw's state (DrawInputs::drawMatrices, no batch).
        std::uint64_t appliedAnswers = 0;
        std::uint64_t drawBlocksDirect = 0;
        // OT3-1029 (round 8): draws that bound what their geometry's kept record says (VertexBuf::
        // DrawRecord: modules, program, vertex buffers read, pipelines and index lists), not derived.
        std::uint64_t drawRecords = 0;
        // OT3-1029 (round 9): uniform blocks bound at a slice another block (or this one) wrote earlier in
        // the frame with the same idents (BlockSliceCache), and the leaves drawn under the previous
        // leaf's StateGraph (the same state: OSG applies nothing), of which with the previous leaf's
        // drawable too (the same mesh again: what instancing would merge; gSameGraphLeaves and
        // gSameMeshLeaves, per-frame difference).
        std::uint64_t uniformSlices = 0;
        std::uint64_t sameGraphLeaves = 0;
        std::uint64_t sameMeshLeaves = 0;
        // OT3-1029 (round 11): draws kept from an earlier frame (Scene::drawKept: nothing applied, gathered or
        // asked; the matrices computed), kept draws the scene refused (a pass format, a cache dropped, an
        // upload: the leaf drew in full), the leaves whose record did not hold (gKeepMisses, per verdict of
        // wg_keep.hpp: none, epoch, geometry, chain, texture, uniform) and the records made (gKeepRecords).
        std::uint64_t keptDraws = 0;
        std::uint64_t keptRefused = 0;
        std::uint64_t keptHeld = 0; // finding 1321: asked by name after something of the scene moved, and drawn kept
        std::uint64_t keepRecords = 0;
        std::array<std::uint64_t, 8> keepMisses{};
        // OT3-1514 (BR1): draws bound by the same-state fast path (LastBind), and the uniform blocks and
        // texture groups it bound again without an ask.
        std::uint64_t fastBinds = 0;
        std::uint64_t fastBindBlocks = 0;
        std::uint64_t fastBindGroups = 0;
    };

    // ---- OT3-1023: which draws are timed --------------------------------------------------------------
    // Each timer is emscripten_get_now(), a wasm -> JS call to performance.now(): 0.11 us a call in
    // node 26's V8 on the laptop. OT3-1020's split made five a draw (the bridge's gather stamp, drawMs'
    // start and end, bindMs' start and end): ~0.55 us a draw, ~0.8 ms of a 1477-draw frame, spent on
    // measuring. Now one Scene::draw call in kEvery is timed (the bridge asks timedNext() before its
    // stamp), and the frame's sums are scaled by calls / timed calls: an estimate of the same sums
    // (every kEvery-th call of a state-sorted bin) at an eighth of the timer calls. frameMs and
    // submitMs stay exact (two calls a frame).
    class DrawTimeSampler
    {
    public:
        static constexpr std::uint64_t kEvery = 8;
        // OT3-1503: off, no call is timed (drawCalls still counts, timedDraws stays 0, scale() zeroes
        // the sums). Scene::beginFrame sets it once from drawTimersWanted().
        bool enabled = true;
        // Whether the next tick() is a timed call.
        bool timedNext() const { return enabled && mCalls % kEvery == 0; }
        // One Scene::draw call; true when it is timed. Counted into `f` (drawCalls, timedDraws).
        bool tick(FramePerf& f)
        {
            const bool timed = timedNext();
            ++mCalls;
            ++f.drawCalls;
            if (timed)
                ++f.timedDraws;
            return timed;
        }
        // At the frame's end: the timed sums scaled to the frame's calls (0 when none was timed).
        static void scale(FramePerf& f)
        {
            const double k = f.timedDraws ? double(f.drawCalls) / double(f.timedDraws) : 0.0;
            f.drawMs *= k;
            f.gatherMs *= k;
            f.bindMs *= k;
        }

    private:
        std::uint64_t mCalls = 0; // across frames: a short frame is still sampled in turn
    };

    // OT3-983 (5e0d6f72 follow-up): every real std::map search FindMemo (and the bridge's location
    // find of a fresh slot) makes, for the perf line's osgFinds= (per-frame difference).
    inline std::uint64_t gOsgFinds = 0;

    // Averages FramePerf over a window of frames and prints at most every `periodMs`:
    // "[gpu] perf frame N (F frames, W s): per frame draws=.. prims=.. drawMs=.. frameMs=.. (max ..)
    //  submitMs=.. pipelines=.. bindGroups=.. writeBuffer=../..KiB writeTexture=../..KiB
    //  uniformBlocks=.. reused=.. uniformKiB=.. lookups=.. encoder=.. skipped=.. geometryUploads=..
    //  opaqueDepth=.. glSkipped=.. osgFinds=.. plans=.. keyMemo=.. replays=.. batched=.. arena=..
    //  gatherMs=.. bindMs=.. replayMs=.. timed=.. bgMemo=.. same=.. kept=.. leaves=.. texMemo=.."
    //  sparse=.. applied=.. direct=.. records=.." (OT3-1029: leaves drawn by the WebGPU leaf; texMemo: texture groups
    //  bound by TextureBindMemo; sparse: blocks gone through at their kept batch's answered asks only;
    //  round 8: applied: answers from the leaf's apply records; direct: matrix blocks without a batch;
    //  records: draws bound from their geometry's kept draw record) (OT3-1023: drawMs,
    //  gatherMs and bindMs from the `timed` draws a frame, scaled to all of them; bgMemo: bind groups
    //  found by the memo; OT3-1025: same: block members answered with their last write's value token,
    //  kept: of those, answers the bridge kept without asking)
    class PerfWindow
    {
    public:
        explicit PerfWindow(double periodMs = 5000.0)
            : mPeriod(periodMs)
        {
        }

        void add(const FramePerf& f)
        {
            ++mFrames;
            mSum.draws += f.draws;
            mSum.primitives += f.primitives;
            mSum.pipelinesCreated += f.pipelinesCreated;
            mSum.bindGroupsCreated += f.bindGroupsCreated;
            mSum.writeBuffers += f.writeBuffers;
            mSum.writeBufferBytes += f.writeBufferBytes;
            mSum.writeTextures += f.writeTextures;
            mSum.writeTextureBytes += f.writeTextureBytes;
            mSum.uniformBlocks += f.uniformBlocks;
            mSum.uniformBlocksReused += f.uniformBlocksReused;
            mSum.uniformBytes += f.uniformBytes;
            mSum.uniformLookups += f.uniformLookups;
            mSum.encoderCalls += f.encoderCalls;
            mSum.encoderSkipped += f.encoderSkipped;
            mSum.geometryUploads += f.geometryUploads;
            mSum.opaqueDepthCopies += f.opaqueDepthCopies;
            mSum.drawMs += f.drawMs;
            mSum.frameMs += f.frameMs;
            mSum.submitMs += f.submitMs;
            mSum.pipelineMs += f.pipelineMs;
            mSum.glSkipped += f.glSkipped;
            mSum.osgFinds += f.osgFinds;
            mSum.attributePlansReused += f.attributePlansReused;
            mSum.pipelineKeyMemo += f.pipelineKeyMemo;
            mSum.passReplays += f.passReplays;
            mSum.passCommands += f.passCommands;
            mSum.arenaDraws += f.arenaDraws;
            mSum.gatherMs += f.gatherMs;
            mSum.bindMs += f.bindMs;
            mSum.replayMs += f.replayMs;
            mSum.drawCalls += f.drawCalls;
            mSum.timedDraws += f.timedDraws;
            mSum.bindGroupMemo += f.bindGroupMemo;
            mSum.uniformsSame += f.uniformsSame;
            mSum.uniformsKept += f.uniformsKept;
            mSum.fastLeaves += f.fastLeaves;
            mSum.textureGroupMemo += f.textureGroupMemo;
            mSum.uniformBatchesSparse += f.uniformBatchesSparse;
            mSum.appliedAnswers += f.appliedAnswers;
            mSum.drawBlocksDirect += f.drawBlocksDirect;
            mSum.drawRecords += f.drawRecords;
            mSum.uniformSlices += f.uniformSlices;
            mSum.sameGraphLeaves += f.sameGraphLeaves;
            mSum.sameMeshLeaves += f.sameMeshLeaves;
            mSum.keptDraws += f.keptDraws;
            mSum.keptHeld += f.keptHeld;
            mSum.keptRefused += f.keptRefused;
            mSum.keepRecords += f.keepRecords;
            mSum.fastBinds += f.fastBinds;
            mSum.fastBindBlocks += f.fastBindBlocks;
            mSum.fastBindGroups += f.fastBindGroups;
            for (std::size_t i = 0; i < f.keepMisses.size(); ++i)
                mSum.keepMisses[i] += f.keepMisses[i];
            if (f.frameMs > mMaxFrameMs)
                mMaxFrameMs = f.frameMs;
        }

        // True when a line is due at `nowMs` (the first call starts the window).
        bool due(double nowMs)
        {
            if (mStart < 0)
                mStart = nowMs;
            return mFrames > 0 && nowMs - mStart >= mPeriod;
        }

        std::uint64_t frames() const { return mFrames; }
        // The window's per-frame average (counts rounded down are not wanted: doubles).
        double avg(std::uint64_t FramePerf::*field) const { return mFrames ? double(mSum.*field) / double(mFrames) : 0.0; }
        double avgMs(double FramePerf::*field) const { return mFrames ? mSum.*field / double(mFrames) : 0.0; }
        double maxFrameMs() const { return mMaxFrameMs; }
        // The window's totals (OT3-1074 follow-up): a 45 s stall that created 40 pipelines in one frame
        // averages to under 1 a frame, so the telemetry line sends the sum.
        double sum(std::uint64_t FramePerf::*field) const { return double(mSum.*field); }
        double sumMs(double FramePerf::*field) const { return mSum.*field; }
        // OT3-1029 (round 11): kept-draw misses a frame, every verdict but "no record" (index 1) and the
        // scene's refusals; `verdict` >= 0: that verdict's alone (8: the scene's refusals).
        double keepMissesAvg(int verdict = -1) const
        {
            if (!mFrames)
                return 0.0;
            if (verdict == 8)
                return double(mSum.keptRefused) / double(mFrames);
            if (verdict >= 0)
                return double(mSum.keepMisses[static_cast<std::size_t>(verdict) & 7]) / double(mFrames);
            std::uint64_t n = mSum.keptRefused;
            for (std::size_t i = 2; i < mSum.keepMisses.size(); ++i)
                n += mSum.keepMisses[i];
            return double(n) / double(mFrames);
        }

        std::string line(std::uint64_t frameNumber, double nowMs) const
        {
            char buf[1536];
            const double kib = 1.0 / 1024.0;
            std::snprintf(buf, sizeof buf,
                "[gpu] perf frame %llu (%llu frames, %.1f s): per frame draws=%.1f prims=%.1f drawMs=%.2f "
                "frameMs=%.2f (max %.2f) submitMs=%.2f pipelines=%.2f bindGroups=%.2f writeBuffer=%.1f/%.1fKiB "
                "writeTexture=%.1f/%.1fKiB uniformBlocks=%.1f reused=%.1f uniformKiB=%.1f lookups=%.1f "
                "encoder=%.1f skipped=%.1f geometryUploads=%.2f opaqueDepth=%.2f glSkipped=%.1f osgFinds=%.1f "
                "plans=%.1f keyMemo=%.1f replays=%.1f batched=%.1f arena=%.1f gatherMs=%.2f bindMs=%.2f replayMs=%.2f "
                "timed=%.1f bgMemo=%.1f same=%.1f kept=%.1f leaves=%.1f texMemo=%.1f sparse=%.1f applied=%.1f direct=%.1f records=%.1f "
                "slices=%.1f sameGraph=%.1f sameMesh=%.1f keptDraws=%.1f keepMiss=%.1f keepRecords=%.1f "
                "fastBinds=%.1f fastBlocks=%.1f fastGroups=%.1f",
                static_cast<unsigned long long>(frameNumber), static_cast<unsigned long long>(mFrames),
                mStart < 0 ? 0.0 : (nowMs - mStart) / 1000.0, avg(&FramePerf::draws), avg(&FramePerf::primitives),
                avgMs(&FramePerf::drawMs), avgMs(&FramePerf::frameMs), mMaxFrameMs, avgMs(&FramePerf::submitMs),
                avg(&FramePerf::pipelinesCreated), avg(&FramePerf::bindGroupsCreated), avg(&FramePerf::writeBuffers),
                avg(&FramePerf::writeBufferBytes) * kib, avg(&FramePerf::writeTextures),
                avg(&FramePerf::writeTextureBytes) * kib, avg(&FramePerf::uniformBlocks),
                avg(&FramePerf::uniformBlocksReused), avg(&FramePerf::uniformBytes) * kib,
                avg(&FramePerf::uniformLookups), avg(&FramePerf::encoderCalls), avg(&FramePerf::encoderSkipped),
                avg(&FramePerf::geometryUploads), avg(&FramePerf::opaqueDepthCopies), avg(&FramePerf::glSkipped),
                avg(&FramePerf::osgFinds), avg(&FramePerf::attributePlansReused), avg(&FramePerf::pipelineKeyMemo),
                avg(&FramePerf::passReplays), avg(&FramePerf::passCommands), avg(&FramePerf::arenaDraws),
                avgMs(&FramePerf::gatherMs), avgMs(&FramePerf::bindMs), avgMs(&FramePerf::replayMs),
                avg(&FramePerf::timedDraws), avg(&FramePerf::bindGroupMemo), avg(&FramePerf::uniformsSame),
                avg(&FramePerf::uniformsKept), avg(&FramePerf::fastLeaves), avg(&FramePerf::textureGroupMemo),
                avg(&FramePerf::uniformBatchesSparse), avg(&FramePerf::appliedAnswers), avg(&FramePerf::drawBlocksDirect),
                avg(&FramePerf::drawRecords), avg(&FramePerf::uniformSlices), avg(&FramePerf::sameGraphLeaves),
                avg(&FramePerf::sameMeshLeaves), avg(&FramePerf::keptDraws), keepMissesAvg(), avg(&FramePerf::keepRecords),
                avg(&FramePerf::fastBinds), avg(&FramePerf::fastBindBlocks), avg(&FramePerf::fastBindGroups));
            return buf;
        }

        // Starts the next window at `nowMs`.
        void restart(double nowMs)
        {
            mFrames = 0;
            mSum = FramePerf();
            mMaxFrameMs = 0;
            mStart = nowMs;
        }

    private:
        double mPeriod;
        double mStart = -1;
        std::uint64_t mFrames = 0;
        FramePerf mSum;
        double mMaxFrameMs = 0;
    };

    // ---- uniform blocks: reuse an identical slice ------------------------------------------------------
    // A program's block whose packed bytes equal what the same block wrote earlier in THIS frame
    // (the scene's frame serial, which also changes for a second scene frame with the same OSG
    // frame number: the ring rewinds at every Scene::beginFrame) binds that earlier slice instead
    // of a new one: no ring bytes, no upload for it.
    struct BlockMemo
    {
        std::uint64_t serial = ~0ull; // the frame serial of `chunk`/`offset`
        std::uint32_t chunk = 0;
        std::uint64_t offset = 0;
        bool reusable(std::uint64_t frameSerial, bool sameBytes) const { return sameBytes && serial == frameSerial; }
        void remember(std::uint64_t frameSerial, std::uint32_t c, std::uint64_t o)
        {
            serial = frameSerial;
            chunk = c;
            offset = o;
        }
    };

    // ---- OT3-1029 (round 9): a frame's uniform block slices by what is in them -------------------------
    // BlockMemo only finds the slice the SAME program's block wrote last. Along a state-sorted bin the
    // material changes nearly every draw (osg-bench: the vertex and fragment blocks of an objects draw
    // rewritten in 88% of the draws, 3.5 members each, 768 ring bytes), and a light list run covers
    // several programs, each of which rewrote and uploaded the same 2 KiB light block for itself (48%
    // of the draws). What is in a block is a function of what each member was last written from: an
    // answer's source and version (the bridge: the osg::Uniform and its modified count, while it lives
    // the same values) or its value token (a memo's: never another value's). packUniform* writes a
    // member's bytes from the values alone (missing elements zeroed, padding never written), and a
    // member never written is zero. So two blocks of one layout whose members name the same idents
    // hold the same bytes: a block whose idents match a slice written earlier in this frame binds that
    // slice (and takes its bytes into its mirror) instead of writing, copying and uploading its own.
    //
    // ValueIdent {} is "never written" (zero bytes); a member written from an answer with neither a
    // source nor a token, or with no values, has no ident (the caller counts it opaque, and a block
    // with an opaque member is neither found nor kept).
    struct ValueIdent
    {
        const void* source = nullptr;
        std::uint64_t version = 0; // the source's version, or the answer's token when there is no source
        bool operator==(const ValueIdent& o) const { return source == o.source && version == o.version; }
        bool operator!=(const ValueIdent& o) const { return !(*this == o); }
    };

    // A member's share of its block's ident hash (the XOR of every member's share, so a member's change
    // moves it in O(1)); 0 for a member never written, so a new block's hash is 0.
    inline std::uint64_t identShare(std::size_t member, const ValueIdent& v)
    {
        if (!v.source && !v.version)
            return 0;
        std::uint64_t h = reinterpret_cast<std::uintptr_t>(v.source) * 0x9e3779b97f4a7c15ull
            ^ (v.version + 0x632be59bd9b4e019ull) * 0xbf58476d1ce4e5b9ull ^ (member + 1) * 0x94d049bb133111ebull;
        h ^= h >> 31;
        h *= 0xd6e8feb86659fd93ull;
        return h ^ (h >> 32);
    }

    // The frame's slices: direct-mapped by (layout, hash), every hit checked member by member; an
    // entry of another frame serial (the ring rewound) is never found. `layout` names the block's
    // members (the caller's interned signature: offsets, types, names); 0 is never kept.
    class BlockSliceCache
    {
    public:
        static constexpr std::size_t kSlots = 4096; // a power of two
        static constexpr std::size_t kArena = 1u << 20; // idents kept a frame at most
        struct Slice
        {
            std::uint32_t chunk = 0;
            std::uint64_t offset = 0;
        };

        const Slice* find(std::uint32_t layout, std::uint64_t hash, const ValueIdent* idents, std::size_t n,
            std::uint64_t serial) const
        {
            if (!layout || serial != mSerial)
                return nullptr;
            const Entry& e = mSlots[slotOf(layout, hash)];
            if (e.serial != serial || e.layout != layout || e.hash != hash || e.count != n)
                return nullptr;
            for (std::size_t i = 0; i < n; ++i)
                if (mArena[e.at + i] != idents[i])
                    return nullptr;
            return &e.slice;
        }

        void keep(std::uint32_t layout, std::uint64_t hash, const ValueIdent* idents, std::size_t n, std::uint64_t serial,
            std::uint32_t chunk, std::uint64_t offset)
        {
            if (!layout)
                return;
            if (serial != mSerial)
            {
                mSerial = serial;
                mArena.clear(); // every entry of the old serial is unreachable now
            }
            if (mArena.size() + n > kArena)
                return;
            Entry& e = mSlots[slotOf(layout, hash)];
            e.serial = serial;
            e.layout = layout;
            e.hash = hash;
            e.count = static_cast<std::uint32_t>(n);
            e.at = static_cast<std::uint32_t>(mArena.size());
            e.slice = Slice{ chunk, offset };
            mArena.insert(mArena.end(), idents, idents + n);
        }

    private:
        struct Entry
        {
            std::uint64_t serial = ~0ull, hash = 0;
            std::uint32_t layout = 0, count = 0, at = 0;
            Slice slice;
        };
        static std::size_t slotOf(std::uint32_t layout, std::uint64_t hash)
        {
            return static_cast<std::size_t>((hash ^ (std::uint64_t(layout) * 0x9e3779b97f4a7c15ull)) >> 20) & (kSlots - 1);
        }
        std::vector<Entry> mSlots = std::vector<Entry>(kSlots);
        std::vector<ValueIdent> mArena;
        std::uint64_t mSerial = ~0ull;
    };

    // ---- dynamic_cast by dynamic type (OT3-983, b7c67860 follow-up) ----------------------------------
    // The bridge casts the state's attributes on every draw (glStateOf: BlendFunc, BlendEquation,
    // Depth and AutoDepth, CullFace, FrontFace, ColorMask, PolygonOffset; ClipControl; the texture of
    // each unit; the attribute divisor). A dynamic_cast walks the class hierarchy (osg::Object has a
    // virtual base, so the runtime takes its slow search path), and the answer only depends on the
    // object's dynamic type: for a source class that appears once in every hierarchy (osg::
    // StateAttribute does), the cast of an object of dynamic type D is either null for every D object
    // or the same offset from the source pointer. So the cache keys the cast by
    // typeid(*from) (a vtable read): a hit is exact by construction, whatever object is at whatever
    // address; a type it has not seen (or a second type_info object for one type) only costs one real
    // dynamic_cast. kEntries per cache covers the few dynamic types one state slot sees (Depth and
    // AutoDepth; Texture2D, Texture2DArray, TextureCubeMap, ...).
    template <class To, class From, std::size_t kEntries = 4>
    class TypeCastCache
    {
    public:
        const To* cast(const From* from)
        {
            if (!from)
                return nullptr;
            const std::type_info* type = &typeid(*from);
            for (std::size_t i = 0; i < mCount; ++i)
                if (mEntries[i].type == type)
                {
                    ++mHits;
                    return mEntries[i].castable ? reinterpret_cast<const To*>(
                               reinterpret_cast<const char*>(from) + mEntries[i].offset)
                                                : nullptr;
                }
            ++mMisses;
            const To* to = dynamic_cast<const To*>(from);
            Entry& e = mEntries[mCount < kEntries ? mCount++ : (mNext++ % kEntries)];
            e.type = type;
            e.castable = to != nullptr;
            e.offset = to ? reinterpret_cast<const char*>(to) - reinterpret_cast<const char*>(from) : 0;
            return to;
        }

        std::uint64_t hits() const { return mHits; }
        std::uint64_t misses() const { return mMisses; }

    private:
        struct Entry
        {
            const std::type_info* type = nullptr;
            bool castable = false;
            std::ptrdiff_t offset = 0;
        };
        std::array<Entry, kEntries> mEntries{};
        std::size_t mCount = 0, mNext = 0;
        std::uint64_t mHits = 0, mMisses = 0;
    };

    // ---- a std::map entry found once (OT3-983, 5e0d6f72 follow-up) ---------------------------------
    // The bridge reads OSG's bookkeeping through std::map finds on every draw: osg::State's stack of
    // each attribute type, mode and texture unit attribute (glStateOf alone: 8 attribute + 5 mode
    // finds, each behind an out-of-line State call), and PerContextProgram's last-applied uniform list
    // (per uniform ask, after the location find). Those maps only ever GROW while OSG draws
    // (State::applyMode/applyAttribute and PerContextProgram::apply insert with operator[]; the
    // erasing calls are State::releaseGLObjects at a context's release, PerContextProgram::linkProgram
    // and resetAppliedUniforms), and a std::map node never moves while it exists. So FindMemo keeps
    // the node a find returned and hands it back without searching, for as long as the SAME map is
    // not smaller than the largest size this memo saw (a shrink it can see is searched again); a key
    // not found is remembered with the map's size and found again only once the map has grown (a
    // later insert may be the key). The size check is a safety net, not the guarantee: an erase it
    // cannot see (one refilled to at least the size it had before the next ask) is ruled out by the
    // owner, which resets the memos at every frame start (State) or on every program link (the
    // uniform slots' epoch).
    template <class Map>
    class FindMemo
    {
    public:
        using Key = typename Map::key_type;
        using Value = typename Map::mapped_type;

        const Value* find(const Map& m, const Key& k)
        {
            const std::size_t n = m.size();
            if (mMap == &m && n >= mSize && (mNode || n == mSize))
            {
                mSize = n; // the largest size seen: a later shrink below it is caught
                ++mHits;
                return mNode;
            }
            ++mFinds;
            ++gOsgFinds;
            const auto it = m.find(k);
            mMap = &m;
            mSize = m.size();
            mNode = it != m.end() ? &it->second : nullptr;
            return mNode;
        }
        void reset()
        {
            mMap = nullptr;
            mNode = nullptr;
            mSize = 0;
        }
        std::uint64_t hits() const { return mHits; }
        std::uint64_t finds() const { return mFinds; }

    private:
        const Map* mMap = nullptr;
        const Value* mNode = nullptr;
        std::size_t mSize = 0;
        std::uint64_t mHits = 0, mFinds = 0;
    };

    // ---- per owner, per dense id: resolved once per epoch (OT3-983, 5e0d6f72 follow-up) -----------
    // The bridge's uniform asks by (GL program, scene name id): the location
    // (PerContextProgram::getUniformLocation, a std::map find) and the last-applied entry (FindMemo)
    // of every reflected uniform, ~36 asks a draw, were searched on every ask. at() keeps one slot
    // vector per owner (a PerContextProgram) and fills a slot on its first ask; all of an owner's slots
    // start over when the epoch it was filled in is not the current one (the bridge's epoch moves on
    // every program link: a link rebuilds the location map and clears the applied list, and a new
    // PerContextProgram at a freed one's address is always linked before it is applied). The previous
    // owner is memoized (a run of one program skips the hash lookup).
    template <class V>
    class OwnerSlots
    {
    public:
        struct Owner;
        // The slot for (owner, id) in `epoch`; `fresh` is set when the slot was (re)started.
        V& at(const void* owner, std::uint32_t id, std::uint64_t epoch, bool& fresh)
        {
            return in(of(owner, epoch), id, fresh);
        }
        // OT3-1025: the owner's slots in `epoch`, found once for a batch of asks (in(): per id). The
        // pointer stays valid until forget(owner).
        Owner* of(const void* owner, std::uint64_t epoch)
        {
            Owner* o = mLast;
            if (!o || mLastKey != owner)
            {
                o = &mOwners[owner];
                mLast = o;
                mLastKey = owner;
            }
            if (o->epoch != epoch)
            {
                o->epoch = epoch;
                std::fill(o->filled.begin(), o->filled.end(), std::uint8_t(0));
                ++mEpochResets;
            }
            return o;
        }
        // The slot for `id` among `o`'s (of() in the same epoch); `fresh` as at().
        V& in(Owner* o, std::uint32_t id, bool& fresh)
        {
            if (id >= o->filled.size())
            {
                o->filled.resize(static_cast<std::size_t>(id) + 1, 0);
                o->slots.resize(static_cast<std::size_t>(id) + 1);
            }
            fresh = !o->filled[id];
            if (fresh)
            {
                o->slots[id] = V();
                o->filled[id] = 1;
                ++mFills;
            }
            return o->slots[id];
        }
        // An owner going away (its address may come back as another): its slots go.
        void forget(const void* owner)
        {
            mOwners.erase(owner);
            mLast = nullptr;
            mLastKey = nullptr;
        }
        std::size_t owners() const { return mOwners.size(); }
        std::uint64_t fills() const { return mFills; }
        std::uint64_t epochResets() const { return mEpochResets; }

        struct Owner
        {
            std::uint64_t epoch = ~0ull;
            std::vector<std::uint8_t> filled;
            std::vector<V> slots;
        };

    private:
        // unordered_map nodes do not move: mLast stays valid until its owner is erased.
        std::unordered_map<const void*, Owner> mOwners;
        Owner* mLast = nullptr;
        const void* mLastKey = nullptr;
        std::uint64_t mFills = 0, mEpochResets = 0;
    };

    // ---- the last lookup by bytes (OT3-983, 5e0d6f72 follow-up) ---------------------------------------
    // Scene::pipelineFor encoded the key into a fresh std::vector (a heap allocation and a free per
    // primitive), hashed every byte (FNV-1a) and searched the pipeline map, though a run of one
    // material asks the same key again and again. The key is encoded into kept capacity
    // (PipelineKey::encodeInto) and compared with the previous primitive's bytes first: equal bytes are
    // the same key (the encoding is canonical), so the same pipeline. Valid while what it hands back
    // lives: the scene never releases a pipeline.
    template <class V>
    class LastBytesMemo
    {
    public:
        // The remembered value when `bytes` equal the remembered key, else null.
        const V* get(const std::vector<std::uint8_t>& bytes)
        {
            if (mValid && bytes.size() == mKey.size() && std::memcmp(bytes.data(), mKey.data(), bytes.size()) == 0)
            {
                ++mHits;
                return &mValue;
            }
            ++mMisses;
            return nullptr;
        }
        void remember(const std::vector<std::uint8_t>& bytes, const V& v)
        {
            mKey.assign(bytes.begin(), bytes.end()); // capacity kept
            mValue = v;
            mValid = true;
        }
        void reset() { mValid = false; }
        std::uint64_t hits() const { return mHits; }
        std::uint64_t misses() const { return mMisses; }

    private:
        std::vector<std::uint8_t> mKey;
        V mValue{};
        bool mValid = false;
        std::uint64_t mHits = 0, mMisses = 0;
    };

    // ---- a value derived from N doubles, kept for the next ask with the same bits ------------------
    // The bridge's per-draw matrices (StateInputs): the WebGPU projection is GL's remapped for the
    // pass (the same for every draw of a camera), the normal matrix is the inverse transpose of the
    // model-view (the same for the meshes under one transform). One entry, compared bit for bit
    // (memcmp): the same input bits give the same result, so a hit is exact; -0.0 against 0.0 is
    // only a miss.
    template <std::size_t N, class V>
    class ValueMemo
    {
    public:
        template <class F>
        const V& get(const double* key, F&& compute)
        {
            if (mValid && std::memcmp(key, mKey.data(), sizeof(double) * N) == 0)
            {
                ++mHits;
                return mValue;
            }
            ++mMisses;
            std::memcpy(mKey.data(), key, sizeof(double) * N);
            mValue = compute();
            mValid = true;
            return mValue;
        }
        void reset() { mValid = false; }
        std::uint64_t hits() const { return mHits; }
        std::uint64_t misses() const { return mMisses; }

    private:
        std::array<double, N> mKey{};
        V mValue{};
        bool mValid = false;
        std::uint64_t mHits = 0, mMisses = 0;
    };

    // ---- OT3-1025: value tokens: an answer that says "the same values as last time" ----------------
    // Every draw asked each uniform of its program's blocks (~37 an objects draw) and compared what
    // came back with the program's mirror, member by member (the LightBuffer: 1 KiB, in both blocks),
    // though along a state-sorted bin most answers are the very values the previous draw of that
    // program wrote (the frame's uniforms, the material, the light list). A DrawInputs answer may
    // carry a token (UniformValue::token): a nonzero token promises the same values as every other
    // answer with that token. Tokens come from one counter and are never given to other values, so a
    // member whose last write came with the token it gets now already holds those bytes (writing them
    // again is idempotent: packUniform* overwrites a fixed set of bytes that only depends on the
    // values), and "no byte changed" stays exactly what the comparison said.
    inline std::uint64_t gValueTokens = 0;
    // The answers DrawInputs implementations kept from a block's previous batch (the perf line's
    // kept=, per-frame difference).
    inline std::uint64_t gUniformAnswersKept = 0;
    // OT3-1029: the leaves the WebGPU draw traversal drew itself (the bridge's WgRenderLeaf: the
    // perf line's leaves=, per-frame difference).
    inline std::uint64_t gFastLeaves = 0;
    // OT3-1029 (round 8): answers of kept batches taken from the WebGPU leaf's own record of what it
    // applied at their location (wg_leaf.hpp LocationGenerations::appliedAt), not found again by name
    // (the perf line's applied=, per-frame difference).
    inline std::uint64_t gAppliedAnswers = 0;
    // OT3-1029 (round 9): leaves the WebGPU leaf drew under the previous leaf's StateGraph, and of those
    // with the previous leaf's drawable (the perf line's sameGraph= and sameMesh=, per-frame difference).
    inline std::uint64_t gSameGraphLeaves = 0;
    inline std::uint64_t gSameMeshLeaves = 0;
    // OT3-1029 (round 11): the WebGPU leaf's kept-draw checks that did not keep, by wg_keep.hpp Verdict
    // (index 0, Keep, unused), and the records it made (the perf line's keepMiss= and keepRecords=).
    inline std::array<std::uint64_t, 8> gKeepMisses{};
    inline std::uint64_t gKeepRecords = 0;
    // OT3-2367: draws of a render pass whose groups Scene::bindResources bound. A leaf that did not move it
    // (a particle system without a living particle) left the groups of the draw before it bound.
    inline std::uint64_t gPassBinds = 0;

    // OT3-2277: why a leaf was drawn in full: one reason each, so a frame's add up to its leaves less its
    // kept draws. Those of a record given up on stay with its slot until the next try (Backoff: up to 64
    // frames away). Three causes went unseen for want of this (OT3-2234 Unit, OT3-2246 Value, OT3-2250 Bin).
    enum class Unkept : std::uint8_t
    {
        New, // no record yet
        Kind, // a drawable that draws itself (a skinned body, particles, the interface)
        Bin, // in a render bin with a state of its own
        Depth, // more StateSets above it than a record holds
        Slot, // no slot left for this leaf of its drawable
        Moved, // the record did not hold (keepMiss= and the keep* counts say what moved)
        Value, // a uniform or sampler the draw reads is not in its own state
        Unset, // a uniform no state gives now but an earlier draw did ("draws not kept" names it)
        Block, // a block or bind group a record cannot bind again
        Unit, // a texture unit over those followed (wg_keep.hpp kUnits)
        Texture, // a unit answered by another texture than the state's (the opaque depth copy)
        Structure, // the chain changed while it was drawn
        Pipeline, // its pipeline was still being made
        State, // anything else of the draw
        Count
    };
    using UnkeptCounts = std::array<std::uint64_t, static_cast<std::size_t>(Unkept::Count)>;
    inline UnkeptCounts gUnkept{};
    // Counts it; false, as keepDraw answers.
    inline bool unkept(Unkept why)
    {
        ++gUnkept[static_cast<std::size_t>(why)];
        return false;
    }
    inline const char* unkeptName(Unkept why)
    {
        switch (why)
        {
            case Unkept::New: return "new";
            case Unkept::Kind: return "kind";
            case Unkept::Bin: return "bin";
            case Unkept::Depth: return "depth";
            case Unkept::Slot: return "slot";
            case Unkept::Moved: return "moved";
            case Unkept::Value: return "value";
            case Unkept::Unset: return "unset";
            case Unkept::Block: return "block";
            case Unkept::Unit: return "unit";
            case Unkept::Texture: return "texture";
            case Unkept::Structure: return "structure";
            case Unkept::Pipeline: return "pipeline";
            case Unkept::State: return "state";
            case Unkept::Count: break;
        }
        return "?";
    }
    // "unit=400.0 value=25.0": a frame's leaves by reason since `since`, the most first; "" with none.
    inline std::string unkeptText(const UnkeptCounts& since, const UnkeptCounts& now, std::uint64_t frames)
    {
        std::array<std::size_t, static_cast<std::size_t>(Unkept::Count)> order{};
        for (std::size_t i = 0; i < order.size(); ++i)
            order[i] = i;
        std::stable_sort(order.begin(), order.end(),
            [&](std::size_t a, std::size_t b) { return now[a] - since[a] > now[b] - since[b]; });
        std::string out;
        for (const std::size_t i : order)
        {
            if (!frames || now[i] == since[i])
                break;
            char buf[48];
            std::snprintf(buf, sizeof buf, "%s%s=%.1f", out.empty() ? "" : " ", unkeptName(static_cast<Unkept>(i)),
                double(now[i] - since[i]) / double(frames));
            out += buf;
        }
        return out;
    }
    // OT3-2413: the cull's state graph nodes with a draw, and those the frame before did not have (made anew and
    // the old ones freed; wg_keep.hpp GraphChurn: of the last two frames looked at).
    inline std::size_t gGraphNodes = 0;
    inline std::size_t gGraphMade = 0;
    inline std::uint64_t gKeptDraws = 0; // the scene's kept draws since the start (osg-bench's share)
    // OT3-1029 (round 13): kept draws' shared blocks (wg_keep.hpp Shared): the records that joined one, the
    // shared blocks made, and their syncs (a chain's levels moved: read once for every record sharing it).
    inline std::uint64_t gKeepSharedJoins = 0;
    inline std::uint64_t gKeepSharedMade = 0;
    inline std::uint64_t gKeepSharedSyncs = 0;
#ifdef OMW_WGPU_BLOCK_SUM
    // osg-bench (round 9): every bound block's contents, folded in draw order (wgpu_scene.cpp bindResources).
    inline std::uint64_t gBlockSum = 0;
    inline std::FILE* gBlockSumLog = nullptr; // osg-bench BENCH_SUMLOG: each bound block, in order
#endif
#ifdef OMW_WGPU_BLOCK_SUM
    // OT3-1029 (round 12), osg-bench only: what each draw's shaders read BY NAME, whatever block holds it: per
    // bind group, the distinct (name, bytes) of every reflected member of its blocks, sorted, folded in draw
    // order. The same for two layouts that give each name the same value (round 12 moved the frame uniforms
    // to a block of their own: reflect-shared and reflect-frame must give the same named sum).
    inline std::uint64_t gNamedSum = 0;
    inline std::vector<std::pair<std::uint64_t, std::uint64_t>> gNamedGroup;
    inline void namedMember(std::string_view name, const std::uint8_t* bytes, std::size_t n);
    inline void namedFold();
#endif
    inline std::uint64_t newValueToken()
    {
        return ++gValueTokens;
    }

    // ---- OT3-1029 (round 7): a hash of bytes, 8 a step --------------------------------------------------
    // For the scene's own maps (pipelines by key bytes, bind groups by handle list): fnv1a64 takes a
    // byte a step (a ~150-byte pipeline key on every pipeline-memo miss, 0.75% of osg-bench's frame).
    // The value only indexes in-memory maps (never stored or compared across builds).
    inline std::uint64_t wordHash(const void* data, std::size_t n)
    {
        const unsigned char* p = static_cast<const unsigned char*>(data);
        std::uint64_t h = 0xcbf29ce484222325ull ^ n;
        for (; n >= 8; p += 8, n -= 8)
        {
            std::uint64_t w;
            std::memcpy(&w, p, 8);
            h = (h ^ w) * 0x100000001b3ull;
            h ^= h >> 29;
        }
        for (; n; ++p, --n)
            h = (h ^ *p) * 0x100000001b3ull;
        return h ^ (h >> 32);
    }
#ifdef OMW_WGPU_BLOCK_SUM
    inline void namedMember(std::string_view name, const std::uint8_t* bytes, std::size_t n)
    {
        gNamedGroup.emplace_back(wordHash(name.data(), name.size()), wordHash(bytes, n));
    }
    inline void namedFold()
    {
        if (gNamedGroup.empty())
            return;
        std::sort(gNamedGroup.begin(), gNamedGroup.end());
        gNamedGroup.erase(std::unique(gNamedGroup.begin(), gNamedGroup.end()), gNamedGroup.end());
        for (const auto& [name, value] : gNamedGroup)
            gNamedSum = ((gNamedSum ^ name) * 0x100000001b3ull ^ value) * 0x100000001b3ull;
        gNamedSum = (gNamedSum ^ 0x9e37ull) * 0x100000001b3ull;
        gNamedGroup.clear();
    }
#endif

    // ---- OT3-1029 (round 7): a texture group's bind group by the sources its units held -------------
    // bindResources resolved every texture binding of every draw: the sampler unit's uniform, the
    // texture on that unit, its WebGPU texture (a hash search), the sample type checks, each sampler
    // (a hash search), the key of ~13 handles and the bind group (a hash of the key, or the
    // previous key compared): ~1.1 us a draw in osg-bench (node), ~a quarter of Scene::draw. What
    // decides that bind group, past the program's GL verdicts (fixed per program), is the source on
    // each asked unit (the bridge's TextureSource and its version, which changes with the image or
    // the size) and the scene's own tables: which WebGPU texture each source has (`texGen`, moved by
    // every texture created or released and every shadow cascade slot or array change) and which
    // bind groups are alive (the scene's bindGroupEpoch). So a program group keeps, per set of
    // sources, the bind group it found and the misses it counted (`notes`, replayed so the frame's
    // miss counts are the same), valid while neither generation moved: a hit is one hash search.
    // Sources whose WebGPU texture can change without a version (the post targets, the opaque depth
    // copy) and samplers resolved from a unit of their own are never kept (the caller's choice).
    class TextureBindMemo
    {
    public:
        struct Source
        {
            const void* src = nullptr;
            std::uint32_t version = 0, width = 0, height = 0;
            bool operator==(const Source& o) const
            {
                return src == o.src && version == o.version && width == o.width && height == o.height;
            }
        };
        struct Entry
        {
            std::vector<Source> sources;
            std::vector<std::uint64_t> notes; // what the caller counted resolving them (its encoding)
            void* bindGroup = nullptr;
            std::uint64_t texGen = 0, bindEpoch = 0;
        };
        // Entries kept before the table is emptied (a long session's streamed materials).
        static constexpr std::size_t kMaxEntries = 2048;

        static std::uint64_t hashOf(const Source* s, std::size_t n)
        {
            std::uint64_t h = 0xcbf29ce484222325ull ^ n;
            for (std::size_t i = 0; i < n; ++i)
            {
                h = (h ^ static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(s[i].src))) * 0x100000001b3ull;
                h = (h ^ (static_cast<std::uint64_t>(s[i].version) << 32 ^ s[i].width ^ (std::uint64_t(s[i].height) << 16)))
                    * 0x100000001b3ull;
                h ^= h >> 29;
            }
            return h;
        }

        // The entry kept for exactly these sources while neither generation moved since, or null.
        const Entry* find(const Source* s, std::size_t n, std::uint64_t texGen, std::uint64_t bindEpoch) const
        {
            const auto it = mEntries.find(hashOf(s, n));
            if (it == mEntries.end())
                return nullptr;
            const Entry& e = it->second;
            if (e.texGen != texGen || e.bindEpoch != bindEpoch || e.sources.size() != n)
                return nullptr;
            for (std::size_t i = 0; i < n; ++i)
                if (!(e.sources[i] == s[i]))
                    return nullptr;
            return &e;
        }

        // Keeps `bindGroup` (and `notes`) for these sources at these generations; a hash collision
        // replaces the other set's entry.
        void keep(const Source* s, std::size_t n, std::uint64_t texGen, std::uint64_t bindEpoch, void* bindGroup,
            const std::vector<std::uint64_t>& notes)
        {
            if (mEntries.size() >= kMaxEntries)
                mEntries.clear();
            Entry& e = mEntries[hashOf(s, n)];
            e.sources.assign(s, s + n);
            e.notes = notes;
            e.bindGroup = bindGroup;
            e.texGen = texGen;
            e.bindEpoch = bindEpoch;
        }

        std::size_t size() const { return mEntries.size(); }

    private:
        std::unordered_map<std::uint64_t, Entry> mEntries;
    };

    // The bridge's token of one source (per GL program and uniform name): a new token whenever the
    // source object or its version (osg::Uniform::getModifiedCount) differs from what it last saw.
    // `Held` keeps the source alive while it is remembered (osg::ref_ptr<const osg::Uniform>): OSG
    // frees a light list's uniforms every few frames and allocates new ones of the same size with
    // the same modified count, so a raw address could come back as another uniform (ABA) and keep a
    // stale token; a held one cannot be freed, so a different object always has another address.
    template <class Held>
    struct SourceToken
    {
        Held held{};
        unsigned version = 0;
        std::uint64_t token = 0;

        template <class T>
        std::uint64_t of(T* source, unsigned sourceVersion)
        {
            if (!source)
                return 0;
            if (token == 0 || held.get() != source || version != sourceVersion)
            {
                held = source;
                version = sourceVersion;
                token = newValueToken();
            }
            return token;
        }
    };
}
