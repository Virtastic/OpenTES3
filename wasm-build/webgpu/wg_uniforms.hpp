// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-1023: a uniform block member's write, planned once per program (wgpu_scene.cpp bindResources).
// Pure C++17 on top of scene_logic (no webgpu.h, no OSG), compiled on the host by
// test/wg_uniforms_test.cpp (server/test/webgpu-logic.test.ts).
//
// Why. Every draw rebuilt each of its program's uniform blocks (objects: 1568 and 1344 bytes, each
// with a LightBuffer mat4[16] of 1 KiB) in a scratch copy of the program's mirror: the mirror copied
// in, every asked uniform packed one scalar at a time (packUniform: a layout switch and an integer
// check per scalar, 256 of them for the LightBuffer), the whole block compared with the mirror
// (emscripten's memcmp: 4 bytes a step) to decide whether the previous ring slice could be bound
// again, then copied into the ring and swapped in. Most of those bytes do not change from one draw
// to the next (the material, the light list and the frame's uniforms repeat along a state-sorted
// bin), and most members are plain float or int vectors and matrices whose block bytes ARE the
// source values.
//
// What changes. Each member gets a MemberLayout once (where it goes, how many bytes packUniform
// writes, and whether its bytes are the source values as they are); a draw writes a member straight
// into the mirror and says whether a byte changed:
//   - a tight member (float/vec2/vec3/vec4/mat4, or int/uint/ivecN from ints, not an array of
//     scalars or vec3s, with every element given): its bytes compared with the source (8 bytes a
//     step) and copied only when they differ;
//   - any other (mat3's padded columns, scalar arrays' 16-byte stride, bool, an int uniform given
//     floats, fewer values than elements): its extent of the mirror copied aside, packUniform* writes
//     it there, and the bytes go back only when they differ.
// The block's bytes after a draw are exactly what packing into a copy of the mirror gave (same
// function, same order), so the picture is the same; "no byte changed" is exactly the full-block
// comparison the old path made, so the previous slice is bound again in the same cases.

#pragma once

#include "scene_logic.hpp"

#include <cstddef>
#include <cstdint>
#include <cstring>

namespace omw::wg::uniforms
{
    using OmwWgpu::ReflectedUniform;
    using OmwWgpu::UType;

    // memcmp(a, b, n) == 0, 8 bytes a step (emscripten's memcmp compares 4 bytes a step at best).
    inline bool sameBytes(const void* a, const void* b, std::size_t n)
    {
        const unsigned char* p = static_cast<const unsigned char*>(a);
        const unsigned char* q = static_cast<const unsigned char*>(b);
        while (n >= 8)
        {
            std::uint64_t x, y;
            std::memcpy(&x, p, 8);
            std::memcpy(&y, q, 8);
            if (x != y)
                return false;
            p += 8;
            q += 8;
            n -= 8;
        }
        while (n--)
            if (*p++ != *q++)
                return false;
        return true;
    }

    struct MemberLayout
    {
        std::uint32_t offset = 0; // in the block (ReflectedUniform::offset)
        // The bytes packUniform* may write, from `offset`; 0 when it writes nothing (an invalid
        // type, or a write past the block: packUniform refuses it).
        std::uint32_t extent = 0;
        // The scalars a tight write takes (elements x scalars per element); 0: never tight.
        std::uint32_t tightScalars = 0;
        bool tightFloats = false; // a float source is copied as is (float types only)
        bool tightInts = false;   // an int source is copied as is (int/uint/ivecN, not bool)
    };

    inline bool floatType(UType t)
    {
        return t == UType::Float || t == UType::Vec2 || t == UType::Vec3 || t == UType::Vec4 || t == UType::Mat4;
    }
    inline bool intType(UType t)
    {
        return t == UType::Int || t == UType::IVec2 || t == UType::IVec3 || t == UType::IVec4 || t == UType::UInt;
    }

