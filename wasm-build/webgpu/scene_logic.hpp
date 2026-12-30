// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-248 (WG6) / OT3-249 (WG7) / OT3-250 (WG8): the pure logic of the WebGPU scene path.
//
// BUILT ONLY WITH OMW_WEBGPU=1 (wasm-build/link-openmw.sh), like everything in this directory.
// It includes neither webgpu.h nor OSG nor GL headers and is plain C++17, so it also compiles on
// the host: test/scene_logic_test.cpp unit-tests it (server/test/webgpu-logic.test.ts runs every
// test/*_test.cpp).
//
// What lives here, and why it is apart from the device code: every decision that turns OSG/GL
// state into WebGPU state and can be wrong without a GPU to show it.
//   - GL primitive modes -> WebGPU topologies (WebGPU has no fans, quads, loops or polygons).
//   - GL vertex array types -> WebGPU vertex formats (no 3-component 8/16-bit formats).
//   - GL blend/depth/cull/polygon-offset state -> the pipeline's fixed-function state, and the
//     pipeline cache key (one pipeline per permutation x vertex layout x state x targets).
//   - Uniform packing by reflection: WGSL has no loose uniforms, so every GLSL uniform lives in a
//     block at an offset the WG5 bake reports; we write OSG's values there with WGSL's layout
//     (vec3 aligned to 16, mat3 as three padded columns, array strides rounded to 16).
//   - Texture upload plans: GL internal/pixel formats -> WebGPU formats and CPU conversions
//     (BGRA swizzle, RGB/luminance expansion, BC1/2/3 decode when the adapter or the size forbids
//     BC), mip extents and row sizes, a box-filter mip chain for uncompressed images.
//   - A per-frame ring allocator for uniforms and streamed vertices (no buffer creation per draw).
//   - The WGSL module naming contract with WG5 (OT3-247, wgsl-bake.mjs): a module is found by
//     the sha256 of the GLSL source WebGL compiles (<hash16>.<stage>.wgsl), and a template that
//     has no WebGL source (the compute ripples) by its template name.
//   - Clip-space conventions (wg_conventions.hpp, wg_shadows.hpp): standard Z everywhere (WG9 did
//     not adopt reversed-Z; the support below stays for a @reverseZ 1 corpus), y flipped into
//     render textures so their rows keep GL order.
//   - Sky and weather (WG7): the sun/moon/flash quads are 4-vertex fans on WebGL2 (indexed by the
//     primitive conversion above); osgParticle systems (rain, snow, ash, NIF emitters) become
//     camera-facing or fixed-axis quads streamed through the vertex ring; the sun's occlusion
//     queries (flash and glare) are grids of binary WebGPU occlusion queries.
//   - Water (WG8): render-target extents, the clip-plane mode, compute workgroup counts.

#pragma once

#include "wg_gllink.hpp"

