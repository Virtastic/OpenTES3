// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-248 (WG6): pure logic of the WebGPU scene path. See scene_logic.hpp.

#include "scene_logic.hpp"

#include <algorithm>
#include <charconv>
#include <cmath>
#include <cstring>
#include <map>
#include <set>
#include <sstream>

namespace OmwWgpu
{
    // ---- hashing ------------------------------------------------------------------------------
    std::uint64_t fnv1a64(const void* data, std::size_t size, std::uint64_t seed)
    {
        const auto* p = static_cast<const std::uint8_t*>(data);
        std::uint64_t h = seed;
        for (std::size_t i = 0; i < size; ++i)
        {
            h ^= p[i];
            h *= 0x100000001b3ull;
        }
        return h;
    }

    std::string hex16(std::uint64_t v)
    {
        static const char* const digits = "0123456789abcdef";
        std::string s(16, '0');
        for (int i = 15; i >= 0; --i, v >>= 4)
            s[static_cast<std::size_t>(i)] = digits[v & 0xF];
        return s;
    }

    std::string sha256Hex(std::string_view data)
    {
        static const std::uint32_t k[64] = { 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
            0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
            0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
            0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
            0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb,
            0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624,
            0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
            0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb,
            0xbef9a3f7, 0xc67178f2 };
        std::uint32_t h[8] = { 0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
            0x5be0cd19 };
        auto rotr = [](std::uint32_t x, int n) { return (x >> n) | (x << (32 - n)); };
        std::string msg(data);
        const std::uint64_t bits = static_cast<std::uint64_t>(data.size()) * 8;
        msg.push_back(static_cast<char>(0x80));
        while (msg.size() % 64 != 56)
            msg.push_back('\0');
        for (int i = 7; i >= 0; --i)
            msg.push_back(static_cast<char>((bits >> (8 * i)) & 0xFF));
        for (std::size_t chunk = 0; chunk < msg.size(); chunk += 64)
        {
            std::uint32_t w[64];
            for (int i = 0; i < 16; ++i)
            {
                const auto* p = reinterpret_cast<const std::uint8_t*>(msg.data() + chunk + 4 * i);
                w[i] = (static_cast<std::uint32_t>(p[0]) << 24) | (static_cast<std::uint32_t>(p[1]) << 16)
                    | (static_cast<std::uint32_t>(p[2]) << 8) | p[3];
            }
            for (int i = 16; i < 64; ++i)
            {
                const std::uint32_t s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3);
                const std::uint32_t s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10);
                w[i] = w[i - 16] + s0 + w[i - 7] + s1;
            }
            std::uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
            for (int i = 0; i < 64; ++i)
            {
                const std::uint32_t S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
                const std::uint32_t ch = (e & f) ^ (~e & g);
                const std::uint32_t t1 = hh + S1 + ch + k[i] + w[i];
                const std::uint32_t S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
                const std::uint32_t mj = (a & b) ^ (a & c) ^ (b & c);
                const std::uint32_t t2 = S0 + mj;
                hh = g;
                g = f;
                f = e;
                e = d + t1;
                d = c;
                c = b;
                b = a;
                a = t1 + t2;
            }
            h[0] += a;
            h[1] += b;
            h[2] += c;
            h[3] += d;
            h[4] += e;
            h[5] += f;
            h[6] += g;
            h[7] += hh;
        }
        std::string out;
        for (std::uint32_t v : h)
            out += hex16(v).substr(8);
        return out;
    }

    // ---- primitives ---------------------------------------------------------------------------
    Topology topologyFor(std::uint32_t mode)
    {
        switch (mode)
        {
            case Gl::POINTS:
                return Topology::PointList;
            case Gl::LINES:
            case Gl::LINE_LOOP:
                return Topology::LineList;
            case Gl::LINE_STRIP:
                return Topology::LineStrip;
            case Gl::TRIANGLES:
            case Gl::TRIANGLE_FAN:
            case Gl::POLYGON:
            case Gl::QUADS:
            case Gl::QUAD_STRIP:
                return Topology::TriangleList;
            case Gl::TRIANGLE_STRIP:
                return Topology::TriangleStrip;
            default:
                return Topology::Unsupported;
        }
    }

    bool needsIndexConversion(std::uint32_t mode)
    {
        return mode == Gl::LINE_LOOP || mode == Gl::TRIANGLE_FAN || mode == Gl::POLYGON || mode == Gl::QUADS
            || mode == Gl::QUAD_STRIP;
    }

    void convertIndices(std::uint32_t mode, const std::uint32_t* in, std::uint32_t first, std::uint32_t count,
        std::vector<std::uint32_t>& out)
    {
        auto v = [&](std::uint32_t i) { return in ? in[i] : first + i; };
        switch (mode)
        {
            case Gl::LINE_LOOP:
                if (count < 2)
                    return;
                for (std::uint32_t i = 0; i + 1 < count; ++i)
                    out.insert(out.end(), { v(i), v(i + 1) });
                if (count > 2)
                    out.insert(out.end(), { v(count - 1), v(0) });
                return;
            case Gl::TRIANGLE_FAN:
            case Gl::POLYGON:
                for (std::uint32_t i = 1; i + 1 < count; ++i)
                    out.insert(out.end(), { v(0), v(i), v(i + 1) });
                return;
            case Gl::QUADS:
                for (std::uint32_t q = 0; q + 3 < count; q += 4)
                    out.insert(out.end(), { v(q), v(q + 1), v(q + 2), v(q), v(q + 2), v(q + 3) });
                return;
            case Gl::QUAD_STRIP:
                // GL quad i is vertices 2i, 2i+1, 2i+3, 2i+2 (spec 10.1.13).
                for (std::uint32_t i = 0; i + 3 < count; i += 2)
                    out.insert(out.end(), { v(i), v(i + 1), v(i + 3), v(i), v(i + 3), v(i + 2) });
                return;
            default:
                for (std::uint32_t i = 0; i < count; ++i)
                    out.push_back(v(i));
                return;
        }
    }

    IndexFormat indexFormatFor(std::uint32_t maxIndex)
    {
        // 0xFFFF is the strip restart value for uint16; keep it out of real indices.
        return maxIndex < 0xFFFF ? IndexFormat::Uint16 : IndexFormat::Uint32;
    }

    // ---- vertex formats -----------------------------------------------------------------------
    VertexFormatPlan vertexFormatFor(std::uint32_t type, std::uint32_t n, bool normalized)
    {
        VertexFormatPlan p;
        p.components = n;
        if (n < 1 || n > 4)
            return p;
        auto widen = [&]() {
            p.format = n == 1 ? VertexFormat::Float32
                : n == 2      ? VertexFormat::Float32x2
                : n == 3      ? VertexFormat::Float32x3
                              : VertexFormat::Float32x4;
            p.widenToFloat = true;
            p.byteSize = 4 * n;
            return p;
        };
        auto pick2or4 = [&](VertexFormat f2, VertexFormat f4, std::uint32_t bytesPer) {
            if (n == 2 || n == 4)
            {
                p.format = n == 2 ? f2 : f4;
                p.byteSize = bytesPer * n;
                return p;
            }
            return widen();
        };
        switch (type)
        {
            case Gl::FLOAT:
                p.format = n == 1 ? VertexFormat::Float32
                    : n == 2      ? VertexFormat::Float32x2
                    : n == 3      ? VertexFormat::Float32x3
                                  : VertexFormat::Float32x4;
                p.byteSize = 4 * n;
                return p;
            case Gl::HALF_FLOAT:
                return pick2or4(VertexFormat::Float16x2, VertexFormat::Float16x4, 2);
            // glVertexAttribPointer (not IPointer, which OSG uses unless the array preserves its
            // type) hands a float shader input a converted integer: only normalised integer
            // formats keep their storage on WebGPU; the rest widen to float like GL does.
            case Gl::UNSIGNED_BYTE:
                return normalized ? pick2or4(VertexFormat::Unorm8x2, VertexFormat::Unorm8x4, 1) : widen();
            case Gl::BYTE:
                return normalized ? pick2or4(VertexFormat::Snorm8x2, VertexFormat::Snorm8x4, 1) : widen();
            case Gl::UNSIGNED_SHORT:
                return normalized ? pick2or4(VertexFormat::Unorm16x2, VertexFormat::Unorm16x4, 2) : widen();
            case Gl::SHORT:
                return normalized ? pick2or4(VertexFormat::Snorm16x2, VertexFormat::Snorm16x4, 2) : widen();
            case Gl::UNSIGNED_INT:
            case Gl::INT:
            case Gl::DOUBLE:
                return widen();
            default:
                return p;
        }
    }

    bool widenToFloat(std::uint32_t type, std::uint32_t n, bool normalized, const void* src, std::size_t count,
        float* dst)
    {
        const std::size_t total = count * n;
        auto run = [&](auto tag, float scale) {
            using T = decltype(tag);
            const T* s = static_cast<const T*>(src);
            for (std::size_t i = 0; i < total; ++i)
            {
                float f = static_cast<float>(s[i]);
                if (normalized)
                    f = std::max(f * scale, -1.f); // signed: max(c / MAX, -1), GL 4.6 eq 2.2
                dst[i] = f;
            }
            return true;
        };
        switch (type)
        {
            case Gl::FLOAT:
                std::memcpy(dst, src, total * sizeof(float));
                return true;
            case Gl::DOUBLE:
                return run(double{}, 1.f);
            case Gl::UNSIGNED_BYTE:
                return run(std::uint8_t{}, 1.f / 255.f);
            case Gl::BYTE:
                return run(std::int8_t{}, 1.f / 127.f);
            case Gl::UNSIGNED_SHORT:
                return run(std::uint16_t{}, 1.f / 65535.f);
            case Gl::SHORT:
                return run(std::int16_t{}, 1.f / 32767.f);
            case Gl::UNSIGNED_INT:
                return run(std::uint32_t{}, 1.f / 4294967295.f);
            case Gl::INT:
                return run(std::int32_t{}, 1.f / 2147483647.f);
            default:
                return false;
        }
    }

    // ---- fixed-function state -----------------------------------------------------------------
    BlendFactor blendFactorFor(std::uint32_t f)
    {
        switch (f)
        {
            case Gl::ZERO:
                return BlendFactor::Zero;
            case Gl::ONE:
                return BlendFactor::One;
            case Gl::SRC_COLOR:
                return BlendFactor::Src;
            case Gl::ONE_MINUS_SRC_COLOR:
                return BlendFactor::OneMinusSrc;
            case Gl::SRC_ALPHA:
                return BlendFactor::SrcAlpha;
            case Gl::ONE_MINUS_SRC_ALPHA:
                return BlendFactor::OneMinusSrcAlpha;
            case Gl::DST_COLOR:
                return BlendFactor::Dst;
            case Gl::ONE_MINUS_DST_COLOR:
                return BlendFactor::OneMinusDst;
            case Gl::DST_ALPHA:
                return BlendFactor::DstAlpha;
            case Gl::ONE_MINUS_DST_ALPHA:
                return BlendFactor::OneMinusDstAlpha;
            case Gl::SRC_ALPHA_SATURATE:
                return BlendFactor::SrcAlphaSaturated;
            // WebGPU has one blend constant (setBlendConstant); CONSTANT_ALPHA reads its alpha
            // only in GL. OpenMW sets no blend colour, so both read the same default.
            case Gl::CONSTANT_COLOR:
            case Gl::CONSTANT_ALPHA:
                return BlendFactor::Constant;
            case Gl::ONE_MINUS_CONSTANT_COLOR:
            case Gl::ONE_MINUS_CONSTANT_ALPHA:
                return BlendFactor::OneMinusConstant;
            default:
                return BlendFactor::One;
        }
    }

    BlendOp blendOpFor(std::uint32_t e)
    {
        switch (e)
        {
            case Gl::FUNC_SUBTRACT:
                return BlendOp::Subtract;
            case Gl::FUNC_REVERSE_SUBTRACT:
                return BlendOp::ReverseSubtract;
            case Gl::MIN:
                return BlendOp::Min;
            case Gl::MAX:
                return BlendOp::Max;
            default:
                return BlendOp::Add;
        }
    }

    CompareFunc compareFor(std::uint32_t f)
    {
        switch (f)
        {
            case Gl::NEVER:
                return CompareFunc::Never;
            case Gl::LESS:
                return CompareFunc::Less;
            case Gl::EQUAL:
                return CompareFunc::Equal;
            case Gl::LEQUAL:
                return CompareFunc::LessEqual;
            case Gl::GREATER:
                return CompareFunc::Greater;
            case Gl::NOTEQUAL:
                return CompareFunc::NotEqual;
            case Gl::GEQUAL:
                return CompareFunc::GreaterEqual;
            default:
                return CompareFunc::Always;
        }
    }

    std::uint32_t appliedDepthFunction(std::uint32_t f, bool autoDepthReversed)
    {
        if (!autoDepthReversed)
            return f;
        switch (f)
        {
            case Gl::LESS:
                return Gl::GREATER;
            case Gl::LEQUAL:
                return Gl::GEQUAL;
            case Gl::GREATER:
                return Gl::LESS;
            case Gl::GEQUAL:
                return Gl::LEQUAL;
            default:
                return f;
        }
    }

    CompareFunc mirrorCompare(CompareFunc c)
    {
        switch (c)
        {
            case CompareFunc::Less:
                return CompareFunc::Greater;
            case CompareFunc::LessEqual:
                return CompareFunc::GreaterEqual;
            case CompareFunc::Greater:
                return CompareFunc::Less;
            case CompareFunc::GreaterEqual:
                return CompareFunc::LessEqual;
            default:
                return c; // Never, Equal, NotEqual, Always read the same both ways
        }
    }

    void flipClipY(float m[16])
    {
        // GL layout: element (row r, column c) at m[c * 4 + r]; clip y is row 1.
        for (int c = 0; c < 4; ++c)
            m[c * 4 + 1] = -m[c * 4 + 1];
    }

    PipelineState derivePipelineState(
        const GlDrawState& gl, Topology topology, bool hasDepth, const PassConvention& convention)
    {
        PipelineState s;
        s.blend = gl.blend;
        if (gl.blend)
        {
            auto comp = [](std::uint32_t eq, std::uint32_t src, std::uint32_t dst) {
                BlendComponent c;
                c.op = blendOpFor(eq);
                const bool minMax = c.op == BlendOp::Min || c.op == BlendOp::Max;
                c.src = minMax ? BlendFactor::One : blendFactorFor(src);
                c.dst = minMax ? BlendFactor::One : blendFactorFor(dst);
                return c;
            };
            s.color = comp(gl.eqRGB, gl.srcRGB, gl.dstRGB);
            s.alpha = comp(gl.eqAlpha, gl.srcAlpha, gl.dstAlpha);
        }
        s.writeMask = static_cast<std::uint8_t>((gl.colorMask[0] ? 1 : 0) | (gl.colorMask[1] ? 2 : 0)
            | (gl.colorMask[2] ? 4 : 0) | (gl.colorMask[3] ? 8 : 0));

        if (!hasDepth || !gl.depthTest)
        {
            // GL: with the depth test off, the depth buffer is not written either.
            s.depthWrite = false;
            s.depthCompare = CompareFunc::Always;
        }
        else
        {
            s.depthWrite = gl.depthWrite;
            s.depthCompare = compareFor(gl.depthFunc);
        }

        const bool triangles = topology == Topology::TriangleList || topology == Topology::TriangleStrip;
        if (gl.polygonOffset && hasDepth && triangles)
        {
            // glPolygonOffset(factor, units): o = factor * DZ + r * units; WebGPU's depthBias is
            // in units of r and depthBiasSlopeScale multiplies the slope, the same model.
            s.depthBias = static_cast<std::int32_t>(std::lround(gl.offsetUnits));
            s.depthBiasSlopeScale = gl.offsetFactor;
        }

        if (gl.cull && triangles)
        {
            if (gl.cullFace == Gl::FRONT)
                s.cull = CullMode::Front;
            else if (gl.cullFace == Gl::BACK)
                s.cull = CullMode::Back;
            else if (gl.cullFace == Gl::FRONT_AND_BACK)
                s.drawsNothing = true;
        }
        s.frontFace = (gl.frontFace == Gl::CW) != convention.flipY ? FrontFace::CW : FrontFace::CCW;
        s.alphaToCoverage = gl.alphaToCoverage;
        if (convention.reversedZ)
        {
            s.depthCompare = mirrorCompare(s.depthCompare);
            // Depth now decreases with distance: a bias that pulled towards the viewer must too.
            s.depthBias = -s.depthBias;
            s.depthBiasSlopeScale = -s.depthBiasSlopeScale;
        }
        return s;
    }

    // ---- textures -----------------------------------------------------------------------------
    BlockInfo blockInfo(TexFormat f)
    {
        switch (f)
        {
            case TexFormat::R8Unorm:
                return { 1, 1, 1 };
            case TexFormat::RG8Unorm:
            case TexFormat::R16Float:
            case TexFormat::Depth16Unorm:
                return { 1, 1, 2 };
            case TexFormat::RGBA8Unorm:
            case TexFormat::RGBA8UnormSrgb:
            case TexFormat::BGRA8Unorm:
            case TexFormat::BGRA8UnormSrgb:
            case TexFormat::RG16Float:
            case TexFormat::R32Float:
            case TexFormat::RG11B10Ufloat:
            case TexFormat::Depth24Plus:
            case TexFormat::Depth24PlusStencil8:
            case TexFormat::Depth32Float:
                return { 1, 1, 4 };
            case TexFormat::RGBA16Float:
            case TexFormat::Depth32FloatStencil8:
                return { 1, 1, 8 };
            case TexFormat::RGBA32Float:
                return { 1, 1, 16 };
            case TexFormat::BC1RGBAUnorm:
            case TexFormat::BC1RGBAUnormSrgb:
                return { 4, 4, 8 };
            case TexFormat::BC2RGBAUnorm:
            case TexFormat::BC2RGBAUnormSrgb:
            case TexFormat::BC3RGBAUnorm:
            case TexFormat::BC3RGBAUnormSrgb:
                return { 4, 4, 16 };
            default:
                return { 1, 1, 0 };
        }
    }

    bool isCompressed(TexFormat f)
    {
        return blockInfo(f).width == 4;
    }

    bool isDepth(TexFormat f)
    {
        return f == TexFormat::Depth16Unorm || f == TexFormat::Depth24Plus || f == TexFormat::Depth24PlusStencil8
            || f == TexFormat::Depth32Float || f == TexFormat::Depth32FloatStencil8;
    }

    bool hasStencil(TexFormat f)
    {
        return f == TexFormat::Depth24PlusStencil8 || f == TexFormat::Depth32FloatStencil8;
    }

    bool sampleTypeAccepts(TextureSample declared, TexFormat f)
    {
        if (f == TexFormat::Undefined)
            return true;
        if (isDepth(f))
            return declared == TextureSample::Depth || declared == TextureSample::UnfilterableFloat;
        return declared == TextureSample::Float || declared == TextureSample::UnfilterableFloat;
    }

    bool glReadsIncompleteDepth(TextureSample declared, TexFormat f, std::uint32_t shadowCompare, const SamplerDesc& s)
    {
        if (declared == TextureSample::Depth || !isDepth(f) || shadowCompare != 0)
            return false;
        // samplerFor: NEAREST -> min Nearest, no mips; NEAREST_MIPMAP_NEAREST -> min and mip Nearest.
        const bool nearestMin = s.min == FilterMode::Nearest && (!s.mipmapped || s.mip == FilterMode::Nearest);
        return !(s.mag == FilterMode::Nearest && nearestMin);
    }

    const char* sampleTypeName(TextureSample s)
    {
        switch (s)
        {
            case TextureSample::Float:
                return "float";
            case TextureSample::UnfilterableFloat:
                return "unfilterable";
            case TextureSample::Depth:
                return "depth";
            case TextureSample::Uint:
                return "uint";
            case TextureSample::Sint:
                return "sint";
        }
        return "?";
    }

    TexFormat sampledViewFormat(TexFormat f)
    {
        switch (f)
        {
            case TexFormat::Depth24PlusStencil8:
                return TexFormat::Depth24Plus;
            case TexFormat::Depth32FloatStencil8:
                return TexFormat::Depth32Float;
            default:
                return f;
        }
    }

    const char* formatName(TexFormat f)
    {
        switch (f)
        {
            case TexFormat::R8Unorm:
                return "r8unorm";
            case TexFormat::RG8Unorm:
                return "rg8unorm";
            case TexFormat::RGBA8Unorm:
                return "rgba8unorm";
            case TexFormat::RGBA8UnormSrgb:
                return "rgba8unorm-srgb";
            case TexFormat::BGRA8Unorm:
                return "bgra8unorm";
            case TexFormat::BGRA8UnormSrgb:
                return "bgra8unorm-srgb";
            case TexFormat::R16Float:
                return "r16float";
            case TexFormat::RG16Float:
                return "rg16float";
            case TexFormat::RGBA16Float:
                return "rgba16float";
            case TexFormat::R32Float:
                return "r32float";
            case TexFormat::RGBA32Float:
                return "rgba32float";
            case TexFormat::RG11B10Ufloat:
                return "rg11b10ufloat";
            case TexFormat::BC1RGBAUnorm:
                return "bc1-rgba-unorm";
            case TexFormat::BC1RGBAUnormSrgb:
                return "bc1-rgba-unorm-srgb";
            case TexFormat::BC2RGBAUnorm:
                return "bc2-rgba-unorm";
            case TexFormat::BC2RGBAUnormSrgb:
                return "bc2-rgba-unorm-srgb";
            case TexFormat::BC3RGBAUnorm:
                return "bc3-rgba-unorm";
            case TexFormat::BC3RGBAUnormSrgb:
                return "bc3-rgba-unorm-srgb";
            case TexFormat::Depth16Unorm:
                return "depth16unorm";
            case TexFormat::Depth24Plus:
                return "depth24plus";
            case TexFormat::Depth24PlusStencil8:
                return "depth24plus-stencil8";
            case TexFormat::Depth32Float:
                return "depth32float";
            case TexFormat::Depth32FloatStencil8:
                return "depth32float-stencil8";
            default:
                return "undefined";
        }
    }

    bool isRgbDxt1(std::uint32_t f)
    {
        return f == Gl::COMPRESSED_RGB_S3TC_DXT1 || f == Gl::COMPRESSED_SRGB_S3TC_DXT1;
    }

    bool glFormatSamplesOpaqueAlpha(std::uint32_t f)
    {
        switch (f)
        {
            case 1: // legacy component counts (glTexImage2D internalformat 1 / 3)
            case 3:
            case Gl::RGB:
            case Gl::BGR:
            case Gl::RED:
            case Gl::RG:
            case Gl::LUMINANCE:
            case Gl::LUMINANCE4:
            case Gl::LUMINANCE8:
            case Gl::LUMINANCE12:
            case Gl::LUMINANCE16:
            case Gl::R3_G3_B2:
            case Gl::RGB4:
            case Gl::RGB5:
            case Gl::RGB8:
            case Gl::RGB10:
            case Gl::RGB12:
            case Gl::RGB16:
            case Gl::RGB565:
            case Gl::RGB8_SNORM:
            case Gl::SRGB:
            case Gl::SRGB8:
            case Gl::RGB16F:
            case Gl::RGB32F:
            case Gl::R11F_G11F_B10F:
            case Gl::RGB9_E5:
            case Gl::R8:
            case Gl::RG8:
            case Gl::R16F:
            case Gl::RG16F:
            case Gl::R32F:
            case Gl::RG32F:
            case Gl::COMPRESSED_RGB:
            case Gl::COMPRESSED_RGB_S3TC_DXT1:
            case Gl::COMPRESSED_SRGB_S3TC_DXT1:
                return true;
            default:
                return false;
        }
    }

    bool texFormatHasAlpha(TexFormat f)
    {
        switch (f)
        {
            case TexFormat::RGBA8Unorm:
            case TexFormat::RGBA8UnormSrgb:
            case TexFormat::BGRA8Unorm:
            case TexFormat::BGRA8UnormSrgb:
            case TexFormat::RGBA16Float:
            case TexFormat::RGBA32Float:
            case TexFormat::BC1RGBAUnorm:
            case TexFormat::BC1RGBAUnormSrgb:
            case TexFormat::BC2RGBAUnorm:
            case TexFormat::BC2RGBAUnormSrgb:
            case TexFormat::BC3RGBAUnorm:
            case TexFormat::BC3RGBAUnormSrgb:
                return true;
            default:
                return false;
        }
    }

    bool forcesOpaqueAlpha(std::uint32_t glInternalFormat, TexFormat standIn)
    {
        return glFormatSamplesOpaqueAlpha(glInternalFormat) && texFormatHasAlpha(standIn);
    }

    void forceOpaqueAlpha8(std::uint8_t* rgba, std::size_t pixels)
    {
        for (std::size_t i = 0; i < pixels; ++i)
            rgba[i * 4 + 3] = 255;
    }

    namespace
    {
        // The conversions whose RGBA8 output has alpha 255 by construction.
        bool conversionWritesOpaque(Conversion c)
        {
            switch (c)
            {
                case Conversion::RgbToRgba:
                case Conversion::BgrToRgba:
                case Conversion::RgbxToRgba:
                case Conversion::BgrxToRgba:
                case Conversion::Rgb565ToRgba:
                case Conversion::Xrgb1555ToRgba:
                case Conversion::Xrgb4444ToRgba:
                case Conversion::LuminanceToRgba:
                case Conversion::DecodeBC1NoAlpha:
                    return true;
                default:
                    return false;
            }
        }

    }

    static UploadPlan planUploadRaw(std::uint32_t internalFormat, std::uint32_t pixelFormat, std::uint32_t dataType,
        std::uint32_t width, std::uint32_t height, bool imageHasMips, bool wantsMips, bool bcAvailable,
        bool bc1Opaque)
    {
        UploadPlan p;
        const bool srgbInternal = internalFormat == Gl::SRGB8 || internalFormat == Gl::SRGB8_ALPHA8;

        // S3TC / DXT: what Morrowind ships.
        struct Bc
        {
            std::uint32_t gl;
            TexFormat native;
            Conversion decode;
            bool srgb;
        };
        static const Bc bcs[] = {
            { Gl::COMPRESSED_RGB_S3TC_DXT1, TexFormat::BC1RGBAUnorm, Conversion::DecodeBC1NoAlpha, false },
            { Gl::COMPRESSED_RGBA_S3TC_DXT1, TexFormat::BC1RGBAUnorm, Conversion::DecodeBC1, false },
            { Gl::COMPRESSED_RGBA_S3TC_DXT3, TexFormat::BC2RGBAUnorm, Conversion::DecodeBC2, false },
            { Gl::COMPRESSED_RGBA_S3TC_DXT5, TexFormat::BC3RGBAUnorm, Conversion::DecodeBC3, false },
            { Gl::COMPRESSED_SRGB_S3TC_DXT1, TexFormat::BC1RGBAUnormSrgb, Conversion::DecodeBC1NoAlpha, true },
            { Gl::COMPRESSED_SRGB_ALPHA_S3TC_DXT1, TexFormat::BC1RGBAUnormSrgb, Conversion::DecodeBC1, true },
            { Gl::COMPRESSED_SRGB_ALPHA_S3TC_DXT3, TexFormat::BC2RGBAUnormSrgb, Conversion::DecodeBC2, true },
            { Gl::COMPRESSED_SRGB_ALPHA_S3TC_DXT5, TexFormat::BC3RGBAUnormSrgb, Conversion::DecodeBC3, true },
        };
        for (const Bc& bc : bcs)
        {
            if (internalFormat != bc.gl && pixelFormat != bc.gl)
                continue;
            // COMPRESSED_RGB_S3TC_DXT1 on bc1-rgba-unorm: the 3-colour "transparent" index
            // would read alpha 0 where GL reads opaque black, so it goes native only when the
            // caller's scan found no texel using it (bc1Opaque), and decodes otherwise.
            const bool aligned = width % 4 == 0 && height % 4 == 0;
            const bool punchThrough = bc.decode == Conversion::DecodeBC1NoAlpha && !bc1Opaque;
            // OT3-959: alpha-carrying blocks under an internal format without alpha (GL_RGB over
            // DXT5 bytes) sample alpha 1 in GL: decode, and planUpload forces the alpha.
            const bool alphaDropped
                = bc.decode != Conversion::DecodeBC1NoAlpha && glFormatSamplesOpaqueAlpha(internalFormat);
            if (bcAvailable && aligned && !punchThrough && !alphaDropped)
            {
                p.format = bc.native;
                p.conversion = Conversion::None;
                p.generateMips = false; // never on compressed data: one level without a DDS chain
                if (wantsMips && !imageHasMips)
                    p.reason = "bc without stored mips: one level";
                return p;
            }
            p.format = bc.srgb ? TexFormat::RGBA8UnormSrgb : TexFormat::RGBA8Unorm;
            p.conversion = bc.decode;
            p.generateMips = wantsMips && !imageHasMips;
            p.reason = !bcAvailable ? "no texture-compression-bc"
                : !aligned          ? "bc base level not a multiple of 4"
                : alphaDropped      ? "the internal format has no alpha"
                                    : "rgb dxt1 uses the punch-through index";
            return p;
        }

        const bool mippable8 = [&] {
            switch (pixelFormat)
            {
                case Gl::RGBA:
                case Gl::BGRA:
                case Gl::RGB:
                case Gl::BGR:
                case Gl::LUMINANCE:
                case Gl::LUMINANCE_ALPHA:
                case Gl::ALPHA:
                    return dataType == Gl::UNSIGNED_BYTE;
                default:
                    return false;
            }
        }();
        p.generateMips = mippable8 && wantsMips && !imageHasMips;
        // GL drops the source's 4th channel for an RGB internal format (DDS X8R8G8B8 / X1R5G5B5 /
        // X4R4G4B4 all load with internal GL_RGB): alpha must read 1, not the X bits. OT3-959:
        // every internal format without alpha, not only RGB/RGB8/SRGB8.
        const bool rgbInternal = glFormatSamplesOpaqueAlpha(internalFormat);

        if (dataType == Gl::UNSIGNED_BYTE)
        {
            const TexFormat rgba = srgbInternal ? TexFormat::RGBA8UnormSrgb : TexFormat::RGBA8Unorm;
            switch (pixelFormat)
            {
                case Gl::RGBA:
                    p.format = rgba;
                    p.conversion = rgbInternal ? Conversion::RgbxToRgba : Conversion::None;
                    return p;
                case Gl::BGRA:
                    if (rgbInternal)
                    {
                        p.format = rgba;
                        p.conversion = Conversion::BgrxToRgba;
                        return p;
                    }
                    // A sampled bgra8unorm texture reads as RGBA in the shader: no CPU swizzle.
                    p.format = srgbInternal ? TexFormat::BGRA8UnormSrgb : TexFormat::BGRA8Unorm;
                    p.conversion = Conversion::None;
                    return p;
                case Gl::RGB:
                    p.format = rgba;
                    p.conversion = Conversion::RgbToRgba;
                    return p;
                case Gl::BGR:
                    p.format = rgba;
                    p.conversion = Conversion::BgrToRgba;
                    return p;
                case Gl::LUMINANCE:
                    p.format = rgba;
                    p.conversion = Conversion::LuminanceToRgba;
                    return p;
                case Gl::LUMINANCE_ALPHA:
                    p.format = rgba;
                    p.conversion = Conversion::LuminanceAlphaToRgba;
                    return p;
                case Gl::ALPHA:
                    p.format = rgba;
                    p.conversion = Conversion::AlphaToRgba;
                    return p;
                case Gl::RED:
                    p.format = TexFormat::R8Unorm;
                    p.conversion = Conversion::None;
                    return p;
                case Gl::RG:
                    p.format = TexFormat::RG8Unorm;
                    p.conversion = Conversion::None;
                    return p;
                default:
                    break;
            }
        }
        else if (dataType == Gl::UNSIGNED_SHORT_5_6_5 || dataType == Gl::UNSIGNED_SHORT_1_5_5_5_REV
            || dataType == Gl::UNSIGNED_SHORT_4_4_4_4_REV || dataType == Gl::UNSIGNED_SHORT_5_5_5_1
            || dataType == Gl::UNSIGNED_SHORT_4_4_4_4)
        {
            // 16-bit DDS texels, expanded to RGBA8 (WebGPU has no 16-bit packed colour format).
            // The _REV types: OSG's DDS reader loads A1R5G5B5/A4R4G4B4 as BGRA + _REV, and
            // imagemanager.cpp (web) relabels them RGBA without touching the bytes, so both
            // labels carry the DDS layout (A/X in the top bits, B in the bottom ones).
            Conversion c = Conversion::Unsupported;
            const bool rgbaLike = pixelFormat == Gl::RGBA || pixelFormat == Gl::BGRA;
            if (dataType == Gl::UNSIGNED_SHORT_5_6_5 && pixelFormat == Gl::RGB)
                c = Conversion::Rgb565ToRgba;
            else if (dataType == Gl::UNSIGNED_SHORT_1_5_5_5_REV && rgbaLike)
                c = rgbInternal ? Conversion::Xrgb1555ToRgba : Conversion::Argb1555ToRgba;
            else if (dataType == Gl::UNSIGNED_SHORT_4_4_4_4_REV && rgbaLike)
                c = rgbInternal ? Conversion::Xrgb4444ToRgba : Conversion::Argb4444ToRgba;
            else if (dataType == Gl::UNSIGNED_SHORT_5_5_5_1 && pixelFormat == Gl::RGBA)
                c = Conversion::Rgba5551ToRgba;
            else if (dataType == Gl::UNSIGNED_SHORT_4_4_4_4 && pixelFormat == Gl::RGBA)
                c = Conversion::Rgba4444ToRgba;
            if (c != Conversion::Unsupported)
            {
                p.format = srgbInternal ? TexFormat::RGBA8UnormSrgb : TexFormat::RGBA8Unorm;
                p.conversion = c;
                p.generateMips = wantsMips && !imageHasMips;
                return p;
            }
        }
        else if (dataType == Gl::FLOAT)
        {
            if (pixelFormat == Gl::RGBA)
                p.format = TexFormat::RGBA32Float;
            else if (pixelFormat == Gl::RED)
                p.format = TexFormat::R32Float;
            if (p.format != TexFormat::Undefined)
            {
                p.conversion = Conversion::None;
                return p;
            }
        }
        else if (dataType == Gl::HALF_FLOAT)
        {
            if (pixelFormat == Gl::RGBA)
                p.format = TexFormat::RGBA16Float;
            else if (pixelFormat == Gl::RED)
                p.format = TexFormat::R16Float;
            else if (pixelFormat == Gl::RG)
                p.format = TexFormat::RG16Float;
            if (p.format != TexFormat::Undefined)
            {
                p.conversion = Conversion::None;
                return p;
            }
        }
        p.format = TexFormat::Undefined;
        p.conversion = Conversion::Unsupported;
        p.generateMips = false;
        p.reason = "unsupported pixel format/type";
        return p;
    }

    UploadPlan planUpload(std::uint32_t internalFormat, std::uint32_t pixelFormat, std::uint32_t dataType,
        std::uint32_t width, std::uint32_t height, bool imageHasMips, bool wantsMips, bool bcAvailable,
        bool bc1Opaque)
    {
        UploadPlan p = planUploadRaw(
            internalFormat, pixelFormat, dataType, width, height, imageHasMips, wantsMips, bcAvailable, bc1Opaque);
        // OT3-959: a CPU conversion that may carry the source's alpha into a format GL samples
        // as opaque gets its alpha forced to 255 before the write.
        p.forceOpaque = p.conversion != Conversion::None && p.conversion != Conversion::Unsupported
            && !conversionWritesOpaque(p.conversion) && forcesOpaqueAlpha(internalFormat, p.format);
        return p;
    }

    TexFormat renderTargetFormat(std::uint32_t f)
    {
        switch (f)
        {
            case Gl::RGBA:
            case Gl::RGB:
            case Gl::RGBA8:
            case Gl::RGB8:
            case Gl::RGB565: // colour-renderable in GLES3; WebGPU has no 16-bit colour format
                return TexFormat::RGBA8Unorm;
            case Gl::SRGB8:
            case Gl::SRGB8_ALPHA8:
                return TexFormat::RGBA8UnormSrgb;
            case Gl::RGBA16F:
            case Gl::RGB16F:
            // rg11b10ufloat is only renderable with an optional feature; rgba16float always is.
            case Gl::R11F_G11F_B10F:
                return TexFormat::RGBA16Float;
            case Gl::RGBA32F:
            case Gl::RGB32F:
                return TexFormat::RGBA32Float;
            case Gl::R16F:
                return TexFormat::R16Float;
            case Gl::RG16F:
                return TexFormat::RG16Float;
            case Gl::R32F:
                return TexFormat::R32Float;
            case Gl::R8:
            case Gl::RED:
                return TexFormat::R8Unorm;
            case Gl::RG8:
                return TexFormat::RG8Unorm;
            case Gl::DEPTH_COMPONENT16:
                return TexFormat::Depth16Unorm;
            case Gl::DEPTH_COMPONENT:
            case Gl::DEPTH_COMPONENT24:
            case Gl::DEPTH_COMPONENT32:
                return TexFormat::Depth24Plus;
            case Gl::DEPTH_COMPONENT32F:
                return TexFormat::Depth32Float;
            case Gl::DEPTH_STENCIL:
            case Gl::DEPTH24_STENCIL8:
                return TexFormat::Depth24PlusStencil8;
            case Gl::DEPTH32F_STENCIL8:
                return TexFormat::Depth32FloatStencil8;
            default:
                return TexFormat::Undefined;
        }
    }

    std::uint32_t mipLevelCount(std::uint32_t w, std::uint32_t h)
    {
        std::uint32_t m = std::max(w, h), n = 1;
        while (m > 1)
        {
            m >>= 1;
            ++n;
        }
        return n;
    }

    std::uint32_t renderTargetMipLevels(bool fillsOwnMips, bool samplerMipmapped, std::uint32_t w, std::uint32_t h)
    {
        return fillsOwnMips && samplerMipmapped && w && h ? mipLevelCount(w, h) : 1u;
    }

    CompositePassPlan planCompositePass(std::size_t compiledBefore, std::size_t total, bool samplerMipmapped)
    {
        CompositePassPlan p;
        if (compiledBefore >= total)
            return p;
        p.record = true;
        p.clear = compiledBefore == 0;
        p.complete = true;
        p.generateMips = samplerMipmapped;
        return p;
    }

    std::uint32_t mipExtent(std::uint32_t base, std::uint32_t level)
    {
        return std::max<std::uint32_t>(1, base >> level);
    }

    std::uint32_t bytesPerRow(TexFormat f, std::uint32_t width)
    {
        const BlockInfo b = blockInfo(f);
        return (width + b.width - 1) / b.width * b.bytes;
    }

    std::uint32_t rowsPerImage(TexFormat f, std::uint32_t height)
    {
        const BlockInfo b = blockInfo(f);
        return (height + b.height - 1) / b.height;
    }

    std::size_t levelByteSize(TexFormat f, std::uint32_t width, std::uint32_t height)
    {
        return static_cast<std::size_t>(bytesPerRow(f, width)) * rowsPerImage(f, height);
    }

    std::size_t bc1PunchThroughPixels(const std::uint8_t* data, std::size_t size, std::uint32_t w, std::uint32_t h)
    {
        if (!data)
            return 0;
        const std::uint32_t bw = (w + 3) / 4, bh = (h + 3) / 4;
        const std::size_t blocks = std::min<std::size_t>(static_cast<std::size_t>(bw) * bh, size / 8);
        std::size_t n = 0;
        for (std::size_t b = 0; b < blocks; ++b)
        {
            const std::uint8_t* blk = data + b * 8;
            const std::uint32_t c0 = blk[0] | (blk[1] << 8), c1 = blk[2] | (blk[3] << 8);
            if (c0 > c1)
                continue; // 4-colour block: no punch-through index
            const std::uint32_t idx = static_cast<std::uint32_t>(blk[4]) | (static_cast<std::uint32_t>(blk[5]) << 8)
                | (static_cast<std::uint32_t>(blk[6]) << 16) | (static_cast<std::uint32_t>(blk[7]) << 24);
            const std::uint32_t bx = static_cast<std::uint32_t>(b % bw), by = static_cast<std::uint32_t>(b / bw);
            for (std::uint32_t i = 0; i < 16; ++i)
                if (((idx >> (2 * i)) & 3) == 3 && bx * 4 + i % 4 < w && by * 4 + i / 4 < h)
                    ++n;
        }
        return n;
    }

    namespace
    {
        std::uint16_t le16(const std::uint8_t* p)
        {
            return static_cast<std::uint16_t>(p[0] | (p[1] << 8));
        }

        std::uint32_t le32(const std::uint8_t* p)
        {
            return static_cast<std::uint32_t>(p[0]) | (static_cast<std::uint32_t>(p[1]) << 8)
                | (static_cast<std::uint32_t>(p[2]) << 16) | (static_cast<std::uint32_t>(p[3]) << 24);
        }

        void rgb565(std::uint16_t c, std::uint8_t* out)
        {
            const std::uint32_t r = (c >> 11) & 31, g = (c >> 5) & 63, b = c & 31;
            out[0] = static_cast<std::uint8_t>((r << 3) | (r >> 2));
            out[1] = static_cast<std::uint8_t>((g << 2) | (g >> 4));
            out[2] = static_cast<std::uint8_t>((b << 3) | (b >> 2));
        }

        // A BC1 colour block into a 4x4 RGBA8 tile. `fourColour` forces the 4-colour palette
        // (the colour half of BC2/BC3 always uses it).
        void decodeColourBlock(const std::uint8_t* blk, bool fourColour, bool transparentIsOpaque,
            std::uint8_t tile[16][4])
        {
            const std::uint16_t c0 = le16(blk), c1 = le16(blk + 2);
            std::uint8_t pal[4][4];
            rgb565(c0, pal[0]);
            rgb565(c1, pal[1]);
            pal[0][3] = pal[1][3] = 255;
            if (fourColour || c0 > c1)
            {
                for (int k = 0; k < 3; ++k)
                {
                    pal[2][k] = static_cast<std::uint8_t>((2 * pal[0][k] + pal[1][k]) / 3);
                    pal[3][k] = static_cast<std::uint8_t>((pal[0][k] + 2 * pal[1][k]) / 3);
                }
                pal[2][3] = pal[3][3] = 255;
            }
            else
            {
                for (int k = 0; k < 3; ++k)
                {
                    pal[2][k] = static_cast<std::uint8_t>((pal[0][k] + pal[1][k]) / 2);
                    pal[3][k] = 0;
                }
                pal[2][3] = 255;
                pal[3][3] = transparentIsOpaque ? 255 : 0;
            }
            const std::uint32_t idx = le32(blk + 4);
            for (int i = 0; i < 16; ++i)
                std::memcpy(tile[i], pal[(idx >> (2 * i)) & 3], 4);
        }

        void decodeBc2Alpha(const std::uint8_t* blk, std::uint8_t tile[16][4])
        {
            for (int i = 0; i < 16; ++i)
            {
                const std::uint8_t byte = blk[i / 2];
                const std::uint8_t a4 = (i & 1) ? (byte >> 4) : (byte & 0xF);
                tile[i][3] = static_cast<std::uint8_t>(a4 * 17);
            }
        }

        void decodeBc3Alpha(const std::uint8_t* blk, std::uint8_t tile[16][4])
        {
            const std::uint32_t a0 = blk[0], a1 = blk[1];
            std::uint8_t pal[8];
            pal[0] = static_cast<std::uint8_t>(a0);
            pal[1] = static_cast<std::uint8_t>(a1);
            if (a0 > a1)
            {
                for (std::uint32_t i = 1; i <= 6; ++i)
                    pal[i + 1] = static_cast<std::uint8_t>(((7 - i) * a0 + i * a1) / 7);
            }
            else
            {
                for (std::uint32_t i = 1; i <= 4; ++i)
                    pal[i + 1] = static_cast<std::uint8_t>(((5 - i) * a0 + i * a1) / 5);
                pal[6] = 0;
                pal[7] = 255;
            }
            std::uint64_t bits = 0;
            for (int b = 0; b < 6; ++b)
                bits |= static_cast<std::uint64_t>(blk[2 + b]) << (8 * b);
            for (int i = 0; i < 16; ++i)
                tile[i][3] = pal[(bits >> (3 * i)) & 7];
        }

        bool decodeBc(Conversion c, const std::uint8_t* src, std::size_t srcSize, std::uint32_t w, std::uint32_t h,
            std::uint8_t* dst)
        {
            const std::uint32_t blockBytes = c == Conversion::DecodeBC1 || c == Conversion::DecodeBC1NoAlpha ? 8 : 16;
            const std::uint32_t bw = (w + 3) / 4, bh = (h + 3) / 4;
            if (srcSize < static_cast<std::size_t>(bw) * bh * blockBytes)
                return false;
            std::uint8_t tile[16][4];
            for (std::uint32_t by = 0; by < bh; ++by)
                for (std::uint32_t bx = 0; bx < bw; ++bx)
                {
                    const std::uint8_t* blk = src + (static_cast<std::size_t>(by) * bw + bx) * blockBytes;
                    switch (c)
                    {
                        case Conversion::DecodeBC1:
                            decodeColourBlock(blk, false, false, tile);
                            break;
                        case Conversion::DecodeBC1NoAlpha:
                            decodeColourBlock(blk, false, true, tile);
                            break;
                        case Conversion::DecodeBC2:
                            decodeColourBlock(blk + 8, true, false, tile);
                            decodeBc2Alpha(blk, tile);
                            break;
                        default:
                            decodeColourBlock(blk + 8, true, false, tile);
                            decodeBc3Alpha(blk, tile);
                            break;
                    }
                    for (std::uint32_t y = 0; y < 4; ++y)
                        for (std::uint32_t x = 0; x < 4; ++x)
                        {
                            const std::uint32_t px = bx * 4 + x, py = by * 4 + y;
                            if (px < w && py < h)
                                std::memcpy(dst + (static_cast<std::size_t>(py) * w + px) * 4, tile[y * 4 + x], 4);
                        }
                }
            return true;
        }
    }

    bool convertToRgba8(Conversion c, const std::uint8_t* src, std::size_t srcSize, std::uint32_t w, std::uint32_t h,
        std::uint8_t* dst)
    {
        const std::size_t n = static_cast<std::size_t>(w) * h;
        auto need = [&](std::size_t bpp) { return srcSize >= n * bpp; };
        switch (c)
        {
            case Conversion::None:
                if (!need(4))
                    return false;
                std::memcpy(dst, src, n * 4);
                return true;
            case Conversion::BgraToRgba:
                if (!need(4))
                    return false;
                for (std::size_t i = 0; i < n; ++i)
                {
                    dst[i * 4 + 0] = src[i * 4 + 2];
                    dst[i * 4 + 1] = src[i * 4 + 1];
                    dst[i * 4 + 2] = src[i * 4 + 0];
                    dst[i * 4 + 3] = src[i * 4 + 3];
                }
                return true;
            case Conversion::RgbToRgba:
            case Conversion::BgrToRgba:
            {
                if (!need(3))
                    return false;
                const bool swap = c == Conversion::BgrToRgba;
                for (std::size_t i = 0; i < n; ++i)
                {
                    dst[i * 4 + 0] = src[i * 3 + (swap ? 2 : 0)];
                    dst[i * 4 + 1] = src[i * 3 + 1];
                    dst[i * 4 + 2] = src[i * 3 + (swap ? 0 : 2)];
                    dst[i * 4 + 3] = 255;
                }
                return true;
            }
            case Conversion::RgbxToRgba:
            case Conversion::BgrxToRgba:
            {
                if (!need(4))
                    return false;
                const bool swap = c == Conversion::BgrxToRgba;
                for (std::size_t i = 0; i < n; ++i)
                {
                    dst[i * 4 + 0] = src[i * 4 + (swap ? 2 : 0)];
                    dst[i * 4 + 1] = src[i * 4 + 1];
                    dst[i * 4 + 2] = src[i * 4 + (swap ? 0 : 2)];
                    dst[i * 4 + 3] = 255;
                }
                return true;
            }
            case Conversion::Rgb565ToRgba:
            case Conversion::Argb1555ToRgba:
            case Conversion::Xrgb1555ToRgba:
            case Conversion::Argb4444ToRgba:
            case Conversion::Xrgb4444ToRgba:
            case Conversion::Rgba5551ToRgba:
            case Conversion::Rgba4444ToRgba:
            {
                if (!need(2))
                    return false;
                // Expands an n-bit field to 8 bits by bit replication (0 -> 0, max -> 255).
                auto x5 = [](std::uint32_t v) { return static_cast<std::uint8_t>((v << 3) | (v >> 2)); };
                auto x6 = [](std::uint32_t v) { return static_cast<std::uint8_t>((v << 2) | (v >> 4)); };
                auto x4 = [](std::uint32_t v) { return static_cast<std::uint8_t>(v * 17); };
                for (std::size_t i = 0; i < n; ++i)
                {
                    const std::uint32_t v = le16(src + i * 2);
                    std::uint8_t* o = dst + i * 4;
                    switch (c)
                    {
                        case Conversion::Rgb565ToRgba:
                            o[0] = x5((v >> 11) & 31), o[1] = x6((v >> 5) & 63), o[2] = x5(v & 31), o[3] = 255;
                            break;
                        case Conversion::Argb1555ToRgba:
                        case Conversion::Xrgb1555ToRgba:
                            o[0] = x5((v >> 10) & 31), o[1] = x5((v >> 5) & 31), o[2] = x5(v & 31);
                            o[3] = c == Conversion::Xrgb1555ToRgba || (v & 0x8000) ? 255 : 0;
                            break;
                        case Conversion::Argb4444ToRgba:
                        case Conversion::Xrgb4444ToRgba:
                            o[0] = x4((v >> 8) & 15), o[1] = x4((v >> 4) & 15), o[2] = x4(v & 15);
                            o[3] = c == Conversion::Xrgb4444ToRgba ? 255 : x4(v >> 12);
                            break;
                        case Conversion::Rgba5551ToRgba:
                            o[0] = x5((v >> 11) & 31), o[1] = x5((v >> 6) & 31), o[2] = x5((v >> 1) & 31);
                            o[3] = (v & 1) ? 255 : 0;
                            break;
                        default: // Rgba4444ToRgba
                            o[0] = x4(v >> 12), o[1] = x4((v >> 8) & 15), o[2] = x4((v >> 4) & 15), o[3] = x4(v & 15);
                            break;
                    }
                }
                return true;
            }
            case Conversion::LuminanceToRgba:
                if (!need(1))
                    return false;
                for (std::size_t i = 0; i < n; ++i)
                {
                    dst[i * 4 + 0] = dst[i * 4 + 1] = dst[i * 4 + 2] = src[i];
                    dst[i * 4 + 3] = 255;
                }
                return true;
            case Conversion::LuminanceAlphaToRgba:
                if (!need(2))
                    return false;
                for (std::size_t i = 0; i < n; ++i)
                {
                    dst[i * 4 + 0] = dst[i * 4 + 1] = dst[i * 4 + 2] = src[i * 2];
                    dst[i * 4 + 3] = src[i * 2 + 1];
                }
                return true;
            case Conversion::AlphaToRgba:
                // GLES samples an ALPHA texture as (0, 0, 0, A).
                if (!need(1))
                    return false;
                for (std::size_t i = 0; i < n; ++i)
                {
                    dst[i * 4 + 0] = dst[i * 4 + 1] = dst[i * 4 + 2] = 0;
                    dst[i * 4 + 3] = src[i];
                }
                return true;
            case Conversion::DecodeBC1:
            case Conversion::DecodeBC1NoAlpha:
            case Conversion::DecodeBC2:
            case Conversion::DecodeBC3:
                return decodeBc(c, src, srcSize, w, h, dst);
            default:
                return false;
        }
    }

    void downsampleRgba8(const std::uint8_t* src, std::uint32_t w, std::uint32_t h, std::uint8_t* dst)
    {
        const std::uint32_t w2 = std::max<std::uint32_t>(1, w / 2), h2 = std::max<std::uint32_t>(1, h / 2);
        for (std::uint32_t y = 0; y < h2; ++y)
            for (std::uint32_t x = 0; x < w2; ++x)
            {
                const std::uint32_t x0 = std::min(2 * x, w - 1), x1 = std::min(2 * x + 1, w - 1);
                const std::uint32_t y0 = std::min(2 * y, h - 1), y1 = std::min(2 * y + 1, h - 1);
                for (int k = 0; k < 4; ++k)
                {
                    const std::uint32_t s = src[(static_cast<std::size_t>(y0) * w + x0) * 4 + k]
                        + src[(static_cast<std::size_t>(y0) * w + x1) * 4 + k]
                        + src[(static_cast<std::size_t>(y1) * w + x0) * 4 + k]
                        + src[(static_cast<std::size_t>(y1) * w + x1) * 4 + k];
                    dst[(static_cast<std::size_t>(y) * w2 + x) * 4 + k] = static_cast<std::uint8_t>((s + 2) / 4);
                }
            }
    }

    std::uint32_t SamplerDesc::key() const
    {
        return static_cast<std::uint32_t>(u) | (static_cast<std::uint32_t>(v) << 2)
            | (static_cast<std::uint32_t>(w) << 4) | (static_cast<std::uint32_t>(mag) << 6)
            | (static_cast<std::uint32_t>(min) << 7) | (static_cast<std::uint32_t>(mip) << 8)
            | (static_cast<std::uint32_t>(mipmapped) << 9) | (static_cast<std::uint32_t>(maxAnisotropy) << 16);
    }

    SamplerDesc nonFilteringSampler(SamplerDesc s)
    {
        s.mag = s.min = s.mip = FilterMode::Nearest;
        s.maxAnisotropy = 1;
        return s;
    }

    std::uint32_t textureUnitFor(std::uint32_t reflectedUnit, bool haveUniform, std::int32_t uniformValue)
    {
        return haveUniform && uniformValue >= 0 ? static_cast<std::uint32_t>(uniformValue) : reflectedUnit;
    }

    SamplerDesc samplerFor(std::uint32_t minFilter, std::uint32_t magFilter, std::uint32_t wrapS,
        std::uint32_t wrapT, std::uint32_t wrapR, float maxAnisotropy)
    {
        auto addr = [](std::uint32_t w) {
            switch (w)
            {
                case Gl::REPEAT:
                    return AddressMode::Repeat;
                case Gl::MIRRORED_REPEAT:
                    return AddressMode::MirrorRepeat;
                default:
                    return AddressMode::ClampToEdge;
            }
        };
        SamplerDesc s;
        s.u = addr(wrapS);
        s.v = addr(wrapT);
        s.w = addr(wrapR);
        s.mag = magFilter == Gl::NEAREST ? FilterMode::Nearest : FilterMode::Linear;
        switch (minFilter)
        {
            case Gl::NEAREST:
                s.min = FilterMode::Nearest;
                s.mipmapped = false;
                break;
            case Gl::LINEAR:
                s.min = FilterMode::Linear;
                s.mipmapped = false;
                break;
            case Gl::NEAREST_MIPMAP_NEAREST:
                s.min = FilterMode::Nearest;
                s.mip = FilterMode::Nearest;
                break;
            case Gl::LINEAR_MIPMAP_NEAREST:
                s.min = FilterMode::Linear;
                s.mip = FilterMode::Nearest;
                break;
            case Gl::NEAREST_MIPMAP_LINEAR:
                s.min = FilterMode::Nearest;
                s.mip = FilterMode::Linear;
                break;
            default:
                s.min = FilterMode::Linear;
                s.mip = FilterMode::Linear;
                break;
        }
        if (!s.mipmapped)
            s.mip = FilterMode::Nearest;
        const bool allLinear = s.mag == FilterMode::Linear && s.min == FilterMode::Linear
            && s.mip == FilterMode::Linear && s.mipmapped;
        const float a = std::clamp(maxAnisotropy, 1.f, 16.f);
        s.maxAnisotropy = allLinear ? static_cast<std::uint16_t>(std::lround(a)) : 1;
        return s;
    }

    // ---- uniforms -----------------------------------------------------------------------------
    UType parseUType(std::string_view s)
    {
        static const std::pair<std::string_view, UType> names[] = {
            { "float", UType::Float }, { "vec2", UType::Vec2 }, { "vec3", UType::Vec3 }, { "vec4", UType::Vec4 },
            { "int", UType::Int }, { "ivec2", UType::IVec2 }, { "ivec3", UType::IVec3 }, { "ivec4", UType::IVec4 },
            { "uint", UType::UInt }, { "bool", UType::Bool }, { "mat3", UType::Mat3 }, { "mat4", UType::Mat4 },
        };
        for (const auto& [n, t] : names)
            if (n == s)
                return t;
        return UType::Invalid;
    }

    Layout uniformLayout(UType t)
    {
        switch (t)
        {
            case UType::Float:
            case UType::Int:
            case UType::UInt:
            case UType::Bool:
                return { 4, 4 };
            case UType::Vec2:
            case UType::IVec2:
                return { 8, 8 };
            case UType::Vec3:
            case UType::IVec3:
                return { 16, 12 };
            case UType::Vec4:
            case UType::IVec4:
                return { 16, 16 };
            case UType::Mat3:
                return { 16, 48 };
            case UType::Mat4:
                return { 16, 64 };
            default:
                return { 0, 0 };
        }
    }

    std::uint32_t uniformArrayStride(UType t)
    {
        const Layout l = uniformLayout(t);
        return alignUp(alignUp(l.size, l.align), 16);
    }

    std::vector<std::uint32_t> layoutBlock(
        const std::vector<std::pair<UType, std::uint32_t>>& members, std::uint32_t& blockSize)
    {
        std::vector<std::uint32_t> offsets;
        std::uint32_t cur = 0, maxAlign = 16;
        for (const auto& [type, count] : members)
        {
            const Layout l = uniformLayout(type);
            const std::uint32_t align = count ? std::max<std::uint32_t>(l.align, 16) : l.align;
            const std::uint32_t size = count ? uniformArrayStride(type) * count : l.size;
            cur = alignUp(cur, align);
            offsets.push_back(cur);
            cur += size;
            maxAlign = std::max(maxAlign, align);
        }
        blockSize = std::max<std::uint32_t>(alignUp(cur, maxAlign), 16);
        return offsets;
    }

    std::uint32_t scalarsPerElement(UType t)
    {
        switch (t)
        {
            case UType::Float:
            case UType::Int:
            case UType::UInt:
            case UType::Bool:
                return 1;
            case UType::Vec2:
            case UType::IVec2:
                return 2;
            case UType::Vec3:
            case UType::IVec3:
                return 3;
            case UType::Vec4:
            case UType::IVec4:
                return 4;
            case UType::Mat3:
                return 9;
            case UType::Mat4:
                return 16;
            default:
                return 0;
        }
    }

    bool isIntegerType(UType t)
    {
        return t == UType::Int || t == UType::IVec2 || t == UType::IVec3 || t == UType::IVec4 || t == UType::UInt
            || t == UType::Bool;
    }

    namespace
    {
        template <typename Src>
        bool packUniform(const ReflectedUniform& u, const Src* values, std::size_t valueCount, std::uint8_t* block,
            std::uint32_t blockSize)
        {
            const Layout l = uniformLayout(u.type);
            const std::uint32_t per = scalarsPerElement(u.type);
            if (l.size == 0 || per == 0)
                return false;
            const std::uint32_t elements = std::max<std::uint32_t>(1, u.arrayCount);
            const std::uint32_t stride = u.arrayCount ? uniformArrayStride(u.type) : 0;
            const std::uint64_t end = static_cast<std::uint64_t>(u.offset) + (elements - 1) * stride + l.size;
            if (end > blockSize)
                return false;
            const std::size_t given = valueCount / per;
            for (std::uint32_t e = 0; e < elements; ++e)
            {
                std::uint8_t* base = block + u.offset + e * stride;
                if (e >= given)
                {
                    std::memset(base, 0, l.size);
                    continue;
                }
                const Src* v = values + static_cast<std::size_t>(e) * per;
                auto put = [&](std::uint32_t byteOffset, Src x) {
                    if (isIntegerType(u.type))
                    {
                        std::int32_t i = u.type == UType::Bool ? (x != Src(0) ? 1 : 0) : static_cast<std::int32_t>(x);
                        std::memcpy(base + byteOffset, &i, 4);
                    }
                    else
                    {
                        const float f = static_cast<float>(x);
                        std::memcpy(base + byteOffset, &f, 4);
                    }
                };
                if (u.type == UType::Mat3)
                {
                    // mat3x3<f32>: three columns, each a vec3 padded to 16 bytes.
                    for (std::uint32_t c = 0; c < 3; ++c)
                    {
                        for (std::uint32_t r = 0; r < 3; ++r)
                            put(c * 16 + r * 4, v[c * 3 + r]);
                        std::memset(base + c * 16 + 12, 0, 4);
                    }
                }
                else
                {
                    for (std::uint32_t k = 0; k < per; ++k)
                        put(k * 4, v[k]);
                }
            }
            return true;
        }
    }

    bool packUniformFloats(const ReflectedUniform& u, const float* values, std::size_t valueCount,
        std::uint8_t* block, std::uint32_t blockSize)
    {
        return packUniform(u, values, valueCount, block, blockSize);
    }

    bool packUniformInts(const ReflectedUniform& u, const std::int32_t* values, std::size_t valueCount,
        std::uint8_t* block, std::uint32_t blockSize)
    {
        return packUniform(u, values, valueCount, block, blockSize);
    }

    // ---- reflection ---------------------------------------------------------------------------
    namespace
    {
        bool parseSlot(const std::string& s, ReflectedVertexInput& in)
        {
            auto tail = [&](std::string_view prefix, VertexSlot slot) {
                if (s.compare(0, prefix.size(), prefix) != 0 || s.size() == prefix.size())
                    return false;
                const std::string num = s.substr(prefix.size());
                if (num.find_first_not_of("0123456789") != std::string::npos)
                    return false;
                in.slot = slot;
                in.index = static_cast<std::uint32_t>(std::stoul(num));
                return true;
            };
            if (s == "position")
                in.slot = VertexSlot::Position;
            else if (s == "normal")
                in.slot = VertexSlot::Normal;
            else if (s == "color")
                in.slot = VertexSlot::Color;
            else if (s == "secondarycolor")
                in.slot = VertexSlot::SecondaryColor;
            else if (s == "fogcoord")
                in.slot = VertexSlot::FogCoord;
            else if (!tail("texcoord", VertexSlot::TexCoord) && !tail("attrib", VertexSlot::Attrib))
                return false;
            return true;
        }

        TexFormat parseStorageFormat(const std::string& s)
        {
            if (s == "rgba16float")
                return TexFormat::RGBA16Float;
            if (s == "rgba8unorm")
                return TexFormat::RGBA8Unorm;
            if (s == "r32float")
                return TexFormat::R32Float;
            if (s == "rgba32float")
                return TexFormat::RGBA32Float;
            return TexFormat::Undefined;
        }
    }

    void namesRead(const Reflection& r, std::string_view wgsl, std::vector<omw::wg::gllink::Name>& out)
    {
        const omw::wg::gllink::Identifiers ids(wgsl);
        const auto add = [&](const std::string& name, unsigned type, int size) {
            for (const omw::wg::gllink::Name& have : out)
                if (have.name == name)
                    return;
            if (ids.read(name))
                out.push_back(omw::wg::gllink::Name{ name, type, size });
        };
        const auto glType = [](UType t) -> unsigned {
            switch (t)
            {
                case UType::Float: return 0x1406;
                case UType::Vec2: return 0x8B50;
                case UType::Vec3: return 0x8B51;
                case UType::Vec4: return 0x8B52;
                case UType::Int: return 0x1404;
                case UType::IVec2: return 0x8B53;
                case UType::IVec3: return 0x8B54;
                case UType::IVec4: return 0x8B55;
                case UType::UInt: return 0x1405;
                case UType::Bool: return 0x8B56;
                case UType::Mat3: return 0x8B5B;
                case UType::Mat4: return 0x8B5C;
                default: return 0;
            }
        };
        for (const ReflectedUniform& u : r.uniforms)
            add(u.name, glType(u.type), u.arrayCount > 1 ? static_cast<int>(u.arrayCount) : 1);
        for (const ReflectedTexture& t : r.textures)
            add(t.name,
                t.dim == TextureDim::D2Array  ? 0x8DC1
                    : t.dim == TextureDim::Cube ? 0x8B60
                    : t.dim == TextureDim::D3   ? 0x8B5F
                    : t.sample == TextureSample::Depth ? 0x8B62
                                                       : 0x8B5E,
                1);
    }

    bool parseReflection(std::string_view text, Reflection& out, std::string& error)
    {
        out = Reflection();
        std::istringstream lines{ std::string(text) };
        std::string line;
        int lineNo = 0;
        auto bad = [&](const std::string& why) {
            error = "line " + std::to_string(lineNo) + ": " + why;
            return false;
        };
        while (std::getline(lines, line))
        {
            ++lineNo;
            if (!line.empty() && line.back() == '\r')
                line.pop_back();
            if (line.empty() || line[0] == '#')
                continue;
            std::istringstream ls(line);
            std::string word;
            ls >> word;
            if (lineNo == 1 || out.version == 0)
            {
                int v = 0;
                if (word != "omw-wgsl-reflect" || !(ls >> v) || v != 1)
                    return bad("expected 'omw-wgsl-reflect 1'");
                out.version = v;
                continue;
            }
            if (word == "stage")
            {
                ls >> out.stage;
                if (out.stage != "vertex" && out.stage != "fragment" && out.stage != "compute")
                    return bad("unknown stage");
            }
            else if (word == "entry")
            {
                if (!(ls >> out.entry))
                    return bad("entry needs a name");
            }
            else if (word == "workgroup")
            {
                if (!(ls >> out.workgroup[0] >> out.workgroup[1] >> out.workgroup[2]))
                    return bad("workgroup needs x y z");
            }
            else if (word == "block")
            {
                ReflectedBlock b;
                if (!(ls >> b.group >> b.binding >> b.size) || b.size == 0)
                    return bad("block needs group binding size");
                out.blocks.push_back(b);
            }
            else if (word == "uniform")
            {
                ReflectedUniform u;
                std::string type;
                if (!(ls >> u.group >> u.binding >> u.offset >> type >> u.arrayCount >> u.name))
                    return bad("uniform needs group binding offset type arrayCount name");
                u.type = parseUType(type);
                if (u.type == UType::Invalid)
                    return bad("unknown uniform type " + type);
                out.uniforms.push_back(u);
            }
            else if (word == "texture")
            {
                ReflectedTexture t;
                std::string dim, sample;
                if (!(ls >> t.group >> t.binding >> t.unit >> dim >> sample >> t.name))
                    return bad("texture needs group binding unit dim sample name");
                if (dim == "2d")
                    t.dim = TextureDim::D2;
                else if (dim == "2darray")
                    t.dim = TextureDim::D2Array;
                else if (dim == "cube")
                    t.dim = TextureDim::Cube;
                else if (dim == "3d")
                    t.dim = TextureDim::D3;
                else
                    return bad("unknown texture dim " + dim);
                if (sample == "float")
                    t.sample = TextureSample::Float;
                else if (sample == "unfilterable")
                    t.sample = TextureSample::UnfilterableFloat;
                else if (sample == "depth")
                    t.sample = TextureSample::Depth;
                else if (sample == "uint")
                    t.sample = TextureSample::Uint;
                else if (sample == "sint")
                    t.sample = TextureSample::Sint;
                else
                    return bad("unknown sample type " + sample);
                out.textures.push_back(t);
            }
            else if (word == "sampler")
            {
                ReflectedSampler s;
                std::string kind;
                if (!(ls >> s.group >> s.binding >> s.unit >> kind >> s.name))
                    return bad("sampler needs group binding unit kind name");
                if (kind != "filtering" && kind != "comparison" && kind != "nonfiltering")
                    return bad("unknown sampler kind " + kind);
                s.comparison = kind == "comparison";
                s.nonFiltering = kind == "nonfiltering";
                out.samplers.push_back(s);
            }
            else if (word == "storage")
            {
                ReflectedStorageTexture s;
                std::string format, access;
                if (!(ls >> s.group >> s.binding >> s.unit >> format >> access >> s.name))
                    return bad("storage needs group binding unit format access name");
                s.format = parseStorageFormat(format);
                if (s.format == TexFormat::Undefined)
                    return bad("unknown storage format " + format);
                if (access == "write")
                    s.access = StorageAccess::Write;
                else if (access == "read")
                    s.access = StorageAccess::Read;
                else if (access == "readwrite")
                    s.access = StorageAccess::ReadWrite;
                else
                    return bad("unknown storage access " + access);
                out.storageTextures.push_back(s);
            }
            else if (word == "input")
            {
                ReflectedVertexInput in;
                std::string slot;
                if (!(ls >> in.location >> slot >> in.name))
                    return bad("input needs location slot name");
                if (!parseSlot(slot, in))
                    return bad("unknown input slot " + slot);
                out.inputs.push_back(in);
            }
            else if (word == "clipdistances")
                out.writesClipDistances = true;
            else
                return bad("unknown directive " + word);
        }
        if (out.version == 0)
            return bad("empty reflection");
        if (out.stage.empty())
            return bad("no stage");
        // Every uniform must sit inside a declared block.
        for (const ReflectedUniform& u : out.uniforms)
        {
            const auto it = std::find_if(out.blocks.begin(), out.blocks.end(),
                [&](const ReflectedBlock& b) { return b.group == u.group && b.binding == u.binding; });
            if (it == out.blocks.end())
                return bad("uniform " + u.name + " is in no block");
            const std::uint32_t elements = std::max<std::uint32_t>(1, u.arrayCount);
            const std::uint32_t stride = u.arrayCount ? uniformArrayStride(u.type) : 0;
            if (u.offset + (elements - 1) * stride + uniformLayout(u.type).size > it->size)
                return bad("uniform " + u.name + " overruns its block");
        }
        return true;
    }

    // ---- module naming ------------------------------------------------------------------------
    std::string templateNameFromShaderName(std::string_view name)
    {
        const std::size_t sp = name.find(' ');
        if (sp == std::string_view::npos || sp == 0)
            return std::string(name);
        for (std::size_t i = 0; i < sp; ++i)
            if (name[i] < '0' || name[i] > '9')
                return std::string(name);
        return std::string(name.substr(sp + 1));
    }

    std::string withShaderDefines(std::string source, std::string_view defineStr)
    {
        if (defineStr.empty())
            return source;
        // replaceAll(source, "\r\n", " \n")
        for (std::size_t p = source.find("\r\n"); p != std::string::npos; p = source.find("\r\n", p + 2))
            source.replace(p, 2, " \n");
        std::string versionLine;
        std::size_t previous = 0;
        while (previous != std::string::npos)
        {
            const std::size_t start = source.find_first_not_of(" \t", previous);
            const std::size_t end = start != std::string::npos ? source.find_first_of("\n\r", start) : std::string::npos;
            if (end == std::string::npos)
                break;
            if (end - start >= 8 && source.compare(start, 8, "#version") == 0)
            {
                versionLine = source.substr(start, end - start + 1);
                if (versionLine.back() != '\n')
                    versionLine.push_back('\n');
                source.insert(start, "// following version spec has been automatically reassigned to start of source list: ");
                break;
            }
            previous = end + 1 < source.size() ? end + 1 : std::string::npos;
        }
        return versionLine + std::string(defineStr) + source;
    }

    std::string stageOfTemplate(std::string_view t)
    {
        auto ends = [&](std::string_view suffix) {
            return t.size() >= suffix.size() && t.substr(t.size() - suffix.size()) == suffix;
        };
        if (ends(".vert"))
            return "vert";
        if (ends(".frag"))
            return "frag";
        if (ends(".comp"))
            return "comp";
        return std::string();
    }

    std::vector<std::string> wgslModuleCandidates(
        std::string_view templateName, std::string_view hash16, bool clipDistances, std::string_view stageHint)
    {
        std::vector<std::string> out;
        std::string stage = stageOfTemplate(templateName);
        if (stage.empty())
            stage = std::string(stageHint);
        if (!hash16.empty() && !stage.empty())
        {
            const std::string base = std::string(hash16) + "." + stage;
            if (clipDistances)
                out.push_back(base + ".clip.wgsl");
            out.push_back(base + ".wgsl");
        }
        const std::string t = "templates/" + std::string(templateName);
        if (clipDistances)
            out.push_back(t + ".clip.wgsl");
        out.push_back(t + ".wgsl");
        return out;
    }

    // ---- pipeline key -------------------------------------------------------------------------
    std::vector<std::uint32_t> interleave(const std::vector<std::uint32_t>& sizes, std::uint32_t& stride)
    {
        std::vector<std::uint32_t> offsets;
        std::uint32_t cur = 0;
        for (std::uint32_t s : sizes)
        {
            cur = alignUp(cur, 4);
            offsets.push_back(cur);
            cur += s;
        }
        stride = alignUp(cur, 4);
        return offsets;
    }

    StreamRate streamRate(bool overall, std::uint32_t divisor)
    {
        if (divisor == 0)
            return overall ? StreamRate::PerDraw : StreamRate::PerVertex;
        // An overall array is one element whatever its divisor (GL: osg binds it as a constant).
        if (overall)
            return StreamRate::PerDraw;
        return divisor == 1 ? StreamRate::PerInstance : StreamRate::Unsupported;
    }

    std::uint32_t vertexBufferStride(std::uint8_t buffer, std::uint32_t elementStride, bool instanced)
    {
        if (instanced && (buffer == PerDrawBuffer || buffer == ConstantBuffer))
            return 0;
        return elementStride;
    }

    std::uint32_t vertexBuffersRead(const std::vector<VertexAttributeDesc>& attributes)
    {
        std::uint32_t mask = 0;
        for (const VertexAttributeDesc& a : attributes)
            if (a.buffer < VertexBufferCount)
                mask |= 1u << a.buffer;
        return mask;
    }

    std::uint32_t drawInstanceCount(std::uint32_t primitiveInstances, bool hasPerInstance, std::size_t perInstanceElements)
    {
        std::uint64_t n = std::max<std::uint32_t>(1u, primitiveInstances);
        if (hasPerInstance)
            n = std::min<std::uint64_t>(n, perInstanceElements);
        return static_cast<std::uint32_t>(n);
    }

    std::vector<std::uint8_t> PipelineKey::encode() const
    {
        std::vector<std::uint8_t> b;
        encodeInto(b);
        return b;
    }

    void PipelineKey::encodeInto(std::vector<std::uint8_t>& b) const
    {
        // OT3-1023: written through a cursor into a stack buffer (or `b` sized once to the most it
        // can take, for a key too long for it), then assigned: each insert / push_back checked the
        // capacity, ~60 of them a primitive. The same bytes as before.
        std::uint8_t local[512];
        const std::size_t most = 64 + attributes.size() * 11 + colorFormats.size();
        if (most > sizeof local)
            b.resize(most);
        std::uint8_t* const start = most > sizeof local ? b.data() : local;
        std::uint8_t* o = start;
        auto put = [&](const void* p, std::size_t n) {
            std::memcpy(o, p, n);
            o += n;
        };
        auto u8 = [&](std::uint32_t v) { *o++ = static_cast<std::uint8_t>(v); };
        auto u32 = [&](std::uint32_t v) { put(&v, 4); };
        put(&vertexModule, 8);
        put(&fragmentModule, 8);
        u32(static_cast<std::uint32_t>(attributes.size()));
        for (const VertexAttributeDesc& a : attributes)
        {
            u8(a.location);
            u8(static_cast<std::uint32_t>(a.format));
            u8(a.buffer);
            u32(a.offset);
            u32(a.stride);
        }
        u8(static_cast<std::uint32_t>(topology));
        u8(static_cast<std::uint32_t>(stripIndexFormat));
        u8(state.blend);
        if (state.blend)
        {
            for (const BlendComponent* c : { &state.color, &state.alpha })
            {
                u8(static_cast<std::uint32_t>(c->op));
                u8(static_cast<std::uint32_t>(c->src));
                u8(static_cast<std::uint32_t>(c->dst));
            }
        }
        u8(state.writeMask);
        u8(state.depthWrite);
        u8(static_cast<std::uint32_t>(state.depthCompare));
        u32(static_cast<std::uint32_t>(state.depthBias));
        put(&state.depthBiasSlopeScale, 4);
        u8(static_cast<std::uint32_t>(state.cull));
        u8(static_cast<std::uint32_t>(state.frontFace));
        u8(state.alphaToCoverage);
        u8(colorCount);
        for (std::uint32_t i = 0; i < colorCount && i < colorFormats.size(); ++i)
            u8(static_cast<std::uint32_t>(colorFormats[i]));
        u8(opaqueAlphaTargets & ((1u << colorCount) - 1u)); // OT3-959
        u8(static_cast<std::uint32_t>(depthFormat));
        u8(sampleCount);
        if (start == local)
            b.assign(local, o);
        else
            b.resize(static_cast<std::size_t>(o - start));
    }

    bool decodePipelineKey(const std::uint8_t* data, std::size_t size, PipelineKey& k)
    {
        const std::uint8_t* p = data;
        const std::uint8_t* const end = data + size;
        bool ok = true;
        auto get = [&](void* dst, std::size_t n) {
            if (!ok || static_cast<std::size_t>(end - p) < n)
            {
                ok = false;
                std::memset(dst, 0, n);
                return;
            }
            std::memcpy(dst, p, n);
            p += n;
        };
        auto u8 = [&]() {
            std::uint8_t v = 0;
            get(&v, 1);
            return v;
        };
        auto u32 = [&]() {
            std::uint32_t v = 0;
            get(&v, 4);
            return v;
        };
        k = PipelineKey();
        get(&k.vertexModule, 8);
        get(&k.fragmentModule, 8);
        const std::uint32_t n = u32();
        if (!ok || n > 32)
            return false;
        k.attributes.resize(n);
        for (VertexAttributeDesc& a : k.attributes)
        {
            a.location = u8();
            a.format = static_cast<VertexFormat>(u8());
            a.buffer = u8();
            a.offset = u32();
            a.stride = u32();
        }
        k.topology = static_cast<Topology>(u8());
        k.stripIndexFormat = static_cast<IndexFormat>(u8());
        k.state.blend = u8() != 0;
        if (k.state.blend)
        {
            for (BlendComponent* c : { &k.state.color, &k.state.alpha })
            {
                c->op = static_cast<BlendOp>(u8());
                c->src = static_cast<BlendFactor>(u8());
                c->dst = static_cast<BlendFactor>(u8());
            }
        }
        k.state.writeMask = u8();
        k.state.depthWrite = u8() != 0;
        k.state.depthCompare = static_cast<CompareFunc>(u8());
        k.state.depthBias = static_cast<std::int32_t>(u32());
        get(&k.state.depthBiasSlopeScale, 4);
        k.state.cull = static_cast<CullMode>(u8());
        k.state.frontFace = static_cast<FrontFace>(u8());
        k.state.alphaToCoverage = u8() != 0;
        k.colorCount = u8();
        if (!ok || k.colorCount > k.colorFormats.size())
            return false;
        for (std::uint32_t i = 0; i < k.colorCount; ++i)
            k.colorFormats[i] = static_cast<TexFormat>(u8());
        k.opaqueAlphaTargets = u8();
        k.depthFormat = static_cast<TexFormat>(u8());
        k.sampleCount = u8();
        if (!ok || p != end || k.sampleCount == 0)
            return false;
        std::vector<std::uint8_t> again;
        k.encodeInto(again);
        return again.size() == size && std::memcmp(again.data(), data, size) == 0;
    }

    std::string formatPrewarmLine(const PrewarmEntry& e)
    {
        static const char hex[] = "0123456789abcdef";
        std::string line = e.vertexPath + "\t" + e.fragmentPath + "\t";
        for (std::uint8_t b : e.key)
        {
            line += hex[b >> 4];
            line += hex[b & 15];
        }
        line += '\t' + std::to_string(e.seen) + '\n';
        return line;
    }

    namespace
    {
        // Digits only: a damaged number reads as 0 (never seen), so it goes first.
        std::uint32_t parseSession(std::string_view s)
        {
            std::uint32_t v = 0;
            const auto r = std::from_chars(s.data(), s.data() + s.size(), v);
            return r.ec == std::errc() && r.ptr == s.data() + s.size() ? v : 0;
        }
    }

    std::string prewarmStorageKey(const std::string& stamp, const std::string& engineVersion)
    {
        std::string id = stamp.substr(0, stamp.find_first_of("\r\n \t"));
        if (id.empty() || id.find_first_not_of("0123456789abcdef") != std::string::npos)
            id = engineVersion.empty() ? "dev" : engineVersion;
        return kPrewarmStoragePrefix + std::to_string(kPrewarmFormat) + "-" + id;
    }

    std::vector<PrewarmEntry> parsePrewarmList(const std::string& text, std::size_t maxEntries)
    {
        std::vector<PrewarmEntry> out;
        std::set<std::string> seen;
        auto nib = [](char c) -> int {
            if (c >= '0' && c <= '9')
                return c - '0';
            if (c >= 'a' && c <= 'f')
                return c - 'a' + 10;
            return -1;
        };
        std::size_t pos = 0;
        while (pos < text.size() && out.size() < maxEntries)
        {
            std::size_t eol = text.find('\n', pos);
            if (eol == std::string::npos)
                eol = text.size();
            const std::string line = text.substr(pos, eol - pos);
            pos = eol + 1;
            const std::size_t t1 = line.find('\t');
            const std::size_t t2 = t1 == std::string::npos ? t1 : line.find('\t', t1 + 1);
            const std::size_t t3 = t2 == std::string::npos ? t2 : line.find('\t', t2 + 1);
            if (t3 == std::string::npos || t1 == 0 || t2 == t1 + 1 || line.find('\t', t3 + 1) != std::string::npos)
                continue;
            const std::string hexs = line.substr(t2 + 1, t3 - t2 - 1);
            if (hexs.empty() || hexs.size() % 2)
                continue;
            PrewarmEntry e;
            e.vertexPath = line.substr(0, t1);
            e.fragmentPath = line.substr(t1 + 1, t2 - t1 - 1);
            e.seen = parseSession(std::string_view(line).substr(t3 + 1));
            bool good = true;
            for (std::size_t i = 0; i < hexs.size() && good; i += 2)
            {
                const int hi = nib(hexs[i]), lo = nib(hexs[i + 1]);
                good = hi >= 0 && lo >= 0;
                e.key.push_back(static_cast<std::uint8_t>(hi * 16 + lo));
            }
            PipelineKey k;
            if (!good || !decodePipelineKey(e.key.data(), e.key.size(), k) || k.vertexModule != fnv1a64(e.vertexPath)
                || k.fragmentModule != fnv1a64(e.fragmentPath))
                continue;
            if (!seen.insert(hexs).second)
                continue;
            out.push_back(std::move(e));
        }
        return out;
    }

    void PrewarmList::load(const std::string& text)
    {
        const std::uint32_t last
            = !text.empty() && text[0] == '#' ? parseSession(std::string_view(text).substr(1, text.find('\n') - 1)) : 0;
        mSession = last + 1;
        mEntries = parsePrewarmList(text);
        for (PrewarmEntry& e : mEntries)
            e.seen = std::min(e.seen, last);
        mEntries.erase(std::remove_if(mEntries.begin(), mEntries.end(),
                           [&](const PrewarmEntry& e) { return mSession - e.seen > kPrewarmKeepSessions; }),
            mEntries.end());
        std::stable_sort(mEntries.begin(), mEntries.end(),
            [](const PrewarmEntry& a, const PrewarmEntry& b) { return a.seen > b.seen; });
    }

    bool PrewarmList::use(
        const std::string& vertexPath, const std::string& fragmentPath, const std::vector<std::uint8_t>& key)
    {
        for (PrewarmEntry& e : mEntries)
            if (e.key == key) // the key holds both modules
                return std::exchange(e.seen, mSession) != mSession;
        if (mEntries.size() >= kPrewarmMaxEntries)
        {
            const auto oldest = std::min_element(mEntries.begin(), mEntries.end(),
                [](const PrewarmEntry& a, const PrewarmEntry& b) { return a.seen < b.seen; });
            if (oldest->seen == mSession)
                return false; // this session alone fills it: what it drew with first is what a boot needs
            mEntries.erase(oldest);
        }
        mEntries.push_back({ vertexPath, fragmentPath, key, mSession });
        return true;
    }

    bool PrewarmList::drop(const std::vector<std::uint8_t>& key)
    {
        const auto it = std::find_if(
            mEntries.begin(), mEntries.end(), [&](const PrewarmEntry& e) { return e.key == key; });
        if (it == mEntries.end())
            return false;
        mEntries.erase(it);
        return true;
    }

    std::string PrewarmList::text() const
    {
        std::string out = "#" + std::to_string(mSession) + "\n";
        for (const PrewarmEntry& e : mEntries)
            out += formatPrewarmLine(e);
        return out;
    }

    std::vector<PrewarmEntry> shippedPrewarm(const std::string& text, const std::string& variant, bool clipDistances,
        const std::vector<PrewarmEntry>& own, std::size_t room)
    {
        std::vector<PrewarmEntry> out;
        std::string records;
        bool first = true, mine = false;
        for (std::size_t pos = 0; pos < text.size();)
        {
            const std::size_t eol = std::min(text.find('\n', pos), text.size());
            std::string line = text.substr(pos, eol - pos);
            pos = eol + 1;
            if (!line.empty() && line.back() == '\r')
                line.pop_back();
            if (std::exchange(first, false) && line != "omw-pipelines " + std::to_string(kPrewarmFormat))
                return out;
            if (line.rfind("= ", 0) == 0)
                mine = line.substr(2) == variant;
            else if (mine)
                records += line + '\n';
        }
        std::set<std::vector<std::uint8_t>> have;
        for (const PrewarmEntry& e : own)
            have.insert(e.key);
        static constexpr std::string_view clip = ".vert.clip.wgsl";
        for (PrewarmEntry& e : parsePrewarmList(records))
        {
            const std::size_t at = e.vertexPath.rfind(clip);
            if (!clipDistances && at != std::string::npos && at + clip.size() == e.vertexPath.size())
            {
                PipelineKey k;
                e.vertexPath.replace(at, clip.size(), ".vert.wgsl");
                if (!decodePipelineKey(e.key.data(), e.key.size(), k))
                    continue;
                k.vertexModule = fnv1a64(e.vertexPath);
                k.encodeInto(e.key);
            }
            if (out.size() < room && have.insert(e.key).second)
                out.push_back(std::move(e));
        }
        return out;
    }

    std::size_t prewarmInFlightFor(const std::string& variant)
    {
        return variant.rfind("maps=1 ", 0) == 0 ? kPrewarmInFlight / 2 : kPrewarmInFlight;
    }

    std::uint64_t PipelineKey::hash() const
    {
        const std::vector<std::uint8_t> b = encode();
        return fnv1a64(b.data(), b.size());
    }

    std::uint64_t PipelineStats::endFrame()
    {
        const std::uint64_t n = warm ? createdThisFrame : 0;
        if (n)
        {
            ++framesWithCreationAfterWarmup;
            lastCreationFrame = frame;
            lastCreationFrameCount = n;
            worstFrameCount = std::max(worstFrameCount, n);
        }
        createdThisFrame = 0;
        return n;
    }

    std::string PipelineStats::takeLogLine()
    {
        if (!warm || createdAfterWarmup == lastLoggedAfterWarmup)
            return std::string();
        lastLoggedAfterWarmup = createdAfterWarmup;
        std::string line = "[gpu] pipelines created after warm-up: " + std::to_string(createdAfterWarmup) + " (total "
            + std::to_string(created);
        if (framesWithCreationAfterWarmup)
            line += "; in " + std::to_string(framesWithCreationAfterWarmup) + " frames, last frame "
                + std::to_string(lastCreationFrame) + ": " + std::to_string(lastCreationFrameCount) + ", worst "
                + std::to_string(worstFrameCount);
        return line + ")";
    }

    // ---- particles ----------------------------------------------------------------------------
    void particleAxes(const ParticleFrame& f, const float rotation[3], float outX[3], float outY[3])
    {
        // osg::Matrix::transform3x3(mv, v): component r = sum_c MV(r, c) * v[c].
        auto mvTimes = [&](const double v[3], double out[3]) {
            for (int r = 0; r < 3; ++r)
                out[r] = f.mv[r * 3 + 0] * v[0] + f.mv[r * 3 + 1] * v[1] + f.mv[r * 3 + 2] * v[2];
        };
        double x[3] = { f.alignX[0], f.alignX[1], f.alignX[2] };
        double y[3] = { f.alignY[0], f.alignY[1], f.alignY[2] };
        if (f.billboard)
        {
            // drawImplementation's xScale/yScale, from the unrotated axes.
            double mx[3], my[3];
            mvTimes(x, mx);
            mvTimes(y, my);
            const double lx2 = mx[0] * mx[0] + mx[1] * mx[1] + mx[2] * mx[2];
            const double ly2 = my[0] * my[0] + my[1] * my[1] + my[2] * my[2];
            const double kx = lx2 > 0 ? (f.worldScale ? 1.0 / lx2 : 1.0 / std::sqrt(lx2)) : 0.0;
            const double ky = ly2 > 0 ? (f.worldScale ? 1.0 / ly2 : 1.0 / std::sqrt(ly2)) : 0.0;
            for (int k = 0; k < 3; ++k)
            {
                x[k] *= kx;
                y[k] *= ky;
            }
        }
        // transform3x3(v, R) with R = makeRotate(ax, X, ay, Y, az, Z): v * R turns v about x, then y, then z.
        for (int axis = 0; axis < 3; ++axis)
        {
            if (rotation[axis] == 0.f)
                continue;
            const double c = std::cos(rotation[axis]), sn = std::sin(rotation[axis]);
            const int i = (axis + 1) % 3, j = (axis + 2) % 3; // a turn about `axis` takes i towards j
            for (double* v : { x, y })
            {
                const double vi = c * v[i] - sn * v[j], vj = sn * v[i] + c * v[j];
                v[i] = vi;
                v[j] = vj;
            }
        }
        if (f.billboard)
        {
            double mx[3], my[3];
            mvTimes(x, mx);
            mvTimes(y, my);
            for (int k = 0; k < 3; ++k)
            {
                x[k] = mx[k];
                y[k] = my[k];
            }
        }
        for (int k = 0; k < 3; ++k)
        {
            outX[k] = static_cast<float>(x[k]);
            outY[k] = static_cast<float>(y[k]);
        }
    }

    void buildParticleQuads(const ParticleIn* particles, std::size_t count, const ParticleFrame& frame,
        std::vector<float>& positions, std::vector<float>& colors, std::vector<float>& uvs)
    {
        positions.reserve(positions.size() + count * 12);
        colors.reserve(colors.size() + count * 16);
        uvs.reserve(uvs.size() + count * 8);
        float ax[3], ay[3];
        const float unrotated[3] = { 0, 0, 0 };
        particleAxes(frame, unrotated, ax, ay);
        for (std::size_t i = 0; i < count; ++i)
        {
            const ParticleIn& p = particles[i];
            float x[3], y[3];
            if (p.rotation[0] != 0.f || p.rotation[1] != 0.f || p.rotation[2] != 0.f)
                particleAxes(frame, p.rotation, x, y);
            else
                for (int k = 0; k < 3; ++k)
                {
                    x[k] = ax[k];
                    y[k] = ay[k];
                }
            for (int k = 0; k < 3; ++k)
            {
                x[k] *= p.halfExtent;
                y[k] *= p.halfExtent;
            }
            // drawImplementation's QUAD order: -x-y, +x-y, +x+y, -x+y.
            const float sx[4] = { -1, 1, 1, -1 }, sy[4] = { -1, -1, 1, 1 };
            const float us[4] = { p.s, p.s + p.sTile, p.s + p.sTile, p.s };
            const float vs[4] = { p.t, p.t, p.t + p.tTile, p.t + p.tTile };
            for (int v = 0; v < 4; ++v)
            {
                for (int k = 0; k < 3; ++k)
                    positions.push_back(p.center[k] + sx[v] * x[k] + sy[v] * y[k]);
                colors.insert(colors.end(), p.rgba, p.rgba + 4);
                uvs.push_back(us[v]);
                uvs.push_back(vs[v]);
            }
        }
    }

    void quadListIndices(std::uint32_t quads, std::vector<std::uint32_t>& out)
    {
        out.reserve(out.size() + static_cast<std::size_t>(quads) * 6);
        for (std::uint32_t q = 0; q < quads; ++q)
            convertIndices(Gl::QUADS, nullptr, q * 4, 4, out);
    }

    // ---- sun occlusion queries ------------------------------------------------------------------
    void occlusionGrid(const float corners[4][3], const float uvs[4][2], std::uint32_t n, std::vector<float>& positions,
        std::vector<float>& texcoords)
    {
        if (n == 0)
            return;
        auto at = [&](float s, float t, float* pos, float* uv) {
            const float w0 = (1 - s) * (1 - t), w1 = (1 - s) * t, w2 = s * t, w3 = s * (1 - t);
            for (int k = 0; k < 3; ++k)
                pos[k] = w0 * corners[0][k] + w1 * corners[1][k] + w2 * corners[2][k] + w3 * corners[3][k];
            for (int k = 0; k < 2; ++k)
                uv[k] = w0 * uvs[0][k] + w1 * uvs[1][k] + w2 * uvs[2][k] + w3 * uvs[3][k];
        };
        positions.reserve(positions.size() + static_cast<std::size_t>(n) * n * 18);
        texcoords.reserve(texcoords.size() + static_cast<std::size_t>(n) * n * 12);
        const float step = 1.f / static_cast<float>(n);
        for (std::uint32_t i = 0; i < n; ++i)
            for (std::uint32_t j = 0; j < n; ++j)
            {
                const float s0 = i * step, s1 = (i + 1 == n) ? 1.f : (i + 1) * step;
                const float t0 = j * step, t1 = (j + 1 == n) ? 1.f : (j + 1) * step;
                float p[4][3], uv[4][2];
                at(s0, t0, p[0], uv[0]); // c00 ~ v0
                at(s0, t1, p[1], uv[1]); // c01 ~ v1
                at(s1, t1, p[2], uv[2]); // c11 ~ v2
                at(s1, t0, p[3], uv[3]); // c10 ~ v3
                for (int v : { 0, 1, 2, 0, 2, 3 })
                {
                    positions.insert(positions.end(), p[v], p[v] + 3);
                    texcoords.insert(texcoords.end(), uv[v], uv[v] + 2);
                }
            }
    }

    OcclusionBook::OcclusionBook(std::uint32_t capacity, std::size_t slots)
        : mCapacity(capacity)
        , mSlots(slots)
    {
    }

    void OcclusionBook::beginFrame()
    {
        if (mFrameSlot >= 0)
            abandon(); // the previous frame never reached its submit
        for (std::size_t i = 0; i < mSlots.size(); ++i)
            if (mSlots[i].state == State::Free)
            {
                mSlots[i].state = State::Recording;
                mSlots[i].keys.clear();
                mFrameSlot = static_cast<int>(i);
                return;
            }
    }

    std::int32_t OcclusionBook::allocate(const OcclusionKey& key)
    {
        if (mFrameSlot < 0)
            return -1;
        Slot& s = mSlots[static_cast<std::size_t>(mFrameSlot)];
        if (s.keys.size() >= mCapacity)
            return -1;
        s.keys.push_back(key);
        return static_cast<std::int32_t>(s.keys.size() - 1);
    }

    std::uint32_t OcclusionBook::used() const
    {
        return mFrameSlot < 0 ? 0 : static_cast<std::uint32_t>(mSlots[static_cast<std::size_t>(mFrameSlot)].keys.size());
    }

    int OcclusionBook::submitted()
    {
        if (mFrameSlot < 0)
            return -1;
        Slot& s = mSlots[static_cast<std::size_t>(mFrameSlot)];
        const int slot = mFrameSlot;
        mFrameSlot = -1;
        if (s.keys.empty())
        {
            s.state = State::Free;
            return -1;
        }
        s.state = State::Mapping;
        return slot;
    }

    void OcclusionBook::abandon()
    {
        if (mFrameSlot < 0)
            return;
        Slot& s = mSlots[static_cast<std::size_t>(mFrameSlot)];
        s.state = State::Free;
        s.keys.clear();
        mFrameSlot = -1;
    }

    std::vector<OcclusionResult> OcclusionBook::mapped(int slot, const std::uint64_t* values, std::size_t count, bool ok)
    {
        std::vector<OcclusionResult> out;
        if (slot < 0 || static_cast<std::size_t>(slot) >= mSlots.size())
            return out;
        Slot& s = mSlots[static_cast<std::size_t>(slot)];
        if (s.state != State::Mapping)
            return out;
        if (ok && values)
        {
            const std::size_t n = std::min(count, s.keys.size());
            for (std::size_t i = 0; i < n; ++i)
            {
                auto it = std::find_if(out.begin(), out.end(), [&](const OcclusionResult& r) { return r.key == s.keys[i]; });
                if (it == out.end())
                {
                    out.push_back(OcclusionResult{ s.keys[i], 0, 0 });
                    it = out.end() - 1;
                }
                ++it->cells;
                if (values[i] != 0)
                    ++it->passed;
            }
        }
        s.state = State::Free;
        s.keys.clear();
        return out;
    }

    std::size_t OcclusionBook::freeSlots() const
    {
        return static_cast<std::size_t>(
            std::count_if(mSlots.begin(), mSlots.end(), [](const Slot& s) { return s.state == State::Free; }));
    }

    bool viewportDepthRange(float zNear, float zFar, bool reversedZ, float& minDepth, float& maxDepth)
    {
        minDepth = 0.f;
        maxDepth = 1.f;
        const float n = std::clamp(zNear, 0.f, 1.f), f = std::clamp(zFar, 0.f, 1.f);
        if (n > f)
            return false; // an inverted glDepthRange: WebGPU cannot express it
        if (n == 0.f && f == 1.f)
            return false;
        minDepth = reversedZ ? 1.f - f : n;
        maxDepth = reversedZ ? 1.f - n : f;
        return true;
    }

    void applyQueryDepth(GlDrawState& gl, const QueryDepthState& q)
    {
        if (q.hasDepth)
        {
            gl.depthTest = true;
            gl.depthFunc = q.depthFunc;
            gl.depthWrite = q.depthWrite;
            gl.depthNear = q.zNear;
            gl.depthFar = q.zFar;
        }
        if (q.depthTestOff)
        {
            gl.depthTest = false;
            gl.depthNear = 0.f;
            gl.depthFar = 1.f;
        }
    }

    // ---- water ----------------------------------------------------------------------------------
    Extent rttExtent(std::uint32_t width, std::uint32_t height, std::uint32_t maxDimension)
    {
        Extent e;
        e.width = std::clamp<std::uint32_t>(width, 1, maxDimension);
        e.height = std::clamp<std::uint32_t>(height, 1, maxDimension);
        return e;
    }

    std::uint32_t workgroupCount(std::uint32_t invocations, std::uint32_t groupSize)
    {
        return groupSize ? (invocations + groupSize - 1) / groupSize : 0;
    }

    ClipMode chooseClipMode(bool cameraHasClipPlane, bool adapterHasClipDistances, bool moduleWritesClipDistances)
    {
        if (!cameraHasClipPlane)
            return ClipMode::None;
        return adapterHasClipDistances && moduleWritesClipDistances ? ClipMode::ClipDistances : ClipMode::Discard;
    }

    const char* clipModeName(ClipMode m)
    {
        return m == ClipMode::ClipDistances ? "clip-distances" : m == ClipMode::Discard ? "discard" : "none";
    }

    // ---- ring allocator -----------------------------------------------------------------------
    namespace
    {
        std::uint64_t ringPow2AtLeast(std::uint64_t v)
        {
            std::uint64_t c = 1;
            while (c < v)
                c <<= 1;
            return c;
        }
    }

    RingAllocator::RingAllocator(
        std::uint64_t capacity, std::uint32_t alignment, std::uint64_t maxChunk, std::uint64_t maxTotal)
        : mAlignment(std::max<std::uint32_t>(alignment, 4))
        , mMaxChunk(std::max<std::uint64_t>(maxChunk, mAlignment))
        , mMaxTotal(std::max(maxTotal, mMaxChunk))
    {
        mChunks.push_back(std::min(std::max<std::uint64_t>(capacity, mAlignment), mMaxChunk));
        mUsed.assign(1, 0);
    }

    bool RingAllocator::beginFrame()
    {
        bool replaced = false;
        // A frame that chained: one chunk for the whole demand from now on, unless that demand
        // is above one chunk's cap, where the chain that held it is kept as it is.
        if (mChainedThisFrame && mDemand <= mMaxChunk)
        {
            const std::uint64_t target = std::min(ringPow2AtLeast(mDemand + mDemand / 2), mMaxChunk);
            mChunks.assign(1, std::max(target, mChunks.front()));
            ++mConsolidations;
            replaced = true;
        }
        mUsed.assign(mChunks.size(), 0);
        mCurrent = 0;
        mDemand = 0;
        mChainedThisFrame = false;
        return replaced;
    }

    std::optional<RingSlice> RingAllocator::alloc(std::uint64_t size)
    {
        mDemand = alignUp64(mDemand, mAlignment) + size;
        for (std::size_t i = mCurrent; i < mChunks.size(); ++i)
        {
            const std::uint64_t off = alignUp64(mUsed[i], mAlignment);
            if (off + size <= mChunks[i])
            {
                mUsed[i] = off + size;
                mCurrent = i;
                return RingSlice{ static_cast<std::uint32_t>(i), off };
            }
        }
        // Chain a chunk: at least as big as everything so far (geometric), within both caps.
        const std::uint64_t total = capacity();
        std::uint64_t want = std::max(ringPow2AtLeast(size), total);
        want = std::min(want, mMaxChunk);
        want = std::min(want, mMaxTotal > total ? (mMaxTotal - total) / mAlignment * mAlignment : 0);
        if (want < size || want == 0)
        {
            ++mOverflows;
            return std::nullopt;
        }
        mChunks.push_back(want);
        mUsed.push_back(size);
        mCurrent = mChunks.size() - 1;
        mChainedThisFrame = true;
        ++mChained;
        return RingSlice{ static_cast<std::uint32_t>(mCurrent), 0 };
    }

    std::uint64_t RingAllocator::capacity() const
    {
        std::uint64_t t = 0;
        for (const std::uint64_t c : mChunks)
            t += c;
        return t;
    }

    std::uint64_t RingAllocator::used() const
    {
        std::uint64_t t = 0;
        for (const std::uint64_t u : mUsed)
            t += u;
        return t;
    }

    // ---- OT3-982 ----------------------------------------------------------------------------------
    StageClear resolveStageClear(const std::vector<CameraClearSetting>& stack)
    {
        StageClear c;
        for (std::size_t i = 0; i < stack.size(); ++i)
        {
            const CameraClearSetting& s = stack[i];
            // The bottom camera's stage is set up by SceneView from the camera itself; above it each
            // stage takes, per inherited bit, what the stage below it was cleared with.
            if (i == 0 || !s.inheritColor)
                std::memcpy(c.rgba, s.rgba, sizeof c.rgba);
            if (i == 0 || !s.inheritMask)
                c.mask = s.mask;
        }
        return c;
    }

    StageClear clearAtCull(const CameraClearSetting& camera, const StageClear& previousStage)
    {
        StageClear c;
        std::memcpy(c.rgba, camera.inheritColor ? previousStage.rgba : camera.rgba, sizeof c.rgba);
        c.mask = camera.inheritMask ? previousStage.mask : camera.mask;
        return c;
    }

    // ---- OT3-963 ----------------------------------------------------------------------------------
    DistortionPassPlan planDistortionPass(bool binHasDraws, bool targetIsRenderTarget, bool innerOpen)
    {
        DistortionPassPlan p;
        if (!binHasDraws || innerOpen)
            return p;
        p.split = targetIsRenderTarget;
        p.logNoTarget = !targetIsRenderTarget;
        return p;
    }

    InnerPassResume planInnerResume(bool passWasOpen, bool wasPostScenePass)
    {
        InnerPassResume r;
        r.reopen = passWasOpen;
        r.postScene = passWasOpen && wasPostScenePass;
        return r;
    }

    // ---- OT3-984 ----------------------------------------------------------------------------------
    OpaqueDepthPlan planOpaqueDepthCopy(bool wanted, bool scenePassOpen, bool innerOpen)
    {
        OpaqueDepthPlan p;
        if (!wanted || innerOpen)
            return p;
        p.copy = scenePassOpen;
        p.logNoScene = !scenePassOpen;
        return p;
    }

    std::uint64_t passSignature(const TexFormat* colors, std::uint8_t colorCount, std::uint8_t opaqueAlpha,
        std::uint8_t samples, TexFormat depth, bool flipY)
    {
        std::uint64_t h = 0xcbf29ce484222325ull;
        const auto mix = [&](std::uint64_t v) { h = (h ^ v) * 0x100000001b3ull; };
        mix(colorCount);
        for (std::uint8_t i = 0; i < colorCount; ++i)
            mix(static_cast<std::uint64_t>(colors[i]));
        mix(opaqueAlpha);
        mix(samples);
        mix(static_cast<std::uint64_t>(depth));
        mix(flipY ? 1 : 0);
        return h ? h : 1;
    }

    MissKind classifyMiss(GlBinding b)
    {
        switch (b)
        {
            case GlBinding::Inactive:
                return MissKind::Unused;
            case GlBinding::NeverSet:
                return MissKind::GlDefault;
            default:
                return MissKind::Missing;
        }
    }

    SamplerChoice samplerChoice(std::uint32_t reflectedUnit, bool haveUniform, std::int32_t uniformValue, GlBinding gl)
    {
        SamplerChoice c;
        if (gl == GlBinding::Inactive)
        {
            c.pick = SamplerPick::Default; // whatever its value: GL never reads it
            return c;
        }
        if (haveUniform && uniformValue >= 0)
            c.unit = static_cast<std::uint32_t>(uniformValue);
        else if (gl == GlBinding::NeverSet)
            c.unit = 0; // GL's own default value of a sampler uniform
        else
            c.unit = reflectedUnit; // nobody could tell (no GL program): as before
        return c;
    }

    bool uniformReadByWebGpuOnly(std::string_view name)
    {
        return name.substr(0, 6) == "omw_wg";
    }

    bool skipUniformAsk(std::string_view name, GlBinding gl)
    {
        return gl == GlBinding::Inactive && !uniformReadByWebGpuOnly(name);
    }

    const char* missKindName(MissKind k)
    {
        switch (k)
        {
            case MissKind::Unused:
                return "unused";
            case MissKind::GlDefault:
                return "glDefault";
            default:
                return "missing";
        }
    }

    void MissTally::add(bool texture, MissKind kind, std::string_view name, std::uint64_t n)
    {
        for (Entry& e : mEntries)
            if (e.texture == texture && e.kind == kind && e.name == name)
            {
                e.n += n;
                return;
            }
        mEntries.push_back(Entry{ texture, kind, std::string(name), n });
    }

    void MissTally::clear()
    {
        mEntries.clear();
    }

    std::uint64_t MissTally::count(bool texture, MissKind kind) const
    {
        std::uint64_t n = 0;
        for (const Entry& e : mEntries)
            if (e.texture == texture && e.kind == kind)
                n += e.n;
        return n;
    }

    std::string MissTally::line(std::size_t topN) const
    {
        std::string out;
        for (const bool texture : { false, true })
        {
            std::string part;
            for (const MissKind kind : { MissKind::Missing, MissKind::GlDefault, MissKind::Unused })
            {
                std::vector<const Entry*> list;
                for (const Entry& e : mEntries)
                    if (e.texture == texture && e.kind == kind)
                        list.push_back(&e);
                if (list.empty())
                    continue;
                std::sort(list.begin(), list.end(),
                    [](const Entry* a, const Entry* b) { return a->n != b->n ? a->n > b->n : a->name < b->name; });
                part += part.empty() ? "" : "; ";
                part += missKindName(kind);
                for (std::size_t i = 0; i < list.size() && i < topN; ++i)
                    part += (i ? ", " : " ") + list[i]->name + " " + std::to_string(list[i]->n);
                if (list.size() > topN)
                    part += ", +" + std::to_string(list.size() - topN) + " more";
            }
            if (part.empty())
                continue;
            out += out.empty() ? "" : " | ";
            out += (texture ? "textures " : "uniforms ") + part;
        }
        return out;
    }

    // ---- nearest baked key (OT3-1801) -------------------------------------------------------------
    std::pair<std::string_view, std::string_view> splitShaderKey(std::string_view key)
    {
        const std::size_t bar = key.find('|');
        if (bar == std::string_view::npos)
            return { key, std::string_view() };
        return { key.substr(0, bar), key.substr(bar + 1) };
    }

    std::vector<std::string> fallbackDefineSets(std::string_view defines)
    {
        std::vector<std::pair<std::string, std::string>> kv;
        for (std::size_t i = 0; i <= defines.size() && !defines.empty();)
        {
            std::size_t e = defines.find('|', i);
            if (e == std::string_view::npos)
                e = defines.size();
            const std::string_view part = defines.substr(i, e - i);
            const std::size_t eq = part.find('=');
            if (eq != std::string_view::npos && eq > 0)
                kv.emplace_back(std::string(part.substr(0, eq)), std::string(part.substr(eq + 1)));
            i = e + 1;
        }
        auto join = [&] {
            std::string s;
            for (const auto& [k, v] : kv)
                s += (s.empty() ? "" : "|") + k + "=" + v;
            return s;
        };
        auto zero = [&](std::string_view name) {
            bool changed = false;
            for (auto& [k, v] : kv)
                if (k == name && v != "0")
                {
                    v = "0";
                    changed = true;
                }
            return changed;
        };
        static const std::vector<std::vector<std::string_view>> steps = {
            { "alphaToCoverage" },
            { "specularMap", "specularMapUV", "specularMapFollowsDiffuse" },
            { "glossMap", "glossMapUV" },
            { "normalMap", "normalMapUV", "reconstructNormalZ", "parallax", "normalMapFollowsDiffuse" },
            { "detailMap", "detailMapUV" },
            { "darkMap", "darkMapUV" },
            { "decalMap", "decalMapUV" },
            { "envMap", "envMapUV" },
            { "bumpMap", "bumpMapUV" },
            { "emissiveMap", "emissiveMapUV" },
            { "glowMap", "glowMapUV" },
        };
        std::vector<std::string> out;
        for (const auto& step : steps)
        {
            bool changed = false;
            for (std::string_view n : step)
                changed = zero(n) || changed;
            if (changed)
                out.push_back(join());
        }
        return out;
    }

    namespace
    {
        std::map<std::string_view, std::string_view> defineMap(std::string_view defines)
        {
            std::map<std::string_view, std::string_view> out;
            for (std::size_t i = 0; i < defines.size();)
            {
                std::size_t e = defines.find('|', i);
                if (e == std::string_view::npos)
                    e = defines.size();
                const std::string_view part = defines.substr(i, e - i);
                const std::size_t eq = part.find('=');
                if (eq != std::string_view::npos && eq > 0)
                    out[part.substr(0, eq)] = part.substr(eq + 1);
                i = e + 1;
            }
            return out;
        }
        // "a=1|b=0|#FORCE_OPAQUE=1" -> { "a=1|b=0", "|#FORCE_OPAQUE=1" }
        std::pair<std::string_view, std::string_view> splitVariant(std::string_view defines)
        {
            const std::size_t at = defines.find("|#");
            if (at == std::string_view::npos)
                return { defines, {} };
            return { defines.substr(0, at), defines.substr(at) };
        }
    }

    int nearestCost(std::string_view want, std::string_view have)
    {
        // What a map that is left out costs; diffuseMap is a case of its own.
        static const std::map<std::string_view, int> maps = { { "specularMap", 2 }, { "glossMap", 2 }, { "normalMap", 3 },
            { "bumpMap", 3 }, { "detailMap", 3 }, { "darkMap", 4 }, { "decalMap", 4 }, { "envMap", 4 },
            { "emissiveMap", 4 }, { "glowMap", 4 }, { "diffuseMap", 40 } };
        const auto w = defineMap(want), h = defineMap(have);
        auto value = [](const auto& m, std::string_view name) {
            const auto it = m.find(name);
            return it == m.end() ? std::string_view("0") : it->second;
        };
        auto unit = [&](const auto& m, std::string_view map) { return value(m, std::string(map) + "UV"); };
        auto differs = [&](std::string_view name) { return value(w, name) != value(h, name); };
        int cost = 0;
        bool unit0 = false; // the draw binds something on unit 0
        for (const auto& [map, price] : maps)
            if (value(w, map) == "1" && unit(w, map) == "0")
                unit0 = true;
        for (const auto& [map, price] : maps)
        {
            const bool a = value(w, map) == "1", b = value(h, map) == "1";
            if (a && b && unit(w, map) != unit(h, map) && map != "glowMap") // the glow reads no texture coordinates of its own
                return -1;
            // A mesh whose only picture is a dark map, drawn as if that were its texture: an unset sampler is unit 0.
            if (b && !a && !(map == "diffuseMap" && unit(h, map) == "0" && unit0))
                return -1;
            if (a != b)
                cost += b ? 5 : price;
        }
        const bool normal = value(h, "normalMap") == "1";
        if (normal && (differs("reconstructNormalZ") || differs("normalMapFollowsDiffuse")))
            return -1;
        if (value(h, "specularMap") == "1" && differs("specularMapFollowsDiffuse"))
            return -1;
        // The five a shader may leave out but not add: they read an alpha, a depth, a map or lamps the draw has not set.
        static const std::pair<std::string_view, int> oneWay[]
            = { { "parallax", 2 }, { "diffuseParallax", 2 }, { "softParticles", 4 }, { "particleOcclusion", 3 },
                  { "rainPointLighting", 2 } }; // less than the roofs: rain in the house is the worse loss
        for (const auto& [name, price] : oneWay)
            if (differs(name))
            {
                if (value(w, name) == "0")
                    return -1;
                cost += price;
            }
        const std::string_view wf = value(w, "alphaFunc"), hf = value(h, "alphaFunc");
        const bool wt = wf != "0" && wf != "519", ht = hf != "0" && hf != "519"; // 519: GL_ALWAYS
        if (ht && !wt)
            return -1; // no alphaRef
        if (wt && !ht)
            cost += value(w, "adjustCoverage") == "0" ? 3 : 14; // blended, or a cut-out card that turns into a rectangle
        else if (wf != hf)
        {
            // GREATER and GEQUAL are told apart by one value of alpha; the others are no neighbours of these
            const bool near = (wf == "516" || wf == "518") && (hf == "516" || hf == "518");
            cost += near ? 1 : 20;
        }
        if (wt && ht && (differs("adjustCoverage") || differs("alphaToCoverage")))
            cost += 2;
        if (differs("additiveBlending"))
            cost += 5; // the blending itself is the draw's own state: only the colour of its fog
        if (differs("particle"))
            cost += 15;
        if (differs("simpleLighting"))
            cost += 8;
        // The texture matrices: each unit the shader reads must be one the draw sets.
        auto units = [](std::string_view list) {
            std::set<std::string_view> out;
            for (std::size_t i = 0; i < list.size();)
            {
                std::size_t e = list.find(',', i);
                if (e == std::string_view::npos)
                    e = list.size();
                out.insert(list.substr(i, e - i));
                i = e + 1;
            }
            return out;
        };
        const auto wm = w.find("textureMatrixUniforms"), hm = h.find("textureMatrixUniforms");
        const std::set<std::string_view> wu = wm == w.end() ? std::set<std::string_view>() : units(wm->second);
        const std::set<std::string_view> hu = hm == h.end() ? std::set<std::string_view>() : units(hm->second);
        for (const std::string_view u : hu)
            if (!wu.count(u))
                return -1;
        for (const auto& [map, price] : maps)
            if (value(h, map) == "1" && wu.count(unit(h, map)) && !hu.count(unit(h, map)))
                cost += 6; // a picture that ran stands still
        // Everything else must be the same (the terrain's layers, the water's halves, a stereo view, a StateSet
        // define), but for what follows from the above.
        static const std::set<std::string_view> judged = { "reconstructNormalZ", "normalMapFollowsDiffuse",
            "specularMapFollowsDiffuse", "parallax", "diffuseParallax", "softParticles", "particleOcclusion",
            "rainPointLighting", "alphaFunc", "adjustCoverage", "alphaToCoverage", "useGPUShader4", "additiveBlending", "particle", "simpleLighting",
            "forcePPL", "disableNormals", "textureMatrixUniforms" };
        auto strict = [&](std::string_view name) {
            if (judged.count(name) || maps.count(name))
                return false;
            return !(name.size() > 2 && name.substr(name.size() - 2) == "UV" && maps.count(name.substr(0, name.size() - 2)));
        };
        for (const auto* m : { &w, &h })
            for (const auto& [name, v] : *m)
                if (strict(name) && differs(name))
                    return -1;
        return cost;
    }

    std::string variantKey(std::string_view defineStr)
    {
        std::string out;
        std::istringstream lines{ std::string(defineStr) };
        for (std::string word, name, line; std::getline(lines, line);)
        {
            std::istringstream words(line);
            std::string v;
            if (words >> word >> name && word == "#define")
                out += "|#" + name + "=" + (words >> v ? v : std::string());
        }
        return out;
    }

    std::string shortKey(std::string_view key)
    {
        std::string out;
        for (const auto& [name, v] : defineMap(splitShaderKey(key).second))
            if (v != "0" && !(name == "alphaFunc" && v == "519") && name != "numViews")
                out += (out.empty() ? "" : " ") + std::string(name) + (v == "1" ? "" : "=" + std::string(v));
        return out;
    }

    std::size_t FallbackIndex::parse(std::string_view text)
    {
        std::size_t n = 0;
        for (std::size_t i = 0; i < text.size();)
        {
            std::size_t e = text.find('\n', i);
            if (e == std::string_view::npos)
                e = text.size();
            const std::string_view line = text.substr(i, e - i);
            i = e + 1;
            const std::size_t t1 = line.find('\t');
            const std::size_t t2 = t1 == std::string_view::npos ? t1 : line.find('\t', t1 + 1);
            if (t2 == std::string_view::npos || t1 == 0)
                continue;
            int set = 0;
            bool ok = true;
            for (char ch : line.substr(0, t1))
            {
                if (ch < '0' || ch > '9')
                    ok = false;
                set = set * 10 + (ch - '0');
            }
            const std::string hash(line.substr(t1 + 1, t2 - t1 - 1));
            const std::string key(line.substr(t2 + 1));
            if (!ok || hash.size() != 16 || key.empty())
                continue;
            mByKey[key].emplace_back(set, hash);
            if (const auto [it, fresh] = mSetOf.emplace(hash, set); !fresh && it->second != set)
                mShared.insert(hash);
            ++n;
        }
        return n;
    }

    int FallbackIndex::setOf(std::string_view hash16) const
    {
        const auto it = mSetOf.find(std::string(hash16));
        return it == mSetOf.end() ? -1 : it->second;
    }

    bool FallbackIndex::oneSet(std::string_view hash16) const
    {
        return setOf(hash16) >= 0 && mShared.count(std::string(hash16)) == 0;
    }

    std::string FallbackIndex::hashFor(std::string_view key, int set) const
    {
        const auto it = mByKey.find(std::string(key));
        if (it == mByKey.end())
            return {};
        for (const auto& [s, h] : it->second)
            if (s == set)
                return h;
        return {};
    }

    std::optional<FallbackIndex::Choice> FallbackIndex::choose(std::string_view vertKey, std::string_view fragKey, int set) const
    {
        const auto [vt, vd] = splitShaderKey(vertKey);
        const auto [ft, fkey] = splitShaderKey(fragKey);
        const auto [fd, variant] = splitVariant(fkey);
        if (set < 0 || vt.empty() || ft.empty() || vd != fd)
            return std::nullopt;
        // Finding 1351: first the key as it is. Its source can miss for a number among the global defines alone (the
        // grass's fade distance was baked with another rounding), and its own module is then the nearest there is.
        std::vector<std::string> sets = fallbackDefineSets(fd);
        sets.insert(sets.begin(), std::string(fd));
        for (const std::string& d : sets)
        {
            std::string vh = hashFor(std::string(vt) + "|" + d, set);
            std::string fh = hashFor(std::string(ft) + "|" + d + std::string(variant), set);
            if (!vh.empty() && !fh.empty())
                return Choice{ std::move(vh), std::move(fh), d, false };
        }
        // Finding 1354: then whatever is nearest of all that is baked. Once per missed program (fallbackPair keeps it).
        const std::string head = std::string(ft) + "|";
        std::optional<Choice> best;
        int bestCost = 0;
        for (const auto& [key, entries] : mByKey)
        {
            if (key.compare(0, head.size(), head) != 0)
                continue;
            const auto [hd, hv] = splitVariant(std::string_view(key).substr(head.size()));
            if (hv != variant)
                continue;
            const int cost = nearestCost(fd, hd);
            if (cost < 0 || (best && (cost > bestCost || (cost == bestCost && hd >= best->defines))))
                continue;
            std::string vh = hashFor(std::string(vt) + "|" + std::string(hd), set);
            std::string fh = hashFor(key, set);
            if (vh.empty() || fh.empty())
                continue;
            best = Choice{ std::move(vh), std::move(fh), std::string(hd), true };
            bestCost = cost;
        }
        return best;
    }
}
