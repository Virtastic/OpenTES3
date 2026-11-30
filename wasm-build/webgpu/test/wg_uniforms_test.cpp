// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1023: wg_uniforms.hpp, a uniform block member written straight into the program's mirror.
// The contract: after writeFloats/writeInts the block holds exactly what the old path's
// "copy the mirror, packUniformFloats/Ints into the copy" left, and the returned flag is exactly
// "the copy differs from the mirror" (the old full-block memcmp), for every type, array size,
// offset, value count and source kind; plus the members of the real objects reflection (the
// LightBuffer mat4[16] is tight, mat3 and scalar arrays are not). A micro-benchmark of one
// Balmora-like objects draw's two blocks, old path against new, runs with `--bench`.
#include "../scene_logic.cpp"
#include "../wg_uniforms.hpp"
#include "check.hpp"

#include <chrono>
#include <cstring>
#include <random>
#include <string>
#include <type_traits>
#include <vector>

using namespace OmwWgpu;
namespace U = omw::wg::uniforms;

namespace
{
    std::mt19937 rng(1023);

    ReflectedUniform member(UType t, std::uint32_t offset, std::uint32_t arrayCount = 0)
    {
        ReflectedUniform u;
        u.name = "u";
        u.type = t;
        u.offset = offset;
        u.arrayCount = arrayCount;
        return u;
    }

    // The old path for one member: pack into a copy of the block; changed = the copy differs.
    // (bindResources packed only what an ask returned: never a null pointer.)
    template <class Src>
    bool oldWrite(const ReflectedUniform& u, const Src* v, std::size_t n, std::vector<std::uint8_t>& block)
    {
        if (!v)
            return false;
        std::vector<std::uint8_t> copy = block;
        if constexpr (std::is_same_v<Src, float>)
            packUniformFloats(u, v, n, copy.data(), static_cast<std::uint32_t>(copy.size()));
        else
            packUniformInts(u, v, n, copy.data(), static_cast<std::uint32_t>(copy.size()));
        const bool changed = std::memcmp(copy.data(), block.data(), block.size()) != 0;
        block.swap(copy);
        return changed;
    }

    template <class Src>
    bool newWrite(const ReflectedUniform& u, const Src* v, std::size_t n, std::vector<std::uint8_t>& block)
    {
        std::vector<std::uint8_t> scratch(block.size(), 0xCD); // contents must not matter
        const U::MemberLayout l = U::memberLayout(u, static_cast<std::uint32_t>(block.size()));
        if constexpr (std::is_same_v<Src, float>)
            return U::writeFloats(u, l, v, n, block.data(), static_cast<std::uint32_t>(block.size()), scratch.data());
        else
            return U::writeInts(u, l, v, n, block.data(), static_cast<std::uint32_t>(block.size()), scratch.data());
    }

    void testSameBytes()
    {
        std::vector<std::uint8_t> a(300), b;
        for (auto& x : a)
            x = static_cast<std::uint8_t>(rng());
        b = a;
        for (std::size_t n = 0; n <= a.size(); ++n)
            CHECK(U::sameBytes(a.data(), b.data(), n));
        for (std::size_t at = 0; at < 64; ++at)
            for (std::size_t n = at + 1; n <= 72; n += 7)
            {
                b = a;
                b[at] ^= 0x10;
                CHECK(!U::sameBytes(a.data(), b.data(), n));
                CHECK(U::sameBytes(a.data(), b.data(), at)); // the bytes before it are equal
                CHECK(U::sameBytes(a.data() + 1, b.data() + 1, at ? at - 1 : 0)); // unaligned
            }
    }