#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace OmwWgpu
{
    // ---- GL enum values (from the GL/GLES specs; no GL header needed) -------------------------
    namespace Gl
    {
        // primitive modes (osg::PrimitiveSet::Mode carries the same values)
        constexpr std::uint32_t POINTS = 0x0000, LINES = 0x0001, LINE_LOOP = 0x0002, LINE_STRIP = 0x0003,
                                TRIANGLES = 0x0004, TRIANGLE_STRIP = 0x0005, TRIANGLE_FAN = 0x0006,
                                QUADS = 0x0007, QUAD_STRIP = 0x0008, POLYGON = 0x0009;
        // blend factors
        constexpr std::uint32_t ZERO = 0, ONE = 1, SRC_COLOR = 0x0300, ONE_MINUS_SRC_COLOR = 0x0301,
                                SRC_ALPHA = 0x0302, ONE_MINUS_SRC_ALPHA = 0x0303, DST_ALPHA = 0x0304,
                                ONE_MINUS_DST_ALPHA = 0x0305, DST_COLOR = 0x0306, ONE_MINUS_DST_COLOR = 0x0307,
                                SRC_ALPHA_SATURATE = 0x0308, CONSTANT_COLOR = 0x8001,
                                ONE_MINUS_CONSTANT_COLOR = 0x8002, CONSTANT_ALPHA = 0x8003,
                                ONE_MINUS_CONSTANT_ALPHA = 0x8004;
        // blend equations
        constexpr std::uint32_t FUNC_ADD = 0x8006, MIN = 0x8007, MAX = 0x8008, FUNC_SUBTRACT = 0x800A,
                                FUNC_REVERSE_SUBTRACT = 0x800B;
        // compare functions
        constexpr std::uint32_t NEVER = 0x0200, LESS = 0x0201, EQUAL = 0x0202, LEQUAL = 0x0203, GREATER = 0x0204,
                                NOTEQUAL = 0x0205, GEQUAL = 0x0206, ALWAYS = 0x0207;
        // cull / front face
        constexpr std::uint32_t FRONT = 0x0404, BACK = 0x0405, FRONT_AND_BACK = 0x0408, CW = 0x0900, CCW = 0x0901;
        // data types
        constexpr std::uint32_t BYTE = 0x1400, UNSIGNED_BYTE = 0x1401, SHORT = 0x1402, UNSIGNED_SHORT = 0x1403,
                                INT = 0x1404, UNSIGNED_INT = 0x1405, FLOAT = 0x1406, HALF_FLOAT = 0x140B,
                                DOUBLE = 0x140A;
        // packed 16-bit pixel types (OSG's DDS reader: R5G6B5, A1R5G5B5, X1R5G5B5, A4R4G4B4, X4R4G4B4)
        constexpr std::uint32_t UNSIGNED_SHORT_4_4_4_4 = 0x8033, UNSIGNED_SHORT_5_5_5_1 = 0x8034,
                                UNSIGNED_SHORT_5_6_5 = 0x8363, UNSIGNED_SHORT_5_6_5_REV = 0x8364,
                                UNSIGNED_SHORT_4_4_4_4_REV = 0x8365, UNSIGNED_SHORT_1_5_5_5_REV = 0x8366;
        // pixel formats
        constexpr std::uint32_t DEPTH_COMPONENT = 0x1902, RED = 0x1903, ALPHA = 0x1906, RGB = 0x1907, RGBA = 0x1908,
                                LUMINANCE = 0x1909, LUMINANCE_ALPHA = 0x190A, BGR = 0x80E0, BGRA = 0x80E1,
                                RG = 0x8227, DEPTH_STENCIL = 0x84F9;
        // sized internal formats
        constexpr std::uint32_t RGB8 = 0x8051, RGBA8 = 0x8058, SRGB8 = 0x8C41, SRGB8_ALPHA8 = 0x8C43, R8 = 0x8229,
                                RG8 = 0x822B, R16F = 0x822D, R32F = 0x822E, RG16F = 0x822F, RGBA32F = 0x8814,
                                RGB32F = 0x8815, RGBA16F = 0x881A, RGB16F = 0x881B, R11F_G11F_B10F = 0x8C3A,
                                DEPTH_COMPONENT16 = 0x81A5, DEPTH_COMPONENT24 = 0x81A6,
                                DEPTH_COMPONENT32 = 0x81A7, DEPTH_COMPONENT32F = 0x8CAC,
                                DEPTH24_STENCIL8 = 0x88F0, DEPTH32F_STENCIL8 = 0x8CAD;
        // OT3-959: more internal formats without an alpha channel (glFormatSamplesOpaqueAlpha).
        constexpr std::uint32_t R3_G3_B2 = 0x2A10, RGB4 = 0x804F, RGB5 = 0x8050, RGB10 = 0x8052, RGB12 = 0x8053,
                                RGB16 = 0x8054, RGB565 = 0x8D62, SRGB = 0x8C40, RGB8_SNORM = 0x8F96,
                                RGB9_E5 = 0x8C3D, RG32F = 0x8230, LUMINANCE4 = 0x803F, LUMINANCE8 = 0x8040,
                                LUMINANCE12 = 0x8041, LUMINANCE16 = 0x8042, COMPRESSED_RGB = 0x84ED;
        // S3TC (EXT_texture_compression_s3tc and _srgb)
        constexpr std::uint32_t COMPRESSED_RGB_S3TC_DXT1 = 0x83F0, COMPRESSED_RGBA_S3TC_DXT1 = 0x83F1,
                                COMPRESSED_RGBA_S3TC_DXT3 = 0x83F2, COMPRESSED_RGBA_S3TC_DXT5 = 0x83F3,
                                COMPRESSED_SRGB_S3TC_DXT1 = 0x8C4C, COMPRESSED_SRGB_ALPHA_S3TC_DXT1 = 0x8C4D,
                                COMPRESSED_SRGB_ALPHA_S3TC_DXT3 = 0x8C4E, COMPRESSED_SRGB_ALPHA_S3TC_DXT5 = 0x8C4F;
        // texture filters / wraps
        constexpr std::uint32_t NEAREST = 0x2600, LINEAR = 0x2601, NEAREST_MIPMAP_NEAREST = 0x2700,
                                LINEAR_MIPMAP_NEAREST = 0x2701, NEAREST_MIPMAP_LINEAR = 0x2702,
                                LINEAR_MIPMAP_LINEAR = 0x2703, REPEAT = 0x2901, CLAMP = 0x2900,
                                CLAMP_TO_EDGE = 0x812F, CLAMP_TO_BORDER = 0x812D, MIRRORED_REPEAT = 0x8370;
    }

    // ---- hashing ------------------------------------------------------------------------------
    // FNV-1a 64. Also the WGSL module key's source hash; the WG5 bake must compute the same one
    // (vectors in test/scene_logic_test.cpp: "" -> cbf29ce484222325, "a" -> af63dc4c8601ec8c).
    std::uint64_t fnv1a64(const void* data, std::size_t size, std::uint64_t seed = 0xcbf29ce484222325ull);
    inline std::uint64_t fnv1a64(std::string_view s)
    {
        return fnv1a64(s.data(), s.size());
    }
    std::string hex16(std::uint64_t v);
    // SHA-256 (FIPS 180-4), lower-case hex. wgsl-bake.mjs names a module by the first 16 hex
    // digits of the sha256 of the captured GLSL source; the engine hashes the same text.
    std::string sha256Hex(std::string_view data);

    // ---- primitives ---------------------------------------------------------------------------
    // Mirrors GPUPrimitiveTopology. Unsupported: nothing WebGPU can draw (an unknown GL mode).
    enum class Topology : std::uint8_t
    {
        PointList,
        LineList,
        LineStrip,
        TriangleList,
        TriangleStrip,
        Unsupported,
    };

    // The topology a GL mode is drawn with on WebGPU. Fans, polygons and quads become triangle
    // lists, line loops become line lists (convertIndices builds the index list); the rest map 1:1.
    Topology topologyFor(std::uint32_t glMode);
    // True when the GL mode needs convertIndices (no WebGPU equivalent).
    bool needsIndexConversion(std::uint32_t glMode);
    // Appends to `out` the indices that draw `count` vertices of `glMode` as topologyFor(glMode).
    // `in` is the GL index list (DrawElements) or null for consecutive vertices from `first`
    // (DrawArrays). For a mode that needs no conversion it copies the indices through.
    // Incomplete trailing primitives are dropped, as GL does.
    void convertIndices(
        std::uint32_t glMode, const std::uint32_t* in, std::uint32_t first, std::uint32_t count,
        std::vector<std::uint32_t>& out);
    // Index format for a draw: WebGPU has only uint16 and uint32 (uint8 lists are widened).
    enum class IndexFormat : std::uint8_t
    {
        Undefined,
        Uint16,
        Uint32,
    };
    IndexFormat indexFormatFor(std::uint32_t maxIndex);

    // ---- vertex formats -----------------------------------------------------------------------
    // Mirrors GPUVertexFormat (the subset OSG arrays produce).
    enum class VertexFormat : std::uint8_t
    {
        Invalid,
        Float32,
        Float32x2,
        Float32x3,
        Float32x4,
        Float16x2,
        Float16x4,
        Unorm8x2,
        Unorm8x4,
        Snorm8x2,
        Snorm8x4,
        Uint8x2,
        Uint8x4,
        Sint8x2,
        Sint8x4,
        Unorm16x2,
        Unorm16x4,
        Snorm16x2,
        Snorm16x4,
        Uint16x2,
        Uint16x4,
        Sint16x2,
        Sint16x4,
        Uint32,
        Uint32x2,
        Uint32x3,
        Uint32x4,
        Sint32,
        Sint32x2,
        Sint32x3,
        Sint32x4,
    };
    struct VertexFormatPlan
    {
        VertexFormat format = VertexFormat::Invalid;
        // The array has no WebGPU format as is (an 8/16-bit vec3 or scalar, doubles): convert it
        // on the CPU to Float32 x components (normalising if `normalized`) before upload.
        bool widenToFloat = false;
        std::uint32_t components = 0;
        std::uint32_t byteSize = 0; // of one element after any widening
    };
    VertexFormatPlan vertexFormatFor(std::uint32_t glType, std::uint32_t components, bool normalized);
    // Widen `count` elements of (glType, components) at `src` to floats in `dst` (count*components).
    bool widenToFloat(
        std::uint32_t glType, std::uint32_t components, bool normalized, const void* src, std::size_t count,
        float* dst);

    // ---- fixed-function state -> pipeline state -----------------------------------------------
    enum class BlendFactor : std::uint8_t
    {
        Zero,
        One,
        Src,
        OneMinusSrc,
        SrcAlpha,
        OneMinusSrcAlpha,
        Dst,
        OneMinusDst,
        DstAlpha,
        OneMinusDstAlpha,
        SrcAlphaSaturated,
        Constant,
        OneMinusConstant,
    };
    enum class BlendOp : std::uint8_t
    {
        Add,
        Subtract,
        ReverseSubtract,
        Min,
        Max,
    };
    enum class CompareFunc : std::uint8_t
    {
        Never,
        Less,
        Equal,
        LessEqual,
        Greater,
        NotEqual,
        GreaterEqual,
        Always,
    };
    enum class CullMode : std::uint8_t
    {
        None,
        Front,
        Back,
    };
    enum class FrontFace : std::uint8_t
    {
        CCW,
        CW,
    };

    // The GL state of one draw as osg::State last applied it (the bridge reads it there).
    // Defaults are GL's initial state.
    struct GlDrawState
    {
        bool blend = false;
        std::uint32_t srcRGB = Gl::ONE, dstRGB = Gl::ZERO, srcAlpha = Gl::ONE, dstAlpha = Gl::ZERO;
        std::uint32_t eqRGB = Gl::FUNC_ADD, eqAlpha = Gl::FUNC_ADD;
        bool depthTest = false;
        bool depthWrite = true;
        std::uint32_t depthFunc = Gl::LESS;
        bool cull = false;
        std::uint32_t cullFace = Gl::BACK;
        std::uint32_t frontFace = Gl::CCW;
        std::array<bool, 4> colorMask{ true, true, true, true };
        bool polygonOffset = false;
        float offsetFactor = 0.f;
        float offsetUnits = 0.f;
        bool alphaToCoverage = false;
        // glDepthRange (osg::Depth zNear/zFar). Only the sun's occlusion query pins it (skyutil.cpp
        // createOcclusionQueryNode: zNear = zFar = the far plane, WG7); WebGPU has it per draw as the
        // viewport's minDepth/maxDepth (viewportDepthRange).
        float depthNear = 0.f, depthFar = 1.f;
    };

    // OT3-1029 (round 8): two draws' fixed-function state are the same (every field: what
    // derivePipelineState and the depth range read, and the rest).
    inline bool sameGlState(const GlDrawState& a, const GlDrawState& b)
    {
        return a.blend == b.blend && a.srcRGB == b.srcRGB && a.dstRGB == b.dstRGB && a.srcAlpha == b.srcAlpha
            && a.dstAlpha == b.dstAlpha && a.eqRGB == b.eqRGB && a.eqAlpha == b.eqAlpha && a.depthTest == b.depthTest
            && a.depthWrite == b.depthWrite && a.depthFunc == b.depthFunc && a.cull == b.cull && a.cullFace == b.cullFace
            && a.frontFace == b.frontFace && a.colorMask == b.colorMask && a.polygonOffset == b.polygonOffset
            && a.offsetFactor == b.offsetFactor && a.offsetUnits == b.offsetUnits && a.alphaToCoverage == b.alphaToCoverage
            && a.depthNear == b.depthNear && a.depthFar == b.depthFar;
    }

    // OT3-922: the depth function GL applied for an osg::Depth. SceneUtil::AutoDepth (which
    // ReplaceDepthVisitor puts in place of every scene osg::Depth) applies the mirrored function
    // when AutoDepth::isReversed() (depth.hpp getReversedDepthFunction: LESS <-> GREATER, LEQUAL
    // <-> GEQUAL, the rest unchanged); `autoDepthReversed` is that case.
    std::uint32_t appliedDepthFunction(std::uint32_t glFunc, bool autoDepthReversed);

    struct BlendComponent
    {
        BlendOp op = BlendOp::Add;
        BlendFactor src = BlendFactor::One;
        BlendFactor dst = BlendFactor::Zero;
    };
    struct PipelineState
    {
        bool blend = false;
        BlendComponent color, alpha;
        std::uint8_t writeMask = 0xF; // GPUColorWrite bits: R=1 G=2 B=4 A=8
        bool depthWrite = true;
        CompareFunc depthCompare = CompareFunc::Always;
        std::int32_t depthBias = 0;
        float depthBiasSlopeScale = 0.f;
        CullMode cull = CullMode::None;
        FrontFace frontFace = FrontFace::CCW;
        bool alphaToCoverage = false;
        // FRONT_AND_BACK culling: GL draws nothing (points/lines still draw, but OpenMW never
        // relies on it); the recorder drops the draw.
        bool drawsNothing = false;
    };
    BlendFactor blendFactorFor(std::uint32_t glFactor);
    BlendOp blendOpFor(std::uint32_t glEquation);
    CompareFunc compareFor(std::uint32_t glFunc);
    // How a pass maps GL clip space (wg_conventions.hpp, wg_shadows.hpp DepthConvention).
    struct PassConvention
    {
        // Reversed-Z (off: WG9 did not adopt it, wg_shadows.hpp sceneDepthConvention): the
        // projection maps near to 1, the depth clear is 0, and every depth comparison is mirrored
        // (LESS -> GREATER).
        bool reversedZ = false;
        // Rendering into a texture: clip y is negated so texel rows keep GL order; that mirrors
        // the screen-space winding, so the front face swaps (CCW <-> CW).
        bool flipY = false;
    };
    // GL -> WebGPU fixed-function state. `hasDepth` is false for a target without depth (GL then
    // neither tests nor writes). Depth bias is zeroed for point/line topologies, which WebGPU
    // rejects with a bias, and negated under reversed-Z. GL MIN/MAX ignore the factors; WebGPU
    // requires them to be One.
    PipelineState derivePipelineState(
        const GlDrawState& gl, Topology topology, bool hasDepth, const PassConvention& convention = {});
    CompareFunc mirrorCompare(CompareFunc c);
    // Negates clip y of a GL-layout (column-major, as osg::Matrix::ptr() hands it to GL) 4x4.
    void flipClipY(float m[16]);

    // ---- textures -----------------------------------------------------------------------------
    // Mirrors GPUTextureFormat (the subset the scene uses).
    enum class TexFormat : std::uint8_t
    {
        Undefined,
        R8Unorm,
        RG8Unorm,
        RGBA8Unorm,
        RGBA8UnormSrgb,
        BGRA8Unorm,
        BGRA8UnormSrgb,
        R16Float,
        RG16Float,
        RGBA16Float,
        R32Float,
        RGBA32Float,
        RG11B10Ufloat,
        BC1RGBAUnorm,
        BC1RGBAUnormSrgb,
        BC2RGBAUnorm,
        BC2RGBAUnormSrgb,
        BC3RGBAUnorm,
        BC3RGBAUnormSrgb,
        Depth16Unorm,
        Depth24Plus,
        Depth24PlusStencil8,
        Depth32Float,
        Depth32FloatStencil8,
    };
    struct BlockInfo
    {
        std::uint32_t width = 1, height = 1, bytes = 0;
    };
    BlockInfo blockInfo(TexFormat f);
    bool isCompressed(TexFormat f);
    bool isDepth(TexFormat f);
    bool hasStencil(TexFormat f);
    // OT3-248: the format of the view a texture is SAMPLED through. A depth-stencil texture is
    // sampled through its depth aspect alone, and a DepthOnly view must name that aspect's format
    // (Depth24PlusStencil8 -> Depth24Plus, Depth32FloatStencil8 -> Depth32Float): naming the
    // texture's own format is a validation error ("The view format (Depth24PlusStencil8) is not
    // compatible with TextureAspect::DepthOnly", s988 at 17eabffd), which invalidates the view, every
    // bind group made with it and the frame's command buffer. Every other format is its own.
    TexFormat sampledViewFormat(TexFormat f);
    const char* formatName(TexFormat f);

    // CPU work before an upload.
    enum class Conversion : std::uint8_t
    {
        None,
        BgraToRgba,
        BgrToRgba,
        RgbToRgba,
        LuminanceToRgba,
        LuminanceAlphaToRgba,
        AlphaToRgba,
        // An RGB internal format fed 4-channel bytes (OSG's DDS X8R8G8B8, which imagemanager.cpp
        // swizzles to RGBA on the web): GL ignores the 4th byte, so alpha is forced to 255.
        RgbxToRgba,
        BgrxToRgba,
        // Packed 16-bit texels (little-endian u16) expanded to RGBA8 by bit replication.
        Rgb565ToRgba, // RGB + UNSIGNED_SHORT_5_6_5: R in bits 15-11, B in 4-0 (DDS R5G6B5)
        Argb1555ToRgba, // DDS A1R5G5B5: A bit 15, R 14-10, G 9-5, B 4-0 (BGRA + _1_5_5_5_REV)
        Xrgb1555ToRgba, // the same with alpha forced to 255 (X1R5G5B5, or an RGB internal format)
        Argb4444ToRgba, // DDS A4R4G4B4: A 15-12, R 11-8, G 7-4, B 3-0 (BGRA + _4_4_4_4_REV)
        Xrgb4444ToRgba,
        Rgba5551ToRgba, // RGBA + UNSIGNED_SHORT_5_5_5_1 (GLES): R 15-11, G 10-6, B 5-1, A bit 0
        Rgba4444ToRgba, // RGBA + UNSIGNED_SHORT_4_4_4_4 (GLES): R 15-12, G 11-8, B 7-4, A 3-0
        DecodeBC1,
        DecodeBC1NoAlpha, // COMPRESSED_RGB_S3TC_DXT1: the "transparent" index is opaque black
        DecodeBC2,
        DecodeBC3,
        Unsupported,
    };
    struct UploadPlan
    {
        TexFormat format = TexFormat::Undefined;
        Conversion conversion = Conversion::Unsupported;
        // The image carries its own mips (DDS) or must get a CPU box-filter chain.
        bool generateMips = false;
        // OT3-959: the GL internal format has no alpha (glFormatSamplesOpaqueAlpha) and the CPU
        // conversion's RGBA8 output may carry the source's: the uploader sets every alpha to 255
        // (forceOpaqueAlpha8) before writing, so the texture samples alpha 1 as GL's does.
        bool forceOpaque = false;
        std::string reason; // when Unsupported or a decode fallback: why (logged once per reason)
    };
    // `internalFormat`, `pixelFormat`, `dataType` as osg::Image reports them. `bcAvailable`:
    // the device has texture-compression-bc. BC needs the base level to be a multiple of 4 in
    // both dimensions; otherwise, or without the feature, it decodes to RGBA8 on the CPU.
    // A BC image without stored mips uploads one level, natively (GPU mip generation is not
    // possible on compressed data; the WebGL2 path's OSG patch drops such a texture's min filter
    // to LINEAR, which a one-level texture samples identically); only the CPU decode adds a
    // box-filter chain, because it has the RGBA8 in hand.
    // `bc1Opaque`: the caller scanned a COMPRESSED_RGB_S3TC_DXT1 image (bc1PunchThroughPixels)
    // and no texel selects the 3-colour mode's index 3, so bc1-rgba-unorm samples it exactly as
    // GL does. Without it an RGB DXT1 image decodes: there that index is opaque black in GL and
    // transparent black in bc1-rgba-unorm. OSG's DDS reader reports every DXT1 file without
    // DDPF_ALPHAPIXELS as RGB DXT1, which is most of Morrowind's DXT1 textures.
    UploadPlan planUpload(std::uint32_t internalFormat, std::uint32_t pixelFormat, std::uint32_t dataType,
        std::uint32_t width, std::uint32_t height, bool imageHasMips, bool wantsMips, bool bcAvailable,
        bool bc1Opaque = false);
    // Texels (inside width x height; the padding of a partial block is never sampled) of one BC1
    // level that select index 3 of a 3-colour block (c0 <= c1). Short data counts its whole
    // blocks only.
    std::size_t bc1PunchThroughPixels(const std::uint8_t* data, std::size_t size, std::uint32_t width,
        std::uint32_t height);
    // True for the S3TC enums whose blocks are BC1 without alpha (RGB DXT1, sRGB DXT1).
    bool isRgbDxt1(std::uint32_t glFormat);
    // Format for a render target (RTT attachment) from the GL internal format; Undefined if none.
    TexFormat renderTargetFormat(std::uint32_t glInternalFormat);

    // ---- alpha of formats without one (OT3-959) ----------------------------------------------
    // GL samples alpha = 1 from a texture whose internal format has no alpha channel (RGB, RGB8,
    // SRGB8, RGB565, RGB16F, R11F_G11F_B10F, luminance, R/RG, RGB DXT1, the legacy component
    // counts 1 and 3, ...), whatever bytes were uploaded or what a pass wrote or cleared into it.
    bool glFormatSamplesOpaqueAlpha(std::uint32_t glInternalFormat);
    // The WebGPU format stores an alpha channel (rgba8/bgra8/rgba16f/rgba32f, BC): what it samples
    // is what was stored. r8/rg8/r16f/rg11b10 and the rest sample alpha 1 by themselves.
    bool texFormatHasAlpha(TexFormat f);
    // True when the WebGPU stand-in for a GL format must be kept at alpha 1 by the bridge: GL
    // has no alpha there, the stand-in does. Images: the upload forces alpha 255 (planUpload's
    // forceOpaque). Render targets (and image-less textures, which are allocated as one): the
    // texture is created cleared to opaque black, every clear of it uses alpha 1
    // (targetClearAlpha) and no pipeline writes its alpha (targetWriteMask), so the stored alpha
    // stays 1 and sampling, blending against DST_ALPHA and reading it back see 1, as in GL.
    bool forcesOpaqueAlpha(std::uint32_t glInternalFormat, TexFormat standIn);
    // GPUColorWrite mask of one colour target: alpha (8) dropped when the target is held opaque.
    inline std::uint8_t targetWriteMask(std::uint8_t writeMask, bool opaqueAlpha)
    {
        return static_cast<std::uint8_t>(opaqueAlpha ? (writeMask & 0x7u) : writeMask);
    }
    inline double targetClearAlpha(double alpha, bool opaqueAlpha)
    {
        return opaqueAlpha ? 1.0 : alpha;
    }
    // The GL internal format an image texture is allocated with: the texture's own when it set
    // one (osg::Texture::USE_USER_DEFINED_FORMAT, non-zero), else the image's.
    inline std::uint32_t uploadInternalFormat(std::uint32_t imageInternal, std::uint32_t textureInternal,
        bool userDefined)
    {
        return userDefined && textureInternal != 0 ? textureInternal : imageInternal;
    }
    // Sets the alpha of `pixels` tightly packed RGBA8 texels to 255.
    void forceOpaqueAlpha8(std::uint8_t* rgba, std::size_t pixels);

    std::uint32_t mipLevelCount(std::uint32_t w, std::uint32_t h);

    // ---- terrain composite maps (OT3-248 WG6, Terrain::CompositeMapRenderer) ----------------
    // A composite map is an imageless RGBA8 Texture2D (chunkmanager.cpp createCompositeMapRTT)
    // that CompositeMapRenderer::compile draws its layer passes into, a few per frame under the
    // GL renderer's time budget, and whose mip chain the web engine rebuilds once level 0 is
    // finished (OT3-917, compositemaprenderer.cpp). Its sampler minifies with mips
    // (applyFilterSettings), so the WebGPU texture carries the whole chain only for such a target;
    // every other render target keeps one level.
    std::uint32_t renderTargetMipLevels(bool fillsOwnMips, bool samplerMipmapped, std::uint32_t w, std::uint32_t h);
    struct CompositePassPlan
    {
        bool record = false;       // something left to draw
        bool clear = false;        // the first pass over a fresh map: GL's zero-initialised level 0
        bool complete = false;     // the last pass: compile() drops the drawables
        bool generateMips = false; // ... and OT3-917's glGenerateMipmap runs on the finished level 0
    };
    // compiledBefore: CompositeMap::mCompiled when compile() starts; total: mDrawables.size().
    // compile() records every remaining pass in one go (the budget is per map, in drawImplementation).
    CompositePassPlan planCompositePass(std::size_t compiledBefore, std::size_t total, bool samplerMipmapped);
    // terrain_composite.vert writes gl_ModelViewMatrix * gl_Vertex with no projection, so the
    // texture pass's y flip (wg_conventions.hpp: rows stay in GL order) goes into the model-view
    // matrix the draw is given. OSG row-vector order (v * M): negating column 1 negates clip y.
    template <typename T>
    void flipClipYColumn(T* m16)
    {
        for (int r = 0; r < 4; ++r)
            m16[r * 4 + 1] = -m16[r * 4 + 1];
    }
    std::uint32_t mipExtent(std::uint32_t base, std::uint32_t level);
    // Bytes in one row of blocks / one level, for writeTexture's layout.
    std::uint32_t bytesPerRow(TexFormat f, std::uint32_t width);
    std::uint32_t rowsPerImage(TexFormat f, std::uint32_t height);
    std::size_t levelByteSize(TexFormat f, std::uint32_t width, std::uint32_t height);
    // copyTextureToBuffer needs 256-byte aligned rows (WG12 readback uses it too).
    constexpr std::uint32_t kCopyRowAlignment = 256;
    inline std::uint32_t alignUp(std::uint32_t v, std::uint32_t a)
    {
        return (v + a - 1) / a * a;
    }
    inline std::uint64_t alignUp64(std::uint64_t v, std::uint64_t a)
    {
        return (v + a - 1) / a * a;
    }

    // Converts `src` (width x height, layout per `c`) to tightly packed RGBA8 in `dst`
    // (width*height*4). For the BC decodes `src` is the level's block data.
    bool convertToRgba8(Conversion c, const std::uint8_t* src, std::size_t srcSize, std::uint32_t width,
        std::uint32_t height, std::uint8_t* dst);
    // 2x2 box filter, RGBA8 -> next mip (odd sizes clamp at the edge). dst is mipExtent^2*4.
    void downsampleRgba8(const std::uint8_t* src, std::uint32_t w, std::uint32_t h, std::uint8_t* dst);

    // Sampler state from GL filter/wrap values.
    enum class AddressMode : std::uint8_t
    {
        Repeat,
        MirrorRepeat,
        ClampToEdge,
    };
    enum class FilterMode : std::uint8_t
    {
        Nearest,
        Linear,
    };
    struct SamplerDesc
    {
        AddressMode u = AddressMode::Repeat, v = AddressMode::Repeat, w = AddressMode::Repeat;
        FilterMode mag = FilterMode::Linear, min = FilterMode::Linear, mip = FilterMode::Linear;
        bool mipmapped = true;
        std::uint16_t maxAnisotropy = 1;
        std::uint32_t key() const;
    };
    // The sampler a `nonfiltering` binding needs: WebGPU rejects a linear filter on it.
    SamplerDesc nonFilteringSampler(SamplerDesc s);
    // The texture unit a reflected texture or sampler reads: the value of the GLSL sampler
    // uniform of that name when the draw has one (OpenMW sets each map's unit per material, so
    // the WG5 bake cannot know it), else the bake's `unit` (wgsl-bake.mjs numbers them in
    // declaration order).
    std::uint32_t textureUnitFor(std::uint32_t reflectedUnit, bool haveUniform, std::int32_t uniformValue);
    // CLAMP_TO_BORDER has no WebGPU equivalent: edge clamp (what the WebGL2 path already does).
    // WebGPU requires all three filters linear for anisotropy > 1; it is dropped otherwise.
    SamplerDesc samplerFor(std::uint32_t minFilter, std::uint32_t magFilter, std::uint32_t wrapS,
        std::uint32_t wrapT, std::uint32_t wrapR, float maxAnisotropy);

    // ---- uniforms by reflection (the WG5 <-> WG6 contract) ------------------------------------
    // GLSL types after WG5 lowered them to host-shareable WGSL (bool -> u32).
    enum class UType : std::uint8_t
    {
        Invalid,
        Float,
        Vec2,
        Vec3,
        Vec4,
        Int,
        IVec2,
        IVec3,
        IVec4,
        UInt,
        Bool,
        Mat3,
        Mat4,
    };
    UType parseUType(std::string_view s);
    struct Layout
    {
        std::uint32_t align = 0, size = 0;
    };
    // WGSL uniform address space layout of one element.
    Layout uniformLayout(UType t);
    // Stride of an array element in the uniform address space (rounded up to 16).
    std::uint32_t uniformArrayStride(UType t);
    // Lays out members in declaration order; returns offsets and writes the block size
    // (rounded to the block alignment, at least 16). For a WG5 bake that wants our layout.
    std::vector<std::uint32_t> layoutBlock(
        const std::vector<std::pair<UType, std::uint32_t>>& members, std::uint32_t& blockSize);

    struct ReflectedUniform
    {
        std::string name;
        std::uint32_t group = 0, binding = 0, offset = 0;
        UType type = UType::Invalid;
        std::uint32_t arrayCount = 0; // 0 = not an array
    };
    enum class TextureDim : std::uint8_t
    {
        D2,
        D2Array,
        Cube,
        D3,
    };
    enum class TextureSample : std::uint8_t
    {
        Float,
        UnfilterableFloat,
        Depth,
        Uint,
        Sint,
    };
    // OT3-984: whether a texture of format `f` may be bound where the layout declares `declared`
    // (WebGPU's sample-type compatibility, which GL does not have: GL samples a depth texture
    // through any sampler2D). A depth format is Depth or UnfilterableFloat only; a colour format
    // (every one TexFormat has is float or unorm; float32 filters with float32-filterable, which the
    // device requests) is Float or UnfilterableFloat, never Depth, Uint or Sint. Undefined (no texture
    // made yet) is not judged. A binding this refuses would invalidate the bind group and, with it,
    // the frame's command buffer ("None of the supported sample types (UnfilterableFloat|Depth) of
    // [Texture "omw-rtt"] match the expected sample types (Float)", s992 on 79e64d78).
    bool sampleTypeAccepts(TextureSample declared, TexFormat f);
    // OT3-1012: whether WebGL2 reads this texture as INCOMPLETE, i.e. (0,0,0,1) at every texel.
    // GLES 3.0 section 3.8.13: a depth or depth-stencil texture whose TEXTURE_COMPARE_MODE is NONE
    // (shadowCompare 0) is incomplete unless its magnification filter is NEAREST and its
    // minification filter NEAREST or NEAREST_MIPMAP_NEAREST. RTTNode gives its depth attachments
    // LINEAR (sceneutil/rtt.cpp), so on WebGL2 water.frag's refractionDepthMap reads 0, the far
    // plane under the web's reverse-Z: the water never finds a shore (full depth tint, no shore
    // fade, no bump suppression). WebGPU binds the real depth through a nearest sampler, and drew
    // the shore WebGL2 never shows (s989 seyda-neen grazing on b7c67860). For GL parity the scene
    // binds what WebGL2 reads instead (glIncompleteTexture). Only a texture GL samples as a colour
    // (`declared` not Depth: a comparison sampler binds a compare-mode texture), and only a format
    // that exists (Undefined is not judged). Precipitation occlusion's orthoDepthMap (LINEAR
    // DEPTH_COMPONENT24) is the same on WebGL2; the post depth targets are NEAREST (OT3-962).
    bool glReadsIncompleteDepth(TextureSample declared, TexFormat f, std::uint32_t shadowCompare, const SamplerDesc& s);
    // The WGSL/reflect word for a sample type (float, unfilterable, depth, uint, sint).
    const char* sampleTypeName(TextureSample s);
    struct ReflectedTexture
    {
        std::string name;
        std::uint32_t group = 0, binding = 0, unit = 0;
        TextureDim dim = TextureDim::D2;
        TextureSample sample = TextureSample::Float;
    };
    struct ReflectedSampler
    {
        std::string name;
        std::uint32_t group = 0, binding = 0, unit = 0;
        bool comparison = false;
        // `nonfiltering`: pairs with an `unfilterable` texture (a depth texture read through a
        // GLSL sampler2D); the layout entry is NonFiltering and the sampler must filter nearest.
        bool nonFiltering = false;
    };
    enum class StorageAccess : std::uint8_t
    {
        Write,
        Read,
        ReadWrite,
    };
    struct ReflectedStorageTexture
    {
        std::string name;
        std::uint32_t group = 0, binding = 0, unit = 0;
        TexFormat format = TexFormat::RGBA16Float;
        StorageAccess access = StorageAccess::Write;
    };
    struct ReflectedBlock
    {
        std::uint32_t group = 0, binding = 0, size = 0;
    };
    // OSG vertex input slots (with vertex-attribute aliasing: osg_Vertex is 0, osg_Normal 2,
    // osg_Color 3, osg_MultiTexCoord<n> 8+n; generic attributes keep their index).
    enum class VertexSlot : std::uint8_t
    {
        Position,
        Normal,
        Color,
        SecondaryColor,
        FogCoord,
        TexCoord, // + index
        Attrib, // + index
    };
    struct ReflectedVertexInput
    {
        std::uint32_t location = 0;
        VertexSlot slot = VertexSlot::Position;
        std::uint32_t index = 0;
        std::string name;
    };
    struct Reflection
    {
        int version = 0;
        std::string stage; // vertex | fragment | compute
        std::string entry = "main";
        std::array<std::uint32_t, 3> workgroup{ 1, 1, 1 }; // compute only
        std::vector<ReflectedBlock> blocks;
        std::vector<ReflectedUniform> uniforms;
        std::vector<ReflectedTexture> textures;
        std::vector<ReflectedSampler> samplers;
        std::vector<ReflectedStorageTexture> storageTextures;
        std::vector<ReflectedVertexInput> inputs;
        bool writesClipDistances = false;
    };
    // Parses the `.reflect` sidecar of a WGSL module (format in docs/WEBGPU.md "WG5 <-> WG6
    // module contract"). Unknown directives are an error: a newer bake must bump the version.
    bool parseReflection(std::string_view text, Reflection& out, std::string& error);
    // OT3-2219: the uniforms and samplers of a module its WGSL reads, added to `out` (once each) with their
    // GL types, as a linked GL program lists its active ones (wg_gllink.hpp).
    void namesRead(const Reflection& r, std::string_view wgsl, std::vector<omw::wg::gllink::Name>& out);

    // Writes `count` source values into a block at `offset` with WGSL layout. Floats come as
    // floats; matrices as GL hands them to glUniformMatrix*fv (column-major, 9 or 16 floats per
    // element). Ints/uints/bools come as int32. Array elements beyond `count` are zeroed.
    // Returns false (and writes nothing) if the write would overrun `blockSize`.
    bool packUniformFloats(const ReflectedUniform& u, const float* values, std::size_t valueCount,
        std::uint8_t* block, std::uint32_t blockSize);
    bool packUniformInts(const ReflectedUniform& u, const std::int32_t* values, std::size_t valueCount,
        std::uint8_t* block, std::uint32_t blockSize);
    // Scalars per element for a source type (a vec3 is 3, a mat3 is 9).
    std::uint32_t scalarsPerElement(UType t);
    bool isIntegerType(UType t);

    // ---- WGSL module naming (the WG5 <-> WG6 contract) ----------------------------------------
    // osg::Shader names are "<counter> <templateName>" (ShaderManager::getShader); returns the
    // template name ("compatibility/objects.vert"), or the input when it has no counter prefix.
    std::string templateNameFromShaderName(std::string_view shaderName);
    // "vert", "frag" or "comp" from the template's extension (wgsl-bake.mjs STAGES), else "".
    std::string stageOfTemplate(std::string_view templateName);
    // OT3-248: the source OSG hands to glShaderSource when the shader imports StateSet defines
    // (`#pragma import_defines`, e.g. objects.frag's FORCE_OPAQUE for the character preview and
    // DISTORTION for the distortion bin): `defineStr` is osg::State::getDefineString() for the
    // shader ("#define FORCE_OPAQUE 1\n", empty when none is set), inserted as
    // deps/src/osg Shader.cpp PerContextShader::compileShader does: CRLF -> " \n", the first
    // "#version" line (after leading blanks) moved in front of the defines and commented out in
    // place; without a #version line the defines go first. Empty `defineStr`: unchanged. The
    // concatenation is what WebGL compiles, so the module hash (and permutations.mjs
    // withOsgDefines) is taken over it.
    std::string withShaderDefines(std::string source, std::string_view defineStr);
    // Candidate module paths, best first, relative to the WGSL root (/resources/shaders/wgsl):
    //   1. <hash16>.<stage>.clip.wgsl    (only when `clipDistances`; writes clip_distances, WG8)
    //   2. <hash16>.<stage>.wgsl          wgsl-bake.mjs output for this exact WebGL source
    //   3. templates/<template>[.clip].wgsl  a template with no WebGL source (compute ripples)
    // `hash16` is the first 16 hex digits of sha256(source as WebGL compiles it); empty skips 1-2.
    // Each module has a `<path>.reflect` sidecar (parseReflection).
    // `stage` ("vert"/"frag"/"comp", from the osg::Shader type) names the stage when the template
    // name has no extension: omwfx passes are named after the pass ("main"), and without it their
    // hashed modules were never looked up (OT3-248: "wgsl miss: main <hash>" with the module baked).
    std::vector<std::string> wgslModuleCandidates(
        std::string_view templateName, std::string_view hash16, bool clipDistances, std::string_view stage = {});

    // ---- nearest baked key (OT3-1801, coverage gap 7) -------------------------------------------
    // A scene shader whose exact source the bake lacks used to draw nothing for the whole session.
    // permutations.mjs records every ShaderManager key it expands, per global define set
    // (GLOBAL_DEFINE_SETS index), and wgsl-bake.mjs writes the translated ones to wgsl/out/fallback.idx,
    // one "<set>\t<hash16>\t<key>" line each. The engine tags each ShaderManager shader with its key
    // (osg user value "omwKey"). On a miss the bridge drops optional defines in a fixed order until the
    // vertex AND fragment keys of one set both exist (the pair must come from one program: varyings),
    // in the set the session's hits come from. The look degrades (no relief, no glow) instead of a hole.
    // Order: alphaToCoverage, specular, gloss, normal (with reconstructNormalZ/parallax/follows),
    // detail, dark, decal, env, bump, emissive, glow; each step keeps the earlier drops.
    std::vector<std::string> fallbackDefineSets(std::string_view defines);
    // Finding 1354 (OT3-2659): how far the baked `have` is from the asked `want` ("a=1|b=0" lists), or -1 when a
    // draw of `want` cannot use it. For a key the drops above do not reach: a campfire's smoke that adds AND tests
    // alpha was baked neither way together, and that one mesh sent the tab to WebGL2. A shader that needs what the
    // draw does not bring (a map, a soft edge's depth, an alpha reference, a texture matrix) is refused; one that
    // leaves something out costs what the player sees of it.
    int nearestCost(std::string_view want, std::string_view have);
    // The StateSet defines OSG put before a source, as the end of its key: "#define FORCE_OPAQUE 1\n" -> "|#FORCE_OPAQUE=1".
    std::string variantKey(std::string_view defineStr);
    // The defines of a key that are on, for a log line: "additiveBlending alphaFunc=516 diffuseMap particle".
    std::string shortKey(std::string_view key);
    // "compatibility/objects.frag|a=1|b=0" -> {"compatibility/objects.frag", "a=1|b=0"}
    std::pair<std::string_view, std::string_view> splitShaderKey(std::string_view key);
    class FallbackIndex
    {
    public:
        // Returns the number of lines read; malformed lines are skipped.
        std::size_t parse(std::string_view text);
        bool empty() const { return mByKey.empty(); }
        // The global define set a baked hash belongs to (-1 when it is not in the index), and whether it is in no
        // other: a vertex shader that reads no light setting is the same source in several sets.
        int setOf(std::string_view hash16) const;
        bool oneSet(std::string_view hash16) const;
        std::string hashFor(std::string_view key, int set) const;
        // The nearest pair for a missed program: {vertex hash, fragment hash, defines}, or nullopt. The fragment key
        // may end in a StateSet define ("|#FORCE_OPAQUE=1", the character preview): only the same variant serves.
        struct Choice
        {
            std::string vertHash, fragHash, defines;
            bool nearest = false; // no dropped map led there: a gap in the bake's list, and the log says so
        };
        std::optional<Choice> choose(std::string_view vertKey, std::string_view fragKey, int set) const;

    private:
        std::unordered_map<std::string, std::vector<std::pair<int, std::string>>> mByKey;
        std::unordered_map<std::string, int> mSetOf;
        std::unordered_set<std::string> mShared;
    };

    // ---- pipeline cache key -------------------------------------------------------------------
    // Vertex buffers a draw binds (WebGPU's default maxVertexBuffers is 8, fewer than OpenMW's
    // texture units can ask for, so every geometry's arrays are interleaved into at most four):
    enum VertexBufferIndex : std::uint8_t
    {
        PerVertexBuffer = 0, // BIND_PER_VERTEX arrays, interleaved
        PerDrawBuffer = 1, // BIND_OVERALL arrays: one element, stepMode instance
        ConstantBuffer = 2, // a shader input the geometry lacks: (0, 0, 0, 1), as a disabled
                            // generic attribute reads on WebGL2 (osg aliases colour to one)
        PerInstanceBuffer = 3, // OT3-248: generic arrays with a glVertexAttribDivisor (osg::
                               // VertexAttribDivisor; groundcover's aOffset/aRotation, divisor 1):
                               // one element per instance, interleaved, stepMode instance
        VertexBufferCount = 4,
    };
    // OT3-248: how a stream is fetched, from its BIND_OVERALL flag and its attribute divisor.
    // Divisor 1 is WebGPU's instance step; GL's divisor > 1 (one element per N instances) has no
    // WebGPU equivalent and nothing in the engine sets it: Unsupported, the draw is skipped.
    enum class StreamRate : std::uint8_t
    {
        PerVertex,
        PerDraw,
        PerInstance,
        Unsupported,
    };
    StreamRate streamRate(bool overall, std::uint32_t divisor);
    // OT3-248: the arrayStride of a vertex buffer in the pipeline. Per-draw (BIND_OVERALL) and
    // constant inputs hold ONE element; they step per instance, so an instanced draw (instances >
    // 1) would read element i of a one-element buffer for instance i (WebGPU validates the bound
    // size against the instance count: the draw, and the frame's command buffer, would be invalid;
    // GL reads the one value for every instance). An instanced draw binds them with stride 0
    // (WebGPU: every instance reads the same element); other draws keep the element stride.
    std::uint32_t vertexBufferStride(std::uint8_t buffer, std::uint32_t elementStride, bool instanced);
    struct VertexAttributeDesc;
    // OT3-983 (b7c67860 follow-up): the vertex buffer slots a pipeline's attributes read, as a mask
    // of 1 << VertexBufferIndex. A slot no attribute reads is declared unused in the pipeline
    // (stepMode Undefined), so a draw need not bind it: Scene::draw bound the per-draw slot on every
    // draw (each geometry has its own buffer, so the encoder cache never skipped it), one
    // setVertexBuffer (a wasm -> JS call and a Dawn command) per draw for nothing when no
    // BIND_OVERALL array is read.
    std::uint32_t vertexBuffersRead(const std::vector<VertexAttributeDesc>& attributes);
    constexpr bool readsVertexBuffer(std::uint32_t mask, std::uint8_t buffer)
    {
        return (mask >> buffer) & 1u;
    }
    // OT3-248: the instance count a primitive set is drawn with: its own (osg::PrimitiveSet::
    // getNumInstances, 0 meaning 1), clamped to the elements of the shortest per-instance stream
    // when the draw has any (GL reads past the array there; WebGPU validates and would drop the
    // frame). 0 = nothing to draw.
    std::uint32_t drawInstanceCount(std::uint32_t primitiveInstances, bool hasPerInstance, std::size_t perInstanceElements);
    struct VertexAttributeDesc
    {
        std::uint32_t location = 0;
        VertexFormat format = VertexFormat::Invalid;
        std::uint8_t buffer = PerVertexBuffer;
        std::uint32_t offset = 0;
        std::uint32_t stride = 0; // of its buffer
    };
    // Interleaved layout: each element at a 4-byte aligned offset, in the given order; returns
    // the offsets and writes the stride (0 for an empty list).
    std::vector<std::uint32_t> interleave(const std::vector<std::uint32_t>& elementSizes, std::uint32_t& stride);
    struct PipelineKey
    {
        std::uint64_t vertexModule = 0; // hashes of the module paths actually loaded
        std::uint64_t fragmentModule = 0;
        std::vector<VertexAttributeDesc> attributes; // one buffer per attribute, sorted by location
        Topology topology = Topology::TriangleList;
        IndexFormat stripIndexFormat = IndexFormat::Undefined; // only for indexed strips
        PipelineState state;
        std::array<TexFormat, 4> colorFormats{};
        std::uint8_t colorCount = 1;
        // OT3-959: bit i set when colour target i is held at alpha 1 (forcesOpaqueAlpha): its
        // GPUColorTargetState drops the alpha write (targetWriteMask).
        std::uint8_t opaqueAlphaTargets = 0;
        TexFormat depthFormat = TexFormat::Undefined;
        std::uint8_t sampleCount = 1;

        // A canonical byte encoding: equal keys encode equal, so hash and == agree.
        std::vector<std::uint8_t> encode() const;
        // OT3-983 (5e0d6f72 follow-up): the same bytes into `out` (cleared first, its capacity kept):
        // Scene::pipelineFor encoded into a fresh vector per primitive, a heap allocation and a free.
        void encodeInto(std::vector<std::uint8_t>& out) const;
        std::uint64_t hash() const;
        bool operator==(const PipelineKey& o) const { return encode() == o.encode(); }
    };
    // OT3-1792: the inverse of encodeInto, for keys recorded on an earlier boot. False (out left
    // unspecified) unless the bytes are exactly what encodeInto writes for the decoded key: the
    // re-encode must give the same bytes back, so a truncated or corrupt record never reaches a
    // pipeline descriptor.
    bool decodePipelineKey(const std::uint8_t* data, std::size_t size, PipelineKey& out);

    // OT3-1792: the loading-screen pipeline prewarm. Every pipeline the scene draws with is recorded
    // (its two module paths plus its encoded key) and kept in localStorage; the next boot starts
    // createRenderPipelineAsync for each recorded key as soon as the device is up, and the loading
    // screen stays up (at most kPrewarmHoldMs) until they have landed, so the first visible frames find
    // their pipelines instead of skipping the draws (OT3-1789) for a few frames.
    // Only exact recorded keys are compiled: no new permutations.
    struct PrewarmEntry
    {
        std::string vertexPath, fragmentPath;
        std::vector<std::uint8_t> key; // PipelineKey::encode bytes
        std::uint32_t seen = 0; // OT3-1836: the last session that drew with it (PrewarmList::session)
    };
    constexpr std::size_t kPrewarmMaxEntries = 256;
    constexpr std::uint32_t kPrewarmKeepSessions = 8; // an entry no session drew with for longer is dropped
    constexpr std::size_t kPrewarmInFlight = 8; // async creations in flight, the draws' own (OT3-1789) included
    constexpr double kPrewarmHoldMs = 3000.0; // the longest the loading screen waits for it
    // OT3-1836: the version of the stored list: its text and PipelineKey::encodeInto's bytes. Bump it when
    // either changes (scene_logic_test pins the encoding).
    constexpr int kPrewarmFormat = 2;
    // OT3-1836: the localStorage name of the list. `stamp` is wgsl/content.hash (wgsl-bake.mjs: the hash of
    // every baked module), so a new engine with the same shaders keeps the list; without one, the engine version.
    inline constexpr const char* kPrewarmStoragePrefix = "omw.wgpu.prewarm/";
    std::string prewarmStorageKey(const std::string& stamp, const std::string& engineVersion);
    // One record per line: "<vs path>\t<fs path>\t<key hex>\t<last session>\n".
    std::string formatPrewarmLine(const PrewarmEntry& e);
    // Parses a stored list: malformed lines and duplicates are dropped, at most `maxEntries` kept.
    std::vector<PrewarmEntry> parsePrewarmList(const std::string& text, std::size_t maxEntries = kPrewarmMaxEntries);
    // OT3-1836: the recorded list. Before, it was seeded with the old list and froze when full: keys of a
    // tier or area the player left stayed for good and new ones were never stored.
    class PrewarmList
    {
    public:
        // Reads the stored text and opens the next session. entries(): most recently drawn with first.
        void load(const std::string& text);
        // A pipeline this session drew with. A new one takes the place of the least recently seen when the
        // list is full. True when the stored text changed.
        bool use(const std::string& vertexPath, const std::string& fragmentPath, const std::vector<std::uint8_t>& key);
        // A recorded key that failed to compile. True when it was there.
        bool drop(const std::vector<std::uint8_t>& key);
        std::string text() const; // "#<session>\n", then the records
        const std::vector<PrewarmEntry>& entries() const { return mEntries; }
        std::uint32_t session() const { return mSession; }

    private:
        std::vector<PrewarmEntry> mEntries;
        std::uint32_t mSession = 1;
    };

    // Finding 830: a first visit has no list, so a release ships one (play/gpu-pipelines.txt, which s2096 records and
    // wasm-build/webgpu/pipeline-list.mjs writes; the page fetches it beside the engine). Its text and `variant`, which
    // shaders and render targets this session uses ("maps=2 pbr=1 hdr=1", index.html omwGpuListVariant), give the entries
    // to make after `own`, in the order a tour of the world drew them, at most `room`. Without clip distances the plain
    // module takes the place of the .clip one, which would be a WebGPU error there. Another format, another variant, a
    // damaged line or no list at all give less or nothing, never an error.
    std::vector<PrewarmEntry> shippedPrewarm(const std::string& text, const std::string& variant, bool clipDistances,
        const std::vector<PrewarmEntry>& own, std::size_t room);
    constexpr std::size_t kShippedHold = 64; // so many of them the loading screen waits for: the start's
    constexpr std::size_t kPrewarmBehind = 2; // in flight while the player plays
    // One shadow map is the low tier: a small card compiles fewer at once.
    std::size_t prewarmInFlightFor(const std::string& variant);

    struct PrewarmState
    {
        enum Phase : int
        {
            Idle = 0, // no recorded list (a first boot) or not started
            Running = 1,
            Ready = 2, // every recorded key landed (or failed)
            TimedOut = 3, // the loading screen stopped waiting; the rest still lands in the background
        };
        int phase = Idle;
        std::size_t total = 0, started = 0, done = 0, failed = 0;
        std::size_t needed = 0; // the loading screen waits for the first so many
        std::size_t inFlight = kPrewarmInFlight;
        bool holding = false; // a loading screen waits
        void begin(std::size_t n)
        {
            total = needed = n;
            started = done = failed = 0;
            phase = n ? Running : Ready;
        }
        // Finding 830: `n` more behind them; the loading screen waits for the first `wait` of those too, unless the
        // world is on the screen already (`worldDrawn`: the file came late).
        void add(std::size_t n, std::size_t wait, bool worldDrawn)
        {
            if (n == 0)
                return;
            needed = worldDrawn ? needed : total + std::min(n, wait);
            total += n;
            if (phase != TimedOut)
                phase = Running;
        }
        // How many more to start now (keeps at most `inFlight` in flight). OT3-1836: `drawsWaiting` is
        // the async creations draws are waiting for (OT3-1789): they start at once and the prewarm makes room.
        // Finding 830: while the player plays, two at a time, and none while a draw waits.
        std::size_t toStart(std::size_t drawsWaiting = 0, bool worldDrawn = false) const
        {
            const bool behind = worldDrawn && !holding;
            if (behind && drawsWaiting > 0)
                return 0;
            const std::size_t limit = behind ? std::min(kPrewarmBehind, inFlight) : inFlight;
            const std::size_t now = started - done + drawsWaiting;
            if (started >= total || now >= limit)
                return 0;
            return std::min(total - started, limit - now);
        }
        void onStarted() { ++started; }
        void onDone(bool ok)
        {
            ++done;
            if (!ok)
                ++failed;
            if (done >= total && (phase == Running || phase == TimedOut))
                phase = Ready;
        }
        // An entry that cannot be started (bad key, module missing, already made) counts as done.
        void onSkipped()
        {
            ++started;
            onDone(true);
        }
        // The loading screen's question: wait for the prewarm? `heldMs` is how long it has waited;
        // past kPrewarmHoldMs the answer is no for good (phase TimedOut).
        bool holdLoadingScreen(double heldMs)
        {
            holding = phase == Running && done < needed && heldMs < kPrewarmHoldMs;
            if (phase == Running && done < needed && !holding)
                phase = TimedOut;
            return holding;
        }
    };

    // Finding 830: how long the draws of one pipeline wait for it. A creation the browser never answers would leave its
    // mesh out for good: past this many frames that were drawn without it, the draw makes its own.
    constexpr std::uint32_t kPipelineWaitFrames = 600; // 10 s at 60 fps
    class PipelineWait
    {
    public:
        bool over(std::uint64_t frame)
        {
            if (frame != mFrame)
            {
                mFrame = frame;
                ++mFrames;
            }
            return mFrames > kPipelineWaitFrames;
        }

    private:
        std::uint64_t mFrame = 0;
        std::uint32_t mFrames = 0;
    };

    // Finding 827: what waits when the pipeline of a draw does not exist yet.
    enum class PipelineNeed : std::uint8_t
    {
        Appears, // the object was not in this picture yet: it appears once its pipeline has landed
        OnScreen, // it was (another shader or state now: a glow, a fade), or it is the ground: a hole
        Now, // the interface, and a picture drawn once
    };
    // The formats and conventions a pass gives its pipelines, as one number (never 0).
    std::uint64_t passSignature(const TexFormat* colors, std::uint8_t colorCount, std::uint8_t opaqueAlpha,
        std::uint8_t samples, TexFormat depth, bool flipY);
    // The kinds of pass (passSignature) a geometry was drawn in, the newest three.
    class SeenPasses
    {
    public:
        bool has(std::uint64_t pass) const
        {
            return pass != 0 && (mSeen[0] == pass || mSeen[1] == pass || mSeen[2] == pass);
        }
        void add(std::uint64_t pass)
        {
            if (has(pass))
                return;
            mSeen[mNext] = pass;
            mNext = static_cast<std::uint8_t>((mNext + 1) % mSeen.size());
        }

    private:
        std::array<std::uint64_t, 3> mSeen{};
        std::uint8_t mNext = 0;
    };

    // Counts pipeline creations and says when one happened after warm-up (acceptance: 0).
    struct PipelineStats
    {
        std::uint64_t created = 0;
        std::uint64_t createdAfterWarmup = 0;
        bool warm = false;
        std::uint64_t lastLoggedAfterWarmup = 0;
        // Per frame (beginFrame/endFrame): creations in the open frame, frames since warm-up
        // that created one, the newest such frame and its count, the most in one frame.
        std::uint64_t createdThisFrame = 0;
        std::uint64_t framesWithCreationAfterWarmup = 0;
        std::uint64_t lastCreationFrame = 0, lastCreationFrameCount = 0, worstFrameCount = 0;
        std::uint64_t frame = 0;
        // OT3-1789: first-sight pipelines past a small per-frame budget are created with
        // createRenderPipelineAsync, and their draws are skipped until the pipeline arrives. A frame
        // that met 13-70 new permutations used to compile them all synchronously in one main-thread
        // task (50-500 ms each on weak integrated GPUs: one 2-5 s stall per session, the browser's
        // "page is slowing down" prompt). At most kSyncPerFrame are made synchronously in a frame
        // (so a one-shot render-to-texture still gets its pipeline at once), the rest go async.
        // OT3-2084: two were not enough for the pictures that are drawn once (OneShotPasses below).
        // Finding 827: and while walking, where new pipelines come one at a time, two a frame meant each
        // of them on the spot. The budget is for what is on the screen already.
        static constexpr std::uint64_t kSyncPerFrame = 2;
        std::uint64_t syncThisFrame = 0;
        std::uint64_t asyncStarted = 0, asyncPending = 0, asyncFailed = 0;
        std::uint64_t deferredDraws = 0; // primitives skipped while their pipeline was pending
        // OT3-2084: the ones among them whose pipeline will still land (one that failed never does).
        std::uint64_t waitingDraws = 0;
        void onWaitingDraw() { ++waitingDraws; }
        void beginFrame(std::uint64_t frameNumber)
        {
            frame = frameNumber;
            createdThisFrame = 0;
            syncThisFrame = 0;
        }
        // True when the next new pipeline may be created synchronously in this frame.
        bool createSync(PipelineNeed need) const
        {
            return need == PipelineNeed::Now || (need == PipelineNeed::OnScreen && syncThisFrame < kSyncPerFrame);
        }
        void onSyncCreate()
        {
            ++syncThisFrame;
            onCreate();
        }
        void onAsyncStart()
        {
            ++asyncStarted;
            ++asyncPending;
        }
        void onAsyncDone(bool ok)
        {
            if (asyncPending)
                --asyncPending;
            if (!ok)
                ++asyncFailed;
            onCreate();
        }
        void onCreate()
        {
            ++created;
            ++createdThisFrame;
            if (warm)
                ++createdAfterWarmup;
        }
        // Closes the frame; returns how many pipelines it created after warm-up.
        std::uint64_t endFrame();
        // The [gpu] line to print at most once per second, or empty when nothing changed:
        // "[gpu] pipelines created after warm-up: n (total t; in f frames, last frame F: k, worst w)".
        std::string takeLogLine();
    };

    // ---- OT3-2084: pictures that are drawn once ------------------------------------------------
    // A draw whose pipeline is still compiling is skipped and drawn from the frame it lands (OT3-1789).
    // The world gets that frame; a camera that draws once and is then switched off (the inventory doll,
    // the race preview, a local map tile) does not, and its picture kept the hole. This remembers, for
    // each render-to-texture camera, whether its newest frame skipped such a draw (waitingDraws grew
    // between begin and end) or had no surface to record into (lost): the engine asks before it switches
    // the camera off (MWRender::WebGpu::rttIncomplete). `target`: the texture the camera draws into, for
    // what copies it once (the world map takes a local map tile: whole).
    class OneShotPasses
    {
    public:
        void newFrame() { ++mFrame; }
        // `waiting`: PipelineStats::waitingDraws now. Closes the pass before, if it is still open.
        void begin(const void* camera, std::uint64_t waiting, const void* target = nullptr)
        {
            end(waiting);
            Entry& e = entryOf(camera);
            if (mWaitsAt == mFrame)
                e.incomplete = true;
            mOpen = &e;
            mTarget = target;
            mAtBegin = waiting;
        }
        void end(std::uint64_t waiting)
        {
            if (!mOpen)
                return;
            if (waiting != mAtBegin)
                mOpen->incomplete = true;
            if (mTarget && mOpen->incomplete)
                mWhole.erase(mTarget);
            else if (mTarget)
                mWhole.insert(mTarget);
            mOpen = nullptr;
        }
        // The newest frame drawn into the texture lacks nothing (false: never drawn into).
        bool whole(const void* target) const { return mWhole.count(target) != 0; }
        void lost(const void* camera) { entryOf(camera).incomplete = true; }
        // OT3-1526: something every picture of this frame may show is not finished (a composite map of the far land that
        // waits for a layer's pipeline): none that begins from here on is whole.
        void frameWaits() { mWaitsAt = mFrame; }
        bool incomplete(const void* camera) const
        {
            const auto it = mCameras.find(camera);
            return it != mCameras.end() && it->second.incomplete;
        }
        // A camera or a texture that is gone: its address may come back as another one.
        void forget(const void* camera)
        {
            mWhole.erase(camera);
            const auto it = mCameras.find(camera);
            if (it == mCameras.end())
                return;
            if (mOpen == &it->second)
                mOpen = nullptr;
            mCameras.erase(it);
        }

    private:
        struct Entry
        {
            std::uint64_t frame = 0;
            bool incomplete = false;
        };
        // A camera may have several passes in one frame (it continues after a dispatch): they add up.
        Entry& entryOf(const void* camera)
        {
            Entry& e = mCameras[camera]; // unordered_map: an entry does not move
            if (e.frame != mFrame)
            {
                e.frame = mFrame;
                e.incomplete = false;
            }
            return e;
        }
        std::unordered_map<const void*, Entry> mCameras;
        std::unordered_set<const void*> mWhole; // textures
        Entry* mOpen = nullptr;
        const void* mTarget = nullptr;
        std::uint64_t mAtBegin = 0;
        std::uint64_t mFrame = 1;
        std::uint64_t mWaitsAt = 0;
    };

    // ---- particles (WG7) ----------------------------------------------------------------------
    // osgParticle::ParticleSystem::drawImplementation (deps/src/osg/src/osgParticle/
    // ParticleSystem.cpp, the non-vertex-array path OpenMW takes) for one system: every live
    // particle of a quad shape (QUAD, and QUAD_TRIANGLESTRIP/HEXAGON/USER, which that path draws
    // the same way) is the quad center -/+ X*h -/+ Y*h, corners in the order -x-y, +x-y, +x+y, -x+y,
    // with h = current size * sqrt(level of detail), texcoords (s, t) .. (s + sTile, t + tTile) and
    // the current colour with alpha * current alpha. The particle array is drawn in its order, which
    // is the sorted one: ParticleSystem::update sorts it in place during cull (SORT_BACK_TO_FRONT,
    // the NIF systems, nifloader.cpp), before the draw.
    struct ParticleIn
    {
        float center[3] = { 0, 0, 0 };
        float halfExtent = 0; // current size * sqrt(level of detail)
        float rgba[4] = { 1, 1, 1, 1 };
        float rotation[3] = { 0, 0, 0 }; // Particle::getAngle(): turns of the align vectors about local x, y, z
        float s = 0, t = 0, sTile = 1, tTile = 1;
    };
    // The system's corner axes (X, Y above) as drawImplementation computes them:
    //   FIXED      X = alignX, Y = alignY (rain: (0.1, 0, 0), (0, 0, -1), sky.cpp);
    //   BILLBOARD  X = MV * (alignX * k), Y = MV * (alignY * k) with osg::Matrix::transform3x3(mv, v)
    //              (the eye's axes in the system's space for the default align vectors), and
    //              k = 1 / |MV * align| for LOCAL_COORDINATES, 1 / |MV * align|^2 for
    //              WORLD_COORDINATES (osgParticle's default: the size is in world units whatever
    //              scale the system's transforms carry).
    // A rotated particle turns the (scaled) align vectors first, about local x, then y, then z
    // (v * R, R.makeRotate(ax, X, ay, Y, az, Z)), then the billboard MV as above. The ripples and the
    // NIF systems turn about z; rain about x, by the wind (OT3-2056: skyutil.cpp RainShooter::shoot).
    struct ParticleFrame
    {
        bool billboard = true;
        float alignX[3] = { 1, 0, 0 }, alignY[3] = { 0, 1, 0 };
        // The modelview's upper 3x3 as osg::Matrix holds it: mv[r * 3 + c] = MV(r, c).
        double mv[9] = { 1, 0, 0, 0, 1, 0, 0, 0, 1 };
        bool worldScale = true; // ParticleScaleReferenceFrame WORLD_COORDINATES
    };
    void particleAxes(const ParticleFrame& frame, const float rotation[3], float outX[3], float outY[3]);
    // Appends 4 vertices per particle: positions (3 floats), colours (4), texcoords (2).
    void buildParticleQuads(const ParticleIn* particles, std::size_t count, const ParticleFrame& frame,
        std::vector<float>& positions, std::vector<float>& colors, std::vector<float>& uvs);
    // 0,1,2, 0,2,3 per quad (the fan of each quad as a list): `quads` * 6 indices.
    void quadListIndices(std::uint32_t quads, std::vector<std::uint32_t>& out);

    // ---- sun occlusion queries (WG7) ------------------------------------------------------------
    // The sun flash and the full-screen sun glare scale and fade by how much of the sun is
    // visible (skyutil.cpp OcclusionCallback::getVisibleRatio = visible / total pixels of two
    // osg::OcclusionQueryNodes: the sun quad at the far plane with the depth test, and without it).
    // OSG counts with GL_SAMPLES_PASSED; WebGPU's occlusion query only promises zero / non-zero per
    // query. The substitute: the query quad is drawn as an n x n grid of cells, one query each,
    // and the number of cells with a sample passing stands in for the pixel count, so the ratio
    // keeps a 1/(n*n) resolution (the sky shader discards the sun texture's transparent texels in
    // the query pass, so the cells outside the disc count in neither query). Results come back by
    // mapAsync a frame or more later; OSG reads GL's previous query too (and only re-queries every
    // 5th frame, OcclusionQueryNode's default query frame count).
    constexpr std::uint32_t kOcclusionGrid = 4;
    // The 4 corners of a fan or quad (perimeter order, as skyutil.cpp createTexturedQuad and
    // GL_QUADS give them) as n x n cells of 6 vertices each (two triangles with the fan's winding:
    // cell corners c00 c01 c11, c00 c11 c10 like v0 v1 v2, v0 v2 v3), corner i at
    // P(s, t) = (1-s)(1-t) v0 + (1-s) t v1 + s t v2 + s (1-t) v3, texcoords interpolated alike.
    void occlusionGrid(const float corners[4][3], const float uvs[4][2], std::uint32_t n, std::vector<float>& positions,
        std::vector<float>& texcoords);

    struct OcclusionKey
    {
        const void* geometry = nullptr; // the osg::QueryGeometry
        const void* camera = nullptr; // the osg::Camera its result is kept for (QueryGeometry::_results)
        bool operator==(const OcclusionKey& o) const { return geometry == o.geometry && camera == o.camera; }
    };
    struct OcclusionResult
    {
        OcclusionKey key;
        std::uint32_t passed = 0; // cells with a non-zero query result
        std::uint32_t cells = 0; // cells queried
    };
    // The frame's query indices and the readback slots their results travel through: a frame
    // records queries only while a slot is free (otherwise the previous result stands, as OSG keeps
    // a result until the next query is retrieved), at most `capacity` per frame.
    class OcclusionBook
    {
    public:
        OcclusionBook(std::uint32_t capacity, std::size_t slots);
        // At a frame start: takes a free slot for this frame's queries (none: no query this frame).
        void beginFrame();
        // Before a query's draw: its index in the frame's query set, or -1.
        std::int32_t allocate(const OcclusionKey& key);
        // Queries recorded this frame (the count to resolve), and the slot they resolve into.
        std::uint32_t used() const;
        int frameSlot() const { return mFrameSlot; }
        // After the submit: the slot whose buffer is now mapped (-1 when the frame had no query);
        // a frame without queries gives its slot back.
        int submitted();
        // The frame ended without a submit: its queries are dropped and its slot freed.
        void abandon();
        // A slot's mapAsync finished: one result per key, in first-query order. `values` holds the
        // slot's resolved query values (one per index); a failed map frees the slot, no results.
        std::vector<OcclusionResult> mapped(int slot, const std::uint64_t* values, std::size_t count, bool ok);
        std::uint32_t capacity() const { return mCapacity; }
        std::size_t freeSlots() const;

    private:
        enum class State : std::uint8_t
        {
            Free,
            Recording,
            Mapping,
        };
        struct Slot
        {
            State state = State::Free;
            std::vector<OcclusionKey> keys; // by query index
        };
        std::uint32_t mCapacity;
        std::vector<Slot> mSlots;
        int mFrameSlot = -1;
    };
    // glDepthRange(zNear, zFar) as setViewport's minDepth/maxDepth: true when the draw needs a
    // range other than [0, 1]. Under a reversed-Z pass convention the range mirrors (1 - zFar,
    // 1 - zNear). WebGPU wants 0 <= minDepth <= maxDepth <= 1: values are clamped, and an inverted
    // range (zNear > zFar, which nothing in OpenMW sets) cannot be expressed and keeps [0, 1].
    bool viewportDepthRange(float zNear, float zFar, bool reversedZ, float& minDepth, float& maxDepth);
    // The depth state an osg::OcclusionQueryNode's query StateSet asks for (setQueryStateSet:
    // skyutil.cpp gives the "visible" query an AutoDepth pinned to the far plane without writes,
    // the "total" query GL_DEPTH_TEST off). On the web the sky root's Depth is OVERRIDE (sky.cpp,
    // so the NIF sky meshes do not write depth), which on GL would also replace these two; the
    // query keeps upstream's intent instead: its own StateSet's depth wins over the inherited one.
    struct QueryDepthState
    {
        bool depthTestOff = false; // the StateSet sets GL_DEPTH_TEST OFF
        bool hasDepth = false; // the StateSet has an osg::Depth
        std::uint32_t depthFunc = 0x0203; // GL_LEQUAL, as applied (appliedDepthFunction)
        bool depthWrite = true;
        float zNear = 0.f, zFar = 1.f;
    };
    void applyQueryDepth(GlDrawState& gl, const QueryDepthState& q);

    // ---- water (WG8) --------------------------------------------------------------------------
    struct Extent
    {
        std::uint32_t width = 0, height = 0;
    };
    // An RTT attachment's size on WebGPU: the GL texture size, clamped to the device's
    // maxTextureDimension2D (8192 by default) and to at least 1 (a 0-size texture is invalid).
    Extent rttExtent(std::uint32_t width, std::uint32_t height, std::uint32_t maxDimension = 8192);
    // Workgroups to cover `invocations` threads in groups of `groupSize` (ceil).
    std::uint32_t workgroupCount(std::uint32_t invocations, std::uint32_t groupSize);
    // How a pass's water clip plane is applied. The camera publishes `clipPlane` (water.cpp,
    // the reflection and refraction RTT cameras); WebGL2 discards in the fragment shader
    // (@useGLES: passClipDist). WebGPU's optional clip-distances clips in hardware when the
    // adapter has it AND a .clip variant of the vertex module exists (it writes clip_distances[0]);
    // otherwise the same discard path as WebGL2.
    enum class ClipMode : std::uint8_t
    {
        None,
        ClipDistances,
        Discard,
    };
    ClipMode chooseClipMode(bool cameraHasClipPlane, bool adapterHasClipDistances, bool moduleWritesClipDistances);
    const char* clipModeName(ClipMode m);

    // ---- per-frame ring allocator -------------------------------------------------------------
    // OT3-967: a chain of GPU buffers ("chunks"), rewound at every frame start. queue.writeBuffer
    // is ordered with submits, so reusing the bytes next frame is safe. An allocation that does
    // not fit the current chunk moves to the next one; past the last chunk the ring CHAINS a new
    // one mid-frame (the caller creates its buffer, and for the uniform ring the bind groups that
    // name it, before using the slice), so no draw is skipped for ring space. At the next frame
    // start a frame that chained is consolidated into one chunk (a power of two >= 1.5x the
    // frame's demand), so a steady demand allocates nothing per frame once warm. Growth is capped:
    // one chunk is at most maxChunk bytes (and a demand above it keeps its chain instead of
    // consolidating), the whole chain at most maxTotal; only an allocation past the cap fails
    // (counted in overflows(), the caller logs it and skips that draw).
    struct RingSlice
    {
        std::uint32_t chunk = 0;
        std::uint64_t offset = 0;
        bool operator==(const RingSlice& o) const { return chunk == o.chunk && offset == o.offset; }
    };
    class RingAllocator
    {
    public:
        RingAllocator(std::uint64_t capacity, std::uint32_t alignment, std::uint64_t maxChunk, std::uint64_t maxTotal);
        // Rewinds to chunk 0. True when the chunk layout was replaced (consolidated): the caller
        // releases every buffer it made and creates chunkCount() new ones.
        bool beginFrame();
        // A slice of `size` bytes at an `alignment`-aligned offset inside one chunk. A chunk index
        // >= the caller's buffer count was just chained: create its buffer before using it.
        std::optional<RingSlice> alloc(std::uint64_t size);
        std::size_t chunkCount() const { return mChunks.size(); }
        std::uint64_t chunkCapacity(std::size_t i) const { return mChunks[i]; }
        std::uint64_t chunkUsed(std::size_t i) const { return i < mUsed.size() ? mUsed[i] : 0; }
        std::uint64_t capacity() const; // every chunk
        std::uint64_t used() const; // this frame, every chunk
        std::uint64_t maxChunk() const { return mMaxChunk; }
        std::uint64_t maxTotal() const { return mMaxTotal; }
        std::uint64_t overflows() const { return mOverflows; } // allocations refused at the cap
        std::uint64_t chained() const { return mChained; } // chunks added mid-frame, ever
        std::uint64_t consolidations() const { return mConsolidations; }

    private:
        std::vector<std::uint64_t> mChunks; // capacities
        std::vector<std::uint64_t> mUsed; // this frame's head of each chunk
        std::uint32_t mAlignment;
        std::uint64_t mMaxChunk, mMaxTotal;
        std::size_t mCurrent = 0;
        std::uint64_t mDemand = 0; // this frame, aligned
        bool mChainedThisFrame = false;
        std::uint64_t mOverflows = 0, mChained = 0, mConsolidations = 0;
    };

    // ---- OT3-982: what OSG's CullVisitor gives a render-to-texture stage ---------------------------
    // CullVisitor::apply(osg::Camera&) clears a nested camera's RenderStage with the PREVIOUS stage's
    // clear colour (and mask) when the camera's CullSettings inheritance mask still holds CLEAR_COLOR
    // (CLEAR_MASK): Camera::setClearColor/setClearMask drop those bits, nothing else does. The sky RTT
    // (sky.cpp SkyRTT) and the water reflection/refraction (water.cpp) set only the clear mask
    // (rtt.cpp), so on GL they clear to the scene camera's colour, the fog colour
    // (RenderingManager::configureFog); reading the camera's own, never-set (0,0,0,1) cleared them
    // black on WebGPU: the sky blend at the far plane (fog.glsl, mix(sky, colour, fade)) drew the
    // distant land black, the water reflected black. `stack` is the RenderInfo camera stack, bottom
    // (the view's camera, whose stage SceneView clears with its own values) first: a pre-render
    // stage is drawn from the stage it was culled in, after that stage pushed its camera.
    struct CameraClearSetting
    {
        bool inheritColor = false; // inheritance mask & CLEAR_COLOR
        bool inheritMask = false; // inheritance mask & CLEAR_MASK
        float rgba[4] = { 0.f, 0.f, 0.f, 1.f };
        std::uint32_t mask = 0; // GL clear bits
    };
    struct StageClear
    {
        float rgba[4] = { 0.f, 0.f, 0.f, 1.f };
        std::uint32_t mask = 0;
    };
    StageClear resolveStageClear(const std::vector<CameraClearSetting>& stack);
    // The camera stack does NOT hold the parent of a top-level pre-render stage: SceneView::draw
    // runs _renderStage->drawPreRenderStages() BEFORE _renderStage->draw(), which is what pushes the
    // view's camera (deps/src/osg/src/osgUtil/SceneView.cpp, RenderStage.cpp), so the sky RTT, the
    // water RTTs and the local map were resolved from their own camera alone, (0,0,0,1): the s992
    // logs of 79e64d78 say "rtt pass 'SkyCamera' ... clear colour rgba(0.00,0.00,0.00,1.00)" in daylight
    // and the far land in the sky blend still drew exactly (0,0,0). What OSG actually used is taken
    // where OSG takes it, in CullVisitor::apply(osg::Camera&): `previousStage` is that stage's clear
    // (already resolved by OSG), and each inherited bit takes it.
    StageClear clearAtCull(const CameraClearSetting& camera, const StageClear& previousStage);

    // OT3-2145: GL clears a camera's target when its stage is drawn, with draws in it or not. A pass opens (and
    // clears) here with the first recorded draw, so a stage without any kept its old picture: GlobalMap::clear()
    // is a camera with nothing but a clear, and indoors the sky's picture is empty. `opened`: how many passes
    // the recorder had opened before the stage drew, and has now.
    inline bool clearsUndrawnStage(std::uint32_t clearMask, std::uint64_t opened, std::uint64_t openedNow)
    {
        constexpr std::uint32_t depth = 0x100, color = 0x4000; // GL_DEPTH_BUFFER_BIT, GL_COLOR_BUFFER_BIT
        return (clearMask & (color | depth)) != 0 && opened == openedNow;
    }

    // ---- OT3-963: a render-to-texture pass inside a camera's pass (the distortion bin) -----------
    // GL: MWRender::DistortionCallback (mwrender/distortion.cpp) draws render bin 14 ("Distortion",
    // DISTORTION=1) by switching the scene stage from FBO_Primary to FBO_Distortion (Tex_Distortion,
    // the scene size x DistortionRatio), clearing it to (0, 0, 0, 1), drawing the bin and switching
    // back; internal_distortion.omwfx then offsets the scene by that texture. Those switches are raw
    // GL the recording never saw: on WebGPU the bin drew INTO the open scene pass (geometry with the
    // NIF extra data shader "distortion", mod content, showed its offset colours in the scene) and the
    // post chain read the neutral texture. The bridge now ends the camera's pass, records the bin in a
    // pass of its own on this frame's Tex_Distortion, and reopens the camera's pass with load ops.
    struct DistortionPassPlan
    {
        bool split = false; // end the camera's pass, record the bin into its target, reopen the camera
        bool logNoTarget = false; // the bin has draws but no render-target texture: not recorded
    };
    // `binHasDraws`: the bin (or a bin nested in it) has leaves this frame. An empty bin (every
    // frame in vanilla Morrowind: the bin exists only through postprocessor.cpp's dummy node) splits
    // nothing: the post chain then reads the neutral texture, which is what the cleared target holds.
    // `innerOpen`: a pass of this kind is already open (no nesting).
    DistortionPassPlan planDistortionPass(bool binHasDraws, bool targetIsRenderTarget, bool innerOpen);

    // What Scene::endInnerPass reopens: the camera's target with load ops (no clears: it continues),
    // on the post targets when the camera's pass was the post scene pass; nothing when no pass was
    // open before the inner one.
    struct InnerPassResume
    {
        bool reopen = false;
        bool postScene = false;
    };
    InnerPassResume planInnerResume(bool passWasOpen, bool wasPostScenePass);

    // Whether the post chain binds the recorded distortion target: it was recorded this scene frame
    // (the OSG frame number) into this frame's Tex_Distortion (PostProcessor double-buffers it by
    // frame % 2; a different texture, or an older frame's draw, is not what GL would read).
    struct InnerTargetMark
    {
        const void* target = nullptr;
        std::uint64_t frame = 0;
        bool valid = false;
        void mark(const void* t, std::uint64_t f)
        {
            target = t;
            frame = f;
            valid = t != nullptr;
        }
        bool holds(const void* t, std::uint64_t f) const { return valid && t != nullptr && t == target && f == frame; }
    };

    // ---- OT3-984: the opaque depth (Tex_OpaqueDepth) on WebGPU -----------------------------------
    // GL (mwrender/transparentpass.cpp): TransparentDepthBinCallback blits the scene's depth into
    // FBO_OpaqueDepth (Tex_OpaqueDepth of this frame) before the transparent bin draws, after the
    // opaque bins; soft particles (shadervisitor.cpp: the `opaqueDepthTex` uniform on their
    // stateset) and the distortion bin (postprocessor.cpp: the uniform on the bin's stateset) sample
    // it, since they cannot read the depth attachment they draw into. Since OT3-962 WebGL2 does too.
    // On WebGPU the blit is raw GL the recording never sees, so Tex_OpaqueDepth stayed a zero-filled
    // render target: 0 is the far plane under the engine's reverse-Z, so soft particles never faded
    // and the distortion mask never occluded. The bridge now ends the scene pass at that point,
    // writes the scene depth so far into an opaque-depth texture (wg_post encodeOpaqueDepth) and
    // reopens the scene pass with load ops, but only when something drawn later samples it.
    struct OpaqueDepthPlan
    {
        bool copy = false; // end the scene pass, write the opaque depth, reopen the scene with loads
        bool logNoScene = false; // wanted, but the open pass is not the scene's on the post targets
    };
    // `wanted`: a draw still to come this frame samples opaqueDepthTex (a leaf of the transparent bin,
    // or a later bin whose own stateset carries the uniform: the distortion bin). Nothing wanted:
    // no pass split, no copy (every frame without soft particles or distortion geometry).
    // `scenePassOpen`: the open pass is the scene camera's on the post targets, the only depth the
    // copy can read. `innerOpen`: an inner pass (OT3-963) is open: never copied from inside it.
    OpaqueDepthPlan planOpaqueDepthCopy(bool wanted, bool scenePassOpen, bool innerOpen);

    // The texture a draw binds for the osg texture `tex` on its opaque-depth unit: `written` (the
    // WebGPU opaque depth) when `tex` is the Tex_OpaqueDepth this frame's copy was made for
    // (`mark`, PostProcessor double-buffers it by frame % 2), else null: the draw binds `tex` as
    // before (an unwritten target, what GL would hold without the blit).
    inline const void* opaqueDepthFor(
        const InnerTargetMark& mark, const void* tex, std::uint64_t frame, const void* written)
    {
        return written != nullptr && mark.holds(tex, frame) ? written : nullptr;
    }

    // Whether a node or any of its ancestors has a flag (a StateGraph path carrying the
    // `opaqueDepthTex` uniform), with each node's answer remembered for the scan (one frame), so the
    // shared upper part of the paths of a bin's leaves is looked at once. `parent(n)` is null at the
    // root; `has(n)` is asked at most once per node.
    template <class Node>
    class AncestorFlagScan
    {
    public:
        template <class ParentFn, class HasFn>
        bool test(const Node* n, ParentFn&& parent, HasFn&& has)
        {
            mPath.clear();
            bool result = false;
            for (const Node* p = n; p != nullptr; p = parent(p))
            {
                if (auto it = mKnown.find(p); it != mKnown.end())
                {
                    result = it->second;
                    break;
                }
                mPath.push_back(p);
                ++mAsked;
                if (has(p))
                {
                    result = true;
                    break;
                }
            }
            for (const Node* p : mPath)
                mKnown[p] = result;
            return result;
        }
        std::size_t asked() const { return mAsked; } // has() calls since the last clear
        void clear()
        {
            mKnown.clear();
            mAsked = 0;
        }

    private:
        std::unordered_map<const Node*, bool> mKnown;
        std::vector<const Node*> mPath;
        std::size_t mAsked = 0;
    };

    // ---- OT3-982: why a reflected uniform or texture had no value for a draw ----------------------
    // What the GL program the draw ran with says about that name (the bridge asks osg's
    // PerContextProgram): Inactive = no location (the GL compiler dropped it: the shader never reads
    // it), NeverSet = a location nothing was ever applied to (GL draws with its default, 0 / unit 0),
    // Set = GL holds a value the WebGPU draw did not get (a real miss), Unknown = not asked.
    enum class GlBinding : std::uint8_t
    {
        Unknown,
        Inactive,
        NeverSet,
        Set,
    };
    enum class MissKind : std::uint8_t
    {
        Unused, // GL does not use it either: binding a default changes nothing
        GlDefault, // GL reads its default too: parity, listed so it can be checked
        Missing, // WebGPU lacks what GL has (or nobody could tell): a fault
    };
    MissKind classifyMiss(GlBinding b);
    const char* missKindName(MissKind k);

    // ---- OT3-982: which texture a sampler of a draw binds, as GL would read it -------------------
    // GL reads a sampler at the unit its sampler uniform holds; an unset one holds 0 (GLSL ES 3.00:
    // uniforms start at 0), so GL reads unit 0; a sampler the GL compiler dropped (no location) is
    // never read at all. The old WebGPU choice for an unset sampler was its DECLARATION index, i.e.
    // whatever another stateset left on that unit: the simple water the local map draws (water.cpp,
    // Mask_SimpleWater, under the shader water's "Water Root" stateset that puts the refraction
    // DEPTH on unit 3) bound that depth target to lib/core/fragment.glsl's unread lastShader /
    // reflectionMap sampler (declared Float), the bind group was invalid and every frame holding a
    // local map pass lost its command buffer: the minimap stayed black.
    enum class SamplerPick : std::uint8_t
    {
        Unit, // bind what `unit` holds
        Default, // GL never reads it: the declared type's default (no texture lookup)
    };
    struct SamplerChoice
    {
        SamplerPick pick = SamplerPick::Unit;
        std::uint32_t unit = 0;
    };
    // `gl` is what the GL program says of the sampler's name (Unknown: nobody could ask).
    SamplerChoice samplerChoice(std::uint32_t reflectedUnit, bool haveUniform, std::int32_t uniformValue, GlBinding gl);

    // The GL binding of each (group, index) of one program, asked once: the samplers by (bind group,
    // texture index), the uniforms (OT3-983) by (module: 0 vertex, 1 fragment, reflected index). The
    // GL compiler's verdict (no location) never changes for a linked program, and a never-set name
    // that is set later is found by its value first. Unknown (no GL program to ask) is asked again.
    // OT3-983: a uniform of a draw is asked for only if GL reads it. A name the GL compiler dropped
    // (no location) cannot change what the draw shows, so the per-draw ask -- for a dropped name
    // two std::string-keyed map searches in the bridge (the state's uniform map, the leaf's list) --
    // is skipped and the block keeps its bytes. Not for the uniforms wgsl-prep adds (omw_wg*, e.g.
    // CLIP_FLIP_UNIFORM omw_wgFlipY): GL has no such name at all, and they are read.
    bool uniformReadByWebGpuOnly(std::string_view name);
    bool skipUniformAsk(std::string_view name, GlBinding gl);

    class GlBindingCache
    {
    public:
        template <class Ask>
        GlBinding get(std::size_t group, std::size_t index, Ask&& ask)
        {
            if (group >= mKinds.size())
                mKinds.resize(group + 1);
            std::vector<std::uint8_t>& v = mKinds[group];
            if (index >= v.size())
                v.resize(index + 1, 0);
            if (v[index] == 0)
            {
                const GlBinding b = ask();
                if (b == GlBinding::Unknown)
                    return b;
                v[index] = static_cast<std::uint8_t>(b);
            }
            return static_cast<GlBinding>(v[index]);
        }

    private:
        std::vector<std::vector<std::uint8_t>> mKinds; // 0 = not asked, else a GlBinding
    };

    // Per frame: how often each name went without a value, by kind; uniforms and textures apart.
    class MissTally
    {
    public:
        void add(bool texture, MissKind kind, std::string_view name, std::uint64_t n = 1);
        void clear();
        std::uint64_t count(bool texture, MissKind kind) const;
        // "uniforms missing a 3, b 1; glDefault c 9; unused d 4 | textures ..." with at most `topN`
        // names per kind (most draws first, then by name), "+k more" past it; "" when nothing missed.
        std::string line(std::size_t topN) const;

    private:
        struct Entry
        {
            bool texture;
            MissKind kind;
            std::string name;
            std::uint64_t n;
        };
        std::vector<Entry> mEntries;
    };

    // The per-draw half (OT3-983 keeps names off the hot path): misses counted by the scene's dense
    // name id, O(1) per miss, O(names touched) to clear; turned into a MissTally (names) only when
    // a line is printed.
    class MissCounts
    {
    public:
        // `n` misses at once (OT3-1029 round 9: a block's unused names, counted per draw, added per name).
        void add(bool texture, MissKind kind, std::uint32_t id, std::uint32_t n = 1)
        {
            const std::size_t i = static_cast<std::size_t>(id) * 6 + (texture ? 3 : 0) + static_cast<std::size_t>(kind);
            if (i >= mCounts.size())
                mCounts.resize(std::max<std::size_t>(i + 1, mCounts.size() * 2), 0);
            if (n && mCounts[i] == 0)
                mTouched.push_back(static_cast<std::uint32_t>(i));
            mCounts[i] += n;
        }
        void clear()
        {
            for (const std::uint32_t i : mTouched)
                mCounts[i] = 0;
            mTouched.clear();
        }
        std::size_t touched() const { return mTouched.size(); }
        // OT3-1841: which names WebGPU lacks and GL has (MissKind::Missing), as one number: whatever
        // the counts and the order; 0 for none.
        std::uint64_t missingSet() const
        {
            std::uint64_t set = 0;
            for (const std::uint32_t i : mTouched)
            {
                if (static_cast<MissKind>(i % 3) != MissKind::Missing)
                    continue;
                std::uint64_t h = i + 0x9e3779b97f4a7c15ull; // splitmix64
                h = (h ^ (h >> 30)) * 0xbf58476d1ce4e5b9ull;
                h = (h ^ (h >> 27)) * 0x94d049bb133111ebull;
                set += h ^ (h >> 31);
            }
            return set;
        }
        // `nameOf(id)` -> the name (the scene's NameTable).
        template <class F>
        MissTally tally(F&& nameOf) const
        {
            MissTally t;
            for (const std::uint32_t i : mTouched)
                t.add((i % 6) >= 3, static_cast<MissKind>(i % 3), nameOf(static_cast<std::uint32_t>(i / 6)), mCounts[i]);
            return t;
        }

    private:
        std::vector<std::uint32_t> mCounts;
        std::vector<std::uint32_t> mTouched;
    };

    // OT3-1841: when the '[gpu] frame N:' counters and names are printed; asked once a second. Every 600
    // frames, and at once for faults not printed before: a set of missing names (MissCounts::missingSet)
    // or skipped draws. The same faults said every second were half of every log line the clients sent.
    // `everySecond` (test builds: the harness reads the line per view) prints while anything is missing.
    class CountersLogGate
    {
    public:
        bool due(std::uint64_t frame, bool skipped, std::uint64_t missingSet, bool everySecond)
        {
            bool now = !mPrinted || frame >= mLast + 600;
            if (skipped || missingSet != 0)
            {
                const std::uint64_t key = missingSet * 2 + (skipped ? 1 : 0);
                const bool fresh
                    = mSeen.size() < 64 && std::find(mSeen.begin(), mSeen.end(), key) == mSeen.end();
                if (fresh)
                    mSeen.push_back(key);
                now = now || everySecond || fresh;
            }
            if (now)
            {
                mPrinted = true;
                mLast = frame;
            }
            return now;
        }

    private:
        std::vector<std::uint64_t> mSeen;
        std::uint64_t mLast = 0;
        bool mPrinted = false;
    };

    // A miss classified once per key (a missing texture's name id, unit and bound source); every
    // later miss reads the cached kind. `first` says whether this call classified (and should log).
    class MissKindCache
    {
    public:
        template <class F>
        MissKind get(std::uint64_t key, bool& first, F&& classify)
        {
            const auto it = mKinds.find(key);
            first = it == mKinds.end();
            if (!first)
                return static_cast<MissKind>(it->second);
            const MissKind k = classify();
            mKinds.emplace(key, static_cast<std::uint8_t>(k));
            return k;
        }
        std::size_t size() const { return mKinds.size(); }

    private:
        std::unordered_map<std::uint64_t, std::uint8_t> mKinds;
    };
    // OT3-1793: the [telemetry] line's health fields, summed over its 5 s window (not per frame):
    // draws that missed a WGSL module, a texture or a uniform GL has, draws skipped, primitives
    // deferred while their async pipeline was pending (OT3-1789), async creations that failed and
    // textures the bridge could not convert. Per-frame values go in with addFrame; running totals
    // (pipeline and texture counters that only grow) with addTotals, which keeps the last total seen
    // so only the growth since lands in the window. take() returns the sums and starts a new window.
    struct HealthWindow
    {
        struct Sums
        {
            std::uint64_t missModules = 0, missTextures = 0, missUniforms = 0, skippedDraws = 0;
            std::uint64_t deferredDraws = 0, asyncFail = 0, texSkipped = 0;
        };
        void addFrame(std::uint64_t missModules, std::uint64_t missTextures, std::uint64_t missUniforms,
            std::uint64_t skipped)
        {
            mSums.missModules += missModules;
            mSums.missTextures += missTextures;
            mSums.missUniforms += missUniforms;
            mSums.skippedDraws += skipped;
        }
        void addTotals(std::uint64_t deferredTotal, std::uint64_t asyncFailTotal, std::uint64_t texSkippedTotal)
        {
            mSums.deferredDraws += grow(deferredTotal, mSeenDeferred);
            mSums.asyncFail += grow(asyncFailTotal, mSeenAsyncFail);
            mSums.texSkipped += grow(texSkippedTotal, mSeenTexSkipped);
        }
        Sums take()
        {
            const Sums s = mSums;
            mSums = Sums{};
            return s;
        }

    private:
        // A total below the last one seen (a counter reset) counts from 0.
        static std::uint64_t grow(std::uint64_t total, std::uint64_t& seen)
        {
            const std::uint64_t d = total >= seen ? total - seen : total;
            seen = total;
            return d;
        }
        Sums mSums;
        std::uint64_t mSeenDeferred = 0, mSeenAsyncFail = 0, mSeenTexSkipped = 0;
    };
}
