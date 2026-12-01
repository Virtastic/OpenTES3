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

    /// The most levels the atlas copies block for block (a 16-texel gutter: levels 0, 1 and 2, where
    /// the gutter is 16, 8 and 4 texels); every level below is rebuilt from the last copied one.
    constexpr int sAtlasMaxExactLevels = 3;

    /// The stored mip levels a texture of w x h needs to be packed: OT3-1069, down to the level where
    /// its shorter side is 8 texels (two blocks) or less, or sAtlasMaxExactLevels levels if that is
    /// fewer (the atlas never copies more). The retail textures stop at 8 texels (5,084 of the 6,245
    /// DDS in the three BSAs); the old gate wanted 4 and so refused 81% of them on their mips alone.
    int atlasMipLevelsNeeded(int w, int h);

    /// Why a texture cannot be packed: "" when it can, "notDxt" (not DXT1/DXT3/DXT5, not a
    /// power-of-two 4..maxTile on both sides, or no image data), "mipsShort" (a stored mip chain that
    /// stops above atlasMipLevelsNeeded: a texture without them would cost every other tile of its
    /// atlas their copied levels).
    const char* atlasRefusal(const osg::Image& image, int maxTile = 1024);
    inline bool isAtlasable(const osg::Image& image, int maxTile = 1024)
    {
        return *atlasRefusal(image, maxTile) == '\0';
    }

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
        /// Levels copied block for block: the gutter's (16: 3, 8: 2, 4: 1), but no more than the
        /// shortest stored chain of the inputs (OT3-1069: a 16-texel tile stopping at 8 has 2).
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

        /// OT3-1069: why the textured shapes were not packed, one count per shape group (a group with
        /// a unit-0 texture and geometry under it, as nifosg builds a shape) per template load, by the
        /// first reason met in this order. Published even when nothing was built, so the telemetry
        /// can tell "nothing qualified" from "everything was refused".
        std::uint64_t mMeshesScanned = 0; // templates the pass ran over
        std::uint64_t mShapesScanned = 0; // textured shape groups it looked at
        std::uint64_t mWhyUnits = 0; // more than one texture unit, a unit-0 texture that is not the diffuse map, or more than one UV set
        std::uint64_t mWhyControllers = 0; // an update/event callback (a controller) or an effect on the shape
        std::uint64_t mWhyTexMat = 0; // a texture matrix on the shape or above it
        std::uint64_t mWhyRigMorph = 0; // rig or morph geometry (rebuilds its arrays), or a geometry with its own state
        std::uint64_t mWhyUvRange = 0; // unit-0 UVs outside [0,1] (a tiling texture)
        std::uint64_t mWhyNotDxt = 0; // not DXT1/3/5, not a power of two, or too large
        std::uint64_t mWhyMipsShort = 0; // a stored mip chain shorter than atlasMipLevelsNeeded
        std::uint64_t mWhySingle = 0; // no sibling to share an atlas with (or every sibling has the same texture)
        std::uint64_t mWhyStateDiffers = 0; // siblings exist, but their state differs in more than the texture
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