    void testLayouts()
    {
        // The objects.vert block (1568 bytes, the real WG5 reflection of 0419e21257202e70).
        const std::uint32_t size = 1568;
        const U::MemberLayout mv = U::memberLayout(member(UType::Mat4, 0), size);
        CHECK(mv.extent == 64 && mv.tightScalars == 16 && mv.tightFloats && !mv.tightInts);
        const U::MemberLayout nm = U::memberLayout(member(UType::Mat3, 64), size);
        CHECK(nm.extent == 48 && nm.tightScalars == 0); // padded columns: packUniform's path
        const U::MemberLayout lights = U::memberLayout(member(UType::Mat4, 432, 16), size);
        CHECK(lights.extent == 1024 && lights.tightScalars == 256 && lights.tightFloats);
        const U::MemberLayout count = U::memberLayout(member(UType::Int, 1456), size);
        CHECK(count.extent == 4 && count.tightScalars == 1 && count.tightInts && !count.tightFloats);
        const U::MemberLayout grid = U::memberLayout(member(UType::Vec3, 1552), size);
        CHECK(grid.extent == 12 && grid.tightScalars == 3 && grid.tightFloats);
        const U::MemberLayout res = U::memberLayout(member(UType::Vec2, 352), size);
        CHECK(res.extent == 8 && res.tightScalars == 2);
        // Arrays of scalars and of vec3 have a 16-byte stride: not tight.
        CHECK(U::memberLayout(member(UType::Float, 0, 4), 64).tightScalars == 0);
        CHECK(U::memberLayout(member(UType::Float, 0, 4), 64).extent == 52);
        CHECK(U::memberLayout(member(UType::Vec3, 0, 2), 64).tightScalars == 0);
        CHECK(U::memberLayout(member(UType::Vec4, 0, 3), 64).tightScalars == 12);
        // A one-element array is tight; bool never is (normalized to 0/1).
        CHECK(U::memberLayout(member(UType::Float, 0, 1), 16).tightScalars == 1);
        CHECK(U::memberLayout(member(UType::Bool, 0), 16).tightScalars == 0);
        CHECK(U::memberLayout(member(UType::Bool, 0), 16).extent == 4);
        // Past the block or an invalid type: nothing is written (packUniform refuses it).
        CHECK(U::memberLayout(member(UType::Mat4, 1520), size).extent == 0);
        CHECK(U::memberLayout(member(UType::Invalid, 0), size).extent == 0);
    }

    // Random members, blocks and values: the new write equals the old one byte for byte, and its
    // flag equals the old full-block comparison.
    void testEquivalence()
    {
        const UType types[] = { UType::Float, UType::Vec2, UType::Vec3, UType::Vec4, UType::Int, UType::IVec2,
            UType::IVec3, UType::IVec4, UType::UInt, UType::Bool, UType::Mat3, UType::Mat4, UType::Invalid };
        int changedSeen = 0, unchangedSeen = 0;
        for (int round = 0; round < 40000; ++round)
        {
            const UType t = types[rng() % std::size(types)];
            const std::uint32_t arrayCount = rng() % 3 == 0 ? rng() % 5 : 0;
            const std::uint32_t offset = (rng() % 24) * 4;
            const std::uint32_t blockSize = 16 * (1 + rng() % 24);
            const ReflectedUniform u = member(t, offset, arrayCount);
            std::vector<std::uint8_t> oldBlock(blockSize), newBlock;
            for (auto& x : oldBlock)
                x = static_cast<std::uint8_t>(rng() % 4 == 0 ? rng() : 0);
            newBlock = oldBlock;
            const std::size_t n = rng() % 80;
            const bool floats = rng() % 2 == 0;
            std::vector<float> f(n);
            std::vector<std::int32_t> i(n);
            for (std::size_t k = 0; k < n; ++k)
            {
                // small ranges, so the same value comes back often (unchanged writes)
                f[k] = static_cast<float>(static_cast<int>(rng() % 3) - 1);
                i[k] = static_cast<std::int32_t>(rng() % 3) - 1;
            }
            // Write twice: the second time the bytes are already there (unchanged), unless the
            // values move.
            for (int pass = 0; pass < 2; ++pass)
            {
                if (pass == 1 && rng() % 2)
                    for (std::size_t k = 0; k < n; ++k)
                        f[k] += 1.f, i[k] += 1;
                const bool a = floats ? oldWrite(u, f.data(), n, oldBlock) : oldWrite(u, i.data(), n, oldBlock);
                const bool b = floats ? newWrite(u, f.data(), n, newBlock) : newWrite(u, i.data(), n, newBlock);
                CHECK(a == b);
                CHECK(oldBlock == newBlock);
                (a ? changedSeen : unchangedSeen)++;
            }
        }
        CHECK(changedSeen > 1000 && unchangedSeen > 1000);
        // Null values write nothing (bindResources only writes what an ask returned).
        std::vector<std::uint8_t> block(64, 7);
        const ReflectedUniform v4 = member(UType::Vec4, 0);
        CHECK(!U::writeFloats(v4, U::memberLayout(v4, 64), nullptr, 4, block.data(), 64, block.data()));
        CHECK(block == std::vector<std::uint8_t>(64, 7));
    }

