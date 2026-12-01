#ifndef OPENMW_COMPONENTS_SCENEUTIL_TEXTUREATLAS_H
#define OPENMW_COMPONENTS_SCENEUTIL_TEXTUREATLAS_H

#include <cstdint>
#include <functional>
#include <vector>

#include <osg/Array>
#include <osg/Image>
#include <osg/Vec4f>
#include <osg/ref_ptr>

namespace osg
{
    class Node;
}

namespace SceneUtil
{
    /// OT3-211: load-time texture atlasing ("our Project Atlas"), written from scratch.
    ///
    /// Per mesh: the base textures of sibling shapes that differ ONLY in that texture are packed
    /// into one S3TC atlas and the shapes' UVs remapped into it. Their state sets then compare
    /// equal, so the Optimizer's SHARE_DUPLICATE_STATE + MERGE_GEOMETRY (and object paging, which
    /// merges the same templates for distant statics) collapse them into fewer draw calls.
    ///
    /// OT3-1069: SAMPLED EXACTLY AS THE TEXTURE IT REPLACES. Each tile sits inside a gutter of
    /// `mGutter` texels holding what the texture's own wrap mode would sample beyond its edge
    /// (repeat: the opposite edge; clamp: the edge texels; mirror: the mirrored edge). The gutter
    /// is built by copying DXT blocks with their texel indices permuted (lossless: same endpoints),
    /// so bilinear, trilinear and anisotropic taps near a tile's edge read the same texels as on
    /// the original texture and never the neighbouring tile, on every level where the gutter is at
    /// least one block (`mExactLevels`). The tiles' own DXT blocks are copied unchanged on those
    /// levels. The levels below (where a tile or its gutter is smaller than a block) are rebuilt
    /// down to 1x1 from the last exact level (decoded, box-filtered, re-encoded in the same
    /// format), so the atlas keeps a full mip chain: the old atlas stopped its chain where the
    /// smallest tile was one block and lost every mip when one input had none, and sampled the
    /// neighbouring tile at every level below the first (its half-texel inset only held at level 0).
    /// UVs map [0,1] onto the tile exactly (no inset, no stretch).

    /// How a texture is sampled past its edge (the original Texture2D's wrap mode).
    enum class AtlasWrap
    {
        Repeat,
        Clamp,
        Mirror,
    };

    /// A texture the packer can take: DXT1/DXT3/DXT5, power-of-two, 4..maxTile on both sides,
    /// image data present, and mipmaps down to the level where its shorter side is one block (a
    /// texture without them would cost every other tile of its atlas their mip chain).
    bool isAtlasable(const osg::Image& image, int maxTile = 1024);

    struct AtlasInput
    {
        const osg::Image* mImage = nullptr;
        AtlasWrap mWrapS = AtlasWrap::Repeat;
        AtlasWrap mWrapT = AtlasWrap::Repeat;
    };

    struct AtlasResult
    {
        osg::ref_ptr<osg::Image> mImage;
        /// Per input: (u offset, v offset, u scale, v scale) mapping a [0,1] UV onto its tile exactly.
        std::vector<osg::Vec4f> mRects;
        /// Per input: the tile's texel origin at level 0 (inside its gutter).
        std::vector<std::pair<int, int>> mOrigins;
        int mGutter = 0;
        int mExactLevels = 0;
        /// The atlas's bytes, every level included.
        std::size_t mBytes = 0;
        /// Why there is no image: "" when there is one, else "inputs", "fit" or "waste".
        const char* mRefused = "";
    };

    /// The atlas may be at most this many times the summed area of its tiles (level 0) before the
    /// packer refuses it: gutters plus the power-of-two rounding can make a small set of tiles cost
    /// several times their own size, which the draws it saves do not pay for.
    constexpr float sAtlasMaxWaste = 4.f;

    /// Packs inputs that are all isAtlasable and share one pixel format into a power-of-two atlas
    /// no larger than maxSize (see above). Returns an empty result (mRefused says why) if they do
    /// not fit, are not compatible, or the atlas would waste more than sAtlasMaxWaste.
    AtlasResult buildDxtAtlas(const std::vector<AtlasInput>& inputs, int maxSize = 2048);
    /// The same with every input repeating (the NIF default).
    AtlasResult buildDxtAtlas(const std::vector<const osg::Image*>& images, int maxSize = 2048);

    /// True if every coordinate is inside [0,1]: such UVs never wrap, so they survive remapping.
    bool texCoordsInUnitRange(const osg::Vec2Array& uvs);

    /// u' = rect.x + u * rect.z, v' = rect.y + v * rect.w
    void remapTexCoords(osg::Vec2Array& uvs, const osg::Vec4f& rect);

    /// One DXT block (8 bytes DXT1, 16 DXT3/DXT5) to 16 RGBA texels, row-major; and back. The
    /// encoder is used only for the rebuilt small mip levels.
    void decodeDxtBlock(const unsigned char* block, GLenum format, unsigned char rgba[64]);
    void encodeDxtBlock(const unsigned char rgba[64], GLenum format, unsigned char* block);

    /// What the atlas pass did this session: for the [telemetry] line and the A/B (OT3-1069).
    struct AtlasStats
    {
        std::uint64_t mMeshes = 0; // templates with at least one atlas
        std::uint64_t mAtlases = 0; // atlases built
        std::uint64_t mTiles = 0; // textures packed
        std::uint64_t mShapes = 0; // geometries moved onto an atlas
        std::uint64_t mStatesMerged = 0; // shape state sets made equal (draws each instance can save)
        std::uint64_t mBuiltBytes = 0; // every atlas built, mips included
        std::uint64_t mInputBytes = 0; // the inputs those atlases copied
        std::int64_t mLiveBytes = 0; // atlases still alive (their images not yet freed)
        std::int64_t mPeakLiveBytes = 0;
        std::uint64_t mRefusedFit = 0;
        std::uint64_t mRefusedWaste = 0;
        std::uint64_t mRefusedBudget = 0;
        std::uint64_t mKept = 0; // candidate textures kept as they are (a namesake normal/specular map)
        double mBuildMs = 0;
    };
    AtlasStats atlasStats();
    void resetAtlasStats();

    /// Atlases stop being built while the live ones hold more than this (they are freed with their
    /// templates, so building resumes when the cache lets go of them).
    constexpr std::int64_t sAtlasBudgetBytes = 192ll * 1024 * 1024;

    /// Runs the atlas pass over a freshly loaded template (before the shader visitor and the
    /// optimizer). `keep`, when given, names textures that must stay as they are (the shader visitor
    /// looks up a namesake normal or specular map by the texture's file name). Returns how many
    /// shapes were moved onto an atlas.
    unsigned atlasTextures(osg::Node& root, int maxSize = 2048,
        const std::function<bool(const osg::Image&)>& keep = {}, std::int64_t budgetBytes = sAtlasBudgetBytes);
}

#endif