    inline MemberLayout memberLayout(const ReflectedUniform& u, std::uint32_t blockSize)
    {
        MemberLayout l;
        l.offset = u.offset;
        const OmwWgpu::Layout el = OmwWgpu::uniformLayout(u.type);
        const std::uint32_t per = OmwWgpu::scalarsPerElement(u.type);
        if (el.size == 0 || per == 0)
            return l;
        const std::uint32_t elements = u.arrayCount > 1 ? u.arrayCount : 1;
        const std::uint32_t stride = u.arrayCount ? OmwWgpu::uniformArrayStride(u.type) : 0;
        const std::uint64_t end = std::uint64_t(u.offset) + std::uint64_t(elements - 1) * stride + el.size;
        if (end > blockSize)
            return l; // packUniform refuses it: nothing is written
        l.extent = static_cast<std::uint32_t>(end - u.offset);
        // Tight: one element's bytes are its `per` scalars (4 bytes each, no padding), and the
        // elements follow each other with no gap (or there is one element).
        const bool tight = el.size == per * 4 && (elements == 1 || stride == el.size);
        if (tight && (floatType(u.type) || intType(u.type)))
        {
            l.tightScalars = per * elements;
            l.tightFloats = floatType(u.type);
            l.tightInts = intType(u.type);
        }
        return l;
    }

    namespace detail
    {
        // The packUniform* fallback: the member's extent of `block` copied to `scratch` (a buffer of
        // the block's size), packed there, and copied back only when a byte differs.
        template <class Src, class Pack>
        bool packed(const ReflectedUniform& u, const MemberLayout& l, const Src* v, std::size_t n,
            std::uint8_t* block, std::uint32_t blockSize, std::uint8_t* scratch, Pack pack)
        {
            std::memcpy(scratch + l.offset, block + l.offset, l.extent);
            if (!pack(u, v, n, scratch, blockSize))
                return false;
            if (sameBytes(scratch + l.offset, block + l.offset, l.extent))
                return false;
            std::memcpy(block + l.offset, scratch + l.offset, l.extent);
            return true;
        }

        inline bool copied(const MemberLayout& l, const void* v, std::uint8_t* block)
        {
            const std::size_t bytes = std::size_t(l.tightScalars) * 4;
            if (sameBytes(block + l.offset, v, bytes))
                return false;
            std::memcpy(block + l.offset, v, bytes);
            return true;
        }
    }

    // What packUniformFloats(u, v, n, block, blockSize) does to `block`; true when a byte of
    // `block` changed. `scratch` holds at least blockSize bytes (its contents do not matter).
    inline bool writeFloats(const ReflectedUniform& u, const MemberLayout& l, const float* v, std::size_t n,
        std::uint8_t* block, std::uint32_t blockSize, std::uint8_t* scratch)
    {
        if (l.extent == 0 || !v)
            return false;
        if (l.tightFloats && n >= l.tightScalars)
            return detail::copied(l, v, block);
        return detail::packed(u, l, v, n, block, blockSize, scratch, &OmwWgpu::packUniformFloats);
    }

    // The same for packUniformInts.
    inline bool writeInts(const ReflectedUniform& u, const MemberLayout& l, const std::int32_t* v, std::size_t n,
        std::uint8_t* block, std::uint32_t blockSize, std::uint8_t* scratch)
    {
        if (l.extent == 0 || !v)
            return false;
        if (l.tightInts && n >= l.tightScalars)
            return detail::copied(l, v, block);
        return detail::packed(u, l, v, n, block, blockSize, scratch, &OmwWgpu::packUniformInts);
    }

    // ---- OT3-1025: value tokens ----------------------------------------------------------------
    // A DrawInputs answer may carry a value token (wgpu_scene.hpp UniformValue::token, wg_perf.hpp
    // newValueToken): nonzero, it promises the values of every other answer with that token, and
    // tokens are never reused. A member whose last write came with the token of this answer already
    // holds its bytes: packUniform* overwrites a fixed set of bytes that depends only on the values
    // (and their count), so writing them again changes nothing, and the full-block comparison would
    // have said "no byte changed" for it. The scene skips such a member (no compare, no copy).
    inline bool sameToken(std::uint64_t last, std::uint64_t token)
    {
        return token != 0 && token == last;
    }

    // One answered member written into `block` (floats, else ints, else nothing, as before), and the
    // answer's token remembered for the next draw; true when a byte of `block` changed.
    inline bool writeAnswer(const ReflectedUniform& u, const MemberLayout& l, std::uint64_t& lastToken,
        const float* floats, const std::int32_t* ints, std::size_t n, std::uint64_t token, std::uint8_t* block,
        std::uint32_t blockSize, std::uint8_t* scratch)
    {
        bool changed = false;
        if (floats)
            changed = writeFloats(u, l, floats, n, block, blockSize, scratch);
        else if (ints)
            changed = writeInts(u, l, ints, n, block, blockSize, scratch);
        lastToken = token;
        return changed;
    }
}