    // A whole draw's block through both paths: the old bindResources step (scratch = mirror, pack
    // each member, memcmp the block, copy back) and the new one; same bytes, same verdict.
    struct Member
    {
        ReflectedUniform u;
        std::vector<float> f;
        std::vector<std::int32_t> i;
    };
    std::vector<Member> objectsVertexBlock()
    {
        std::vector<Member> m;
        auto add = [&](UType t, std::uint32_t off, std::uint32_t arr = 0) {
            Member x;
            x.u = member(t, off, arr);
            const std::uint32_t scalars = scalarsPerElement(t) * std::max(1u, arr);
            if (t == UType::Int)
                x.i.assign(scalars, 1);
            else
                x.f.assign(scalars, 0.5f);
            m.push_back(x);
        };
        add(UType::Mat4, 0);     // osg_ModelViewMatrix
        add(UType::Mat3, 64);    // osg_NormalMatrix
        for (std::uint32_t off : { 112u, 128u, 144u, 160u })
            add(UType::Vec4, off); // osg_FrontMaterial_*
        add(UType::Float, 176);  // shininess
        add(UType::Int, 272);    // colorMode
        add(UType::Vec2, 352);   // screenRes
        add(UType::Mat4, 368);   // projectionMatrix
        add(UType::Mat4, 432, 16); // LightBuffer
        add(UType::Int, 1456);   // PointLightCount
        for (std::uint32_t off : { 1472u, 1488u, 1504u, 1520u })
            add(UType::Vec4, off); // sun_*
        add(UType::Float, 1540); // near
        return m;
    }

    bool oldBlockStep(const std::vector<Member>& ms, std::vector<std::uint8_t>& last, std::vector<std::uint8_t>& scratch)
    {
        scratch.assign(last.begin(), last.end());
        for (const Member& m : ms)
        {
            if (!m.f.empty())
                packUniformFloats(m.u, m.f.data(), m.f.size(), scratch.data(), static_cast<std::uint32_t>(scratch.size()));
            else
                packUniformInts(m.u, m.i.data(), m.i.size(), scratch.data(), static_cast<std::uint32_t>(scratch.size()));
        }
        const bool same = std::memcmp(scratch.data(), last.data(), last.size()) == 0;
        if (!same)
            last.swap(scratch);
        return !same;
    }

    bool newBlockStep(const std::vector<Member>& ms, const std::vector<U::MemberLayout>& ls, std::vector<std::uint8_t>& last,
        std::vector<std::uint8_t>& scratch)
    {
        bool changed = false;
        const std::uint32_t size = static_cast<std::uint32_t>(last.size());
        for (std::size_t k = 0; k < ms.size(); ++k)
        {
            const Member& m = ms[k];
            if (!m.f.empty())
                changed |= U::writeFloats(m.u, ls[k], m.f.data(), m.f.size(), last.data(), size, scratch.data());
            else
                changed |= U::writeInts(m.u, ls[k], m.i.data(), m.i.size(), last.data(), size, scratch.data());
        }
        return changed;
    }

    void testDrawBlocks(bool bench)
    {
        std::vector<Member> ms = objectsVertexBlock();
        std::vector<U::MemberLayout> ls;
        for (const Member& m : ms)
            ls.push_back(U::memberLayout(m.u, 1568));
        std::vector<std::uint8_t> lastOld(1568, 0), lastNew(1568, 0), scratch(1568);
        // 40 light lists, the model-view moving every draw (as walking), materials in runs.
        std::vector<std::vector<float>> lightLists(40, std::vector<float>(256));
        for (auto& l : lightLists)
            for (float& x : l)
                x = static_cast<float>(rng() % 1000) / 7.f;
        const int draws = bench ? 1477 * 400 : 1477 * 4;
        int changed = 0;
        auto step = [&](int d) {
            ms[0].f[12] = static_cast<float>(d); // the model-view's translation
            ms[11].f = lightLists[(d * 7 / 3) % lightLists.size()];
            ms[2].f[0] = static_cast<float>((d / 4) % 30); // a material run of ~4 draws
        };
        for (int d = 0; d < 1477 * 4; ++d)
        {
            step(d);
            const bool a = oldBlockStep(ms, lastOld, scratch);
            const bool b = newBlockStep(ms, ls, lastNew, scratch);
            CHECK(a == b);
            CHECK(lastOld == lastNew);
            changed += b;
        }
        CHECK(changed > 0);
        if (!bench)
            return;
        using Clock = std::chrono::steady_clock;
        volatile int sink = 0;
        const auto t0 = Clock::now();
        for (int d = 0; d < draws; ++d)
        {
            step(d);
            sink = sink + oldBlockStep(ms, lastOld, scratch);
        }
        const auto t1 = Clock::now();
        for (int d = 0; d < draws; ++d)
        {
            step(d);
            sink = sink + newBlockStep(ms, ls, lastNew, scratch);
        }
        const auto t2 = Clock::now();
        const double oldNs = std::chrono::duration<double, std::nano>(t1 - t0).count() / draws;
        const double newNs = std::chrono::duration<double, std::nano>(t2 - t1).count() / draws;
        std::printf("objects vertex block (1568 bytes, 17 members, LightBuffer mat4[16]): old %.0f ns, new %.0f ns a draw\n",
            oldNs, newNs);
    }
}

namespace
{
    // OT3-1025: value tokens. A member skipped because its answer carries the token of its last write
    // leaves the block exactly as writing the values again would, and the block's "changed" verdict
    // (any member changed a byte) is the old path's. Answers come from a pool of value sets: each set
    // keeps one token for life (as the bridge's per-source token), a few answer with no token (0:
    // always written), and the same values sometimes come back under a new token (a re-applied
    // uniform), which must be written (and compare equal).
    void testTokens()
    {
        CHECK(!U::sameToken(0, 0));
        CHECK(!U::sameToken(5, 0));
        CHECK(!U::sameToken(0, 5));
        CHECK(U::sameToken(5, 5));
        const UType types[] = { UType::Float, UType::Vec2, UType::Vec3, UType::Vec4, UType::Int, UType::IVec4,
            UType::Bool, UType::Mat3, UType::Mat4 };
        std::uint64_t nextToken = 0;
        int skipped = 0, written = 0, changedBlocks = 0, sameBlocks = 0;
        for (int round = 0; round < 300; ++round)
        {
            // A block of 1..6 members at increasing offsets.
            std::vector<ReflectedUniform> members;
            std::uint32_t at = 0;
            const int count = 1 + static_cast<int>(rng() % 6);
            for (int m = 0; m < count; ++m)
            {
                const UType t = types[rng() % std::size(types)];
                const std::uint32_t arrayCount = rng() % 4 == 0 ? 1 + rng() % 3 : 0;
                members.push_back(member(t, at, arrayCount));
                at += 64 * (arrayCount ? arrayCount : 1);
            }
            const std::uint32_t blockSize = at;
            struct ValueSet
            {
                std::vector<float> f;
                std::vector<std::int32_t> i;
                bool floats = true;
                std::uint64_t token = 0;
            };
            // Per member, a pool of four value sets (the material, light lists, ...).
            std::vector<std::vector<ValueSet>> pools(members.size());
            for (auto& pool : pools)
                for (int k = 0; k < 4; ++k)
                {
                    ValueSet v;
                    const std::size_t n = rng() % 70;
                    v.floats = rng() % 3 != 0;
                    for (std::size_t e = 0; e < n; ++e)
                    {
                        v.f.push_back(static_cast<float>(static_cast<int>(rng() % 3) - 1));
                        v.i.push_back(static_cast<std::int32_t>(rng() % 3) - 1);
                    }
                    v.token = rng() % 5 == 0 ? 0 : ++nextToken;
                    pool.push_back(v);
                }
            std::vector<std::uint8_t> oldBlock(blockSize, 0), newBlock(blockSize, 0), scratch(blockSize, 0xCD);
            std::vector<std::uint64_t> lastToken(members.size(), 0);
            for (int draw = 0; draw < 60; ++draw)
            {
                bool oldChanged = false, newChanged = false;
                for (std::size_t m = 0; m < members.size(); ++m)
                {
                    if (rng() % 7 == 0)
                        continue; // not answered this draw (a miss): both keep the mirror
                    ValueSet& v = pools[m][rng() % pools[m].size()];
                    if (rng() % 25 == 0 && v.token)
                        v.token = ++nextToken; // the same values under a new token
                    const std::size_t n = v.f.size();
                    const ReflectedUniform& u = members[m];
                    oldChanged |= v.floats ? oldWrite(u, n ? v.f.data() : nullptr, n, oldBlock)
                                           : oldWrite(u, n ? v.i.data() : nullptr, n, oldBlock);
                    if (U::sameToken(lastToken[m], v.token))
                    {
                        ++skipped;
                        continue;
                    }
                    ++written;
                    const U::MemberLayout l = U::memberLayout(u, blockSize);
                    newChanged |= U::writeAnswer(u, l, lastToken[m], v.floats && n ? v.f.data() : nullptr,
                        !v.floats && n ? v.i.data() : nullptr, n, v.token, newBlock.data(), blockSize, scratch.data());
                    CHECK(lastToken[m] == v.token);
                }
                CHECK(oldBlock == newBlock);
                CHECK(oldChanged == newChanged);
                (oldChanged ? changedBlocks : sameBlocks)++;
            }
        }
        CHECK(skipped > 1000 && written > 1000 && changedBlocks > 1000 && sameBlocks > 1000);
    }
}

int main(int argc, char** argv)
{
    const bool bench = argc > 1 && std::strcmp(argv[1], "--bench") == 0;
    testSameBytes();
    testLayouts();
    testEquivalence();
    testDrawBlocks(bench);
    testTokens();
    return CHECK_DONE();
}
