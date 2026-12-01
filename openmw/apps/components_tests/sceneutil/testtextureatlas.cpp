#include <components/sceneutil/textureatlas.hpp>
#include <components/sceneutil/texturetype.hpp>

#include <osg/Geometry>
#include <osg/Group>
#include <osg/Material>
#include <osg/TexMat>
#include <osg/Texture2D>

#include <gtest/gtest.h>

#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <vector>

namespace
{
    using namespace SceneUtil;

    int blockBytesOf(GLenum format)
    {
        return format == GL_COMPRESSED_RGBA_S3TC_DXT5_EXT || format == GL_COMPRESSED_RGBA_S3TC_DXT3_EXT ? 16 : 8;
    }

    // A DXT image of w x h with `levels` mip levels (0: the full chain); every byte of level l's
    // blocks comes from `byteAt(level, blockIndex, byte)`.
    template <class F>
    osg::ref_ptr<osg::Image> makeDxtWith(int w, int h, GLenum format, int levels, F byteAt)
    {
        const int bb = blockBytesOf(format);
        int full = 1;
        for (int d = std::max(w, h); d > 1; d /= 2)
            ++full;
        const int n = levels == 0 ? full : levels;
        osg::Image::MipmapDataType offsets;
        std::vector<std::size_t> sizes;
        std::size_t total = 0;
        for (int l = 0; l < n; ++l)
        {
            const int lw = std::max(1, w >> l), lh = std::max(1, h >> l);
            if (l > 0)
                offsets.push_back(static_cast<unsigned>(total));
            sizes.push_back(static_cast<std::size_t>((lw + 3) / 4) * ((lh + 3) / 4) * bb);
            total += sizes.back();
        }
        unsigned char* data = new unsigned char[total];
        std::size_t at = 0;
        for (std::size_t l = 0; l < sizes.size(); ++l)
        {
            for (std::size_t i = 0; i < sizes[l]; ++i)
                data[at + i] = byteAt(static_cast<int>(l), static_cast<int>(i / bb), static_cast<int>(i % bb));
            at += sizes[l];
        }
        osg::ref_ptr<osg::Image> img = new osg::Image;
        img->setImage(w, h, 1, format, format, GL_UNSIGNED_BYTE, data, osg::Image::USE_NEW_DELETE);
        img->setMipmapLevels(offsets);
        return img;
    }

    // Every block of level l filled with byte `fill + l`, so contents can be checked block by block.
    osg::ref_ptr<osg::Image> makeDxt(int w, int h, unsigned char fill, GLenum format = GL_COMPRESSED_RGB_S3TC_DXT1_EXT)
    {
        return makeDxtWith(w, h, format, 0, [fill](int l, int, int) { return static_cast<unsigned char>(fill + l); });
    }

    // Distinct pseudo-random blocks: a texel read from the wrong block or the wrong place shows.
    osg::ref_ptr<osg::Image> makeNoise(int w, int h, unsigned seed, GLenum format = GL_COMPRESSED_RGBA_S3TC_DXT5_EXT)
    {
        return makeDxtWith(w, h, format, 0, [seed](int l, int block, int byte) {
            std::uint32_t x = seed * 2654435761u ^ (l * 40503u + block * 9973u + byte * 131u);
            x ^= x >> 13;
            x *= 0x5bd1e995u;
            x ^= x >> 15;
            return static_cast<unsigned char>(x);
        });
    }

    // A texture whose every texel is one colour (both endpoints that colour).
    osg::ref_ptr<osg::Image> makeSolid(int w, int h, unsigned short c565)
    {
        return makeDxtWith(w, h, GL_COMPRESSED_RGB_S3TC_DXT1_EXT, 0, [c565](int, int, int byte) {
            if (byte < 4)
                return static_cast<unsigned char>((byte % 2 == 0) ? (c565 & 0xff) : (c565 >> 8));
            return static_cast<unsigned char>(0);
        });
    }

    unsigned char blockAt(const osg::Image& atlas, int level, int px, int py, int bb)
    {
        const int rowBlocks = std::max(4, atlas.s() >> level) / 4;
        return atlas.getMipmapData(level)[(static_cast<std::size_t>(py / 4) * rowBlocks + px / 4) * bb];
    }

    // The decoded texel (x, y) of a level of a DXT image.
    std::vector<unsigned char> texel(const osg::Image& img, int level, int x, int y)
    {
        const GLenum format = img.getPixelFormat();
        const int bb = blockBytesOf(format);
        const int lw = std::max(1, img.s() >> level);
        const int rowBlocks = std::max(1, (lw + 3) / 4);
        const unsigned char* block
            = img.getMipmapData(level) + (static_cast<std::size_t>(y / 4) * rowBlocks + x / 4) * bb;
        unsigned char rgba[64];
        decodeDxtBlock(block, format, rgba);
        const int j = (y % 4) * 4 + x % 4;
        return { rgba[j * 4], rgba[j * 4 + 1], rgba[j * 4 + 2], rgba[j * 4 + 3] };
    }

    int wrapRef(int x, int n, AtlasWrap w)
    {
        if (w == AtlasWrap::Clamp)
            return std::min(std::max(x, 0), n - 1);
        if (w == AtlasWrap::Mirror)
        {
            const int m = ((x % (2 * n)) + 2 * n) % (2 * n);
            return m < n ? m : 2 * n - 1 - m;
        }
        return ((x % n) + n) % n;
    }

    TEST(SceneUtilTextureAtlas, acceptsOnlyPowerOfTwoS3tcWithMips)
    {
        EXPECT_TRUE(isAtlasable(*makeDxt(64, 32, 1)));
        EXPECT_FALSE(isAtlasable(*makeDxt(64, 32, 1), 32));
        osg::ref_ptr<osg::Image> rgba = new osg::Image;
        rgba->allocateImage(64, 64, 1, GL_RGBA, GL_UNSIGNED_BYTE);
        EXPECT_FALSE(isAtlasable(*rgba));
        osg::ref_ptr<osg::Image> npot = makeDxt(64, 64, 1);
        npot->setImage(48, 64, 1, GL_COMPRESSED_RGB_S3TC_DXT1_EXT, GL_COMPRESSED_RGB_S3TC_DXT1_EXT, GL_UNSIGNED_BYTE,
            new unsigned char[12 * 16 * 8], osg::Image::USE_NEW_DELETE);
        EXPECT_FALSE(isAtlasable(*npot));
        // OT3-1069: no mips (or a chain cut short above one block) would cost the whole atlas its mips.
        auto noMips = makeDxtWith(64, 64, GL_COMPRESSED_RGB_S3TC_DXT1_EXT, 1, [](int, int, int) { return 1; });
        EXPECT_FALSE(isAtlasable(*noMips));
        auto short3 = makeDxtWith(64, 64, GL_COMPRESSED_RGB_S3TC_DXT1_EXT, 3, [](int, int, int) { return 1; });
        EXPECT_FALSE(isAtlasable(*short3));
        auto toBlock = makeDxtWith(64, 64, GL_COMPRESSED_RGB_S3TC_DXT1_EXT, 5, [](int, int, int) { return 1; });
        EXPECT_TRUE(isAtlasable(*toBlock));
    }

    TEST(SceneUtilTextureAtlas, refusesAnAtlasWithAnInputWithoutMips)
    {
        auto a = makeDxt(64, 64, 10);
        auto flat = makeDxtWith(64, 64, GL_COMPRESSED_RGB_S3TC_DXT1_EXT, 1, [](int, int, int) { return 50; });
        AtlasResult r = buildDxtAtlas({ a.get(), flat.get() });
        EXPECT_FALSE(r.mImage);
        EXPECT_STREQ(r.mRefused, "inputs");
    }

    TEST(SceneUtilTextureAtlas, copiesTilesExactlyAndKeepsAFullMipChain)
    {
        auto a = makeDxt(64, 64, 10);
        auto b = makeDxt(32, 32, 50);
        auto c = makeDxt(32, 32, 90);
        AtlasResult r = buildDxtAtlas({ a.get(), b.get(), c.get() });
        ASSERT_TRUE(r.mImage);
        ASSERT_EQ(r.mRects.size(), 3u);
        EXPECT_EQ(r.mImage->getPixelFormat(), static_cast<GLenum>(GL_COMPRESSED_RGB_S3TC_DXT1_EXT));
        const int W = r.mImage->s(), H = r.mImage->t();
        EXPECT_EQ(W & (W - 1), 0);
        EXPECT_EQ(H & (H - 1), 0);
        // A full chain down to 1x1, not the old stop where the smallest tile was one block.
        int full = 1;
        for (int d = std::max(W, H); d > 1; d /= 2)
            ++full;
        EXPECT_EQ(static_cast<int>(r.mImage->getNumMipmapLevels()), full);
        // 32-texel tiles: a 4-texel gutter (the widest that costs no more than one block): level 0 exact.
        EXPECT_GE(r.mGutter, 4);
        EXPECT_EQ(r.mExactLevels, r.mGutter == 16 ? 3 : r.mGutter == 8 ? 2 : 1);

        const osg::Image* imgs[] = { a.get(), b.get(), c.get() };
        const unsigned char fills[] = { 10, 50, 90 };
        for (int i = 0; i < 3; ++i)
        {
            const osg::Vec4f& rect = r.mRects[i];
            const auto [px, py] = r.mOrigins[i];
            EXPECT_EQ(px % 4, 0);
            EXPECT_EQ(py % 4, 0);
            // UV [0,1] maps exactly onto the tile: no inset, no stretch.
            EXPECT_FLOAT_EQ(rect.x(), static_cast<float>(px) / W);
            EXPECT_FLOAT_EQ(rect.y(), static_cast<float>(py) / H);
            EXPECT_FLOAT_EQ(rect.z(), static_cast<float>(imgs[i]->s()) / W);
            EXPECT_FLOAT_EQ(rect.w(), static_cast<float>(imgs[i]->t()) / H);
            for (int l = 0; l < r.mExactLevels; ++l)
            {
                EXPECT_EQ(blockAt(*r.mImage, l, px >> l, py >> l, 8), fills[i] + l) << "tile " << i << " level " << l;
                EXPECT_EQ(blockAt(*r.mImage, l, ((px + imgs[i]->s()) >> l) - 4, ((py + imgs[i]->t()) >> l) - 4, 8),
                    fills[i] + l)
                    << "tile " << i << " level " << l << " far corner";
            }
        }
    }

    // OT3-1069: THE BLEEDING. Every texel within the gutter of a tile reads what the original
    // texture's wrap mode samples there, on every exact level; the old atlas put the neighbouring
    // tile right there (and its half-texel inset only covered level 0).
    TEST(SceneUtilTextureAtlas, gutterHoldsWhatTheWrapModeSamples)
    {
        const GLenum formats[] = { GL_COMPRESSED_RGB_S3TC_DXT1_EXT, GL_COMPRESSED_RGBA_S3TC_DXT1_EXT,
            GL_COMPRESSED_RGBA_S3TC_DXT3_EXT, GL_COMPRESSED_RGBA_S3TC_DXT5_EXT };
        for (GLenum format : formats)
        {
            auto a = makeNoise(128, 64, 1, format);
            auto b = makeNoise(64, 64, 2, format);
            auto c = makeNoise(64, 128, 3, format);
            std::vector<AtlasInput> in{ { a.get(), AtlasWrap::Repeat, AtlasWrap::Repeat },
                { b.get(), AtlasWrap::Clamp, AtlasWrap::Mirror }, { c.get(), AtlasWrap::Mirror, AtlasWrap::Clamp } };
            AtlasResult r = buildDxtAtlas(in);
            ASSERT_TRUE(r.mImage) << r.mRefused;
            EXPECT_EQ(r.mGutter, 16) << "64-texel tiles take the widest gutter when it costs no more";
            for (std::size_t i = 0; i < in.size(); ++i)
            {
                const osg::Image& src = *in[i].mImage;
                for (int l = 0; l < r.mExactLevels; ++l)
                {
                    const int tw = src.s() >> l, th = src.t() >> l, g = r.mGutter >> l;
                    const int ox = r.mOrigins[i].first >> l, oy = r.mOrigins[i].second >> l;
                    for (int y = -g; y < th + g; ++y)
                        for (int x = -g; x < tw + g; ++x)
                        {
                            // Inside and along the border: every texel; deeper inside, a sample.
                            if (x >= 2 && x < tw - 2 && y >= 2 && y < th - 2 && (x + y) % 7 != 0)
                                continue;
                            const auto want = texel(src, l, wrapRef(x, tw, in[i].mWrapS), wrapRef(y, th, in[i].mWrapT));
                            const auto got = texel(*r.mImage, l, ox + x, oy + y);
                            ASSERT_EQ(got, want) << "format " << format << " tile " << i << " level " << l << " at "
                                                 << x << "," << y;
                        }
                }
            }
        }
    }

    // The rebuilt levels (where a tile is under one block) still show each tile's own colour.
    TEST(SceneUtilTextureAtlas, rebuiltLevelsKeepEachTilesColour)
    {
        auto red = makeSolid(32, 32, 0xf800);
        auto blue = makeSolid(32, 32, 0x001f);
        AtlasResult r = buildDxtAtlas({ red.get(), blue.get() });
        ASSERT_TRUE(r.mImage);
        const int levels = static_cast<int>(r.mImage->getNumMipmapLevels());
        EXPECT_GT(levels, r.mExactLevels);
        for (int l = 0; l < levels; ++l)
        {
            const int span = 32 >> l;
            if (span < 2)
                break;
            // The middle texel of each tile at this level.
            const auto rc = texel(*r.mImage, l, (r.mOrigins[0].first >> l) + span / 2, (r.mOrigins[0].second >> l) + span / 2);
            const auto bc = texel(*r.mImage, l, (r.mOrigins[1].first >> l) + span / 2, (r.mOrigins[1].second >> l) + span / 2);
            EXPECT_GE(rc[0], 240) << "level " << l;
            EXPECT_LE(rc[2], 16) << "level " << l;
            EXPECT_GE(bc[2], 240) << "level " << l;
            EXPECT_LE(bc[0], 16) << "level " << l;
        }
    }

    TEST(SceneUtilTextureAtlas, encoderRoundTrips)
    {
        // A smooth gradient survives within a few levels per channel.
        unsigned char rgba[64], block[16], back[64];
        for (int i = 0; i < 16; ++i)
        {
            rgba[i * 4] = static_cast<unsigned char>(40 + i * 8);
            rgba[i * 4 + 1] = static_cast<unsigned char>(100 + i * 4);
            rgba[i * 4 + 2] = static_cast<unsigned char>(200 - i * 6);
            rgba[i * 4 + 3] = static_cast<unsigned char>(i * 17);
        }
        for (GLenum f : { GL_COMPRESSED_RGB_S3TC_DXT1_EXT, GL_COMPRESSED_RGBA_S3TC_DXT3_EXT,
                 GL_COMPRESSED_RGBA_S3TC_DXT5_EXT })
        {
            encodeDxtBlock(rgba, f, block);
            decodeDxtBlock(block, f, back);
            for (int i = 0; i < 16; ++i)
            {
                for (int c = 0; c < 3; ++c)
                    EXPECT_LE(std::abs(back[i * 4 + c] - rgba[i * 4 + c]), 24) << "format " << f << " texel " << i;
                if (f == GL_COMPRESSED_RGBA_S3TC_DXT3_EXT)
                    EXPECT_EQ(back[i * 4 + 3], rgba[i * 4 + 3]) << "texel " << i;
                else if (f == GL_COMPRESSED_RGBA_S3TC_DXT5_EXT)
                    EXPECT_LE(std::abs(back[i * 4 + 3] - rgba[i * 4 + 3]), 19) << "texel " << i;
                else
                    EXPECT_EQ(back[i * 4 + 3], 255);
            }
        }
        // Punch-through DXT1 keeps its holes; a fully transparent block stays transparent.
        for (int i = 0; i < 16; ++i)
            rgba[i * 4 + 3] = (i % 3 == 0) ? 0 : 255;
        encodeDxtBlock(rgba, GL_COMPRESSED_RGBA_S3TC_DXT1_EXT, block);
        decodeDxtBlock(block, GL_COMPRESSED_RGBA_S3TC_DXT1_EXT, back);
        for (int i = 0; i < 16; ++i)
            EXPECT_EQ(back[i * 4 + 3], (i % 3 == 0) ? 0 : 255) << "texel " << i;
        for (int i = 0; i < 16; ++i)
            rgba[i * 4 + 3] = 0;
        encodeDxtBlock(rgba, GL_COMPRESSED_RGBA_S3TC_DXT1_EXT, block);
        decodeDxtBlock(block, GL_COMPRESSED_RGBA_S3TC_DXT1_EXT, back);
        for (int i = 0; i < 16; ++i)
            EXPECT_EQ(back[i * 4 + 3], 0);
        // A solid colour is exact (up to 565).
        for (int i = 0; i < 16; ++i)
        {
            rgba[i * 4] = 255;
            rgba[i * 4 + 1] = 0;
            rgba[i * 4 + 2] = 0;
            rgba[i * 4 + 3] = 255;
        }
        encodeDxtBlock(rgba, GL_COMPRESSED_RGB_S3TC_DXT1_EXT, block);
        decodeDxtBlock(block, GL_COMPRESSED_RGB_S3TC_DXT1_EXT, back);
        for (int i = 0; i < 16; ++i)
            EXPECT_EQ(std::vector<unsigned char>(back + i * 4, back + i * 4 + 4),
                (std::vector<unsigned char>{ 255, 0, 0, 255 }));
    }

    TEST(SceneUtilTextureAtlas, refusesMixedFormatsSingleImagesOversizeAndWaste)
    {
        auto a = makeDxt(64, 64, 1);
        auto d5 = makeDxt(64, 64, 1, GL_COMPRESSED_RGBA_S3TC_DXT5_EXT);
        EXPECT_FALSE(buildDxtAtlas({ a.get(), d5.get() }).mImage);
        EXPECT_FALSE(buildDxtAtlas({ a.get() }).mImage);
        auto big1 = makeDxt(1024, 1024, 1);
        auto big2 = makeDxt(1024, 1024, 2);
        AtlasResult tooBig = buildDxtAtlas({ big1.get(), big2.get() }, 1024);
        EXPECT_FALSE(tooBig.mImage);
        EXPECT_STREQ(tooBig.mRefused, "fit");
        // Two 1024s plus gutters need 4096x2048: past 2048.
        EXPECT_FALSE(buildDxtAtlas({ big1.get(), big2.get() }, 2048).mImage);
        auto m1 = makeDxt(512, 512, 1);
        auto m2 = makeDxt(512, 512, 2);
        EXPECT_TRUE(buildDxtAtlas({ m1.get(), m2.get() }, 2048).mImage);
        // A tiny pair whose gutters would make the atlas more than sAtlasMaxWaste times their area.
        auto t1 = makeDxt(4, 4, 1);
        auto t2 = makeDxt(4, 4, 2);
        AtlasResult tiny = buildDxtAtlas({ t1.get(), t2.get() });
        EXPECT_FALSE(tiny.mImage);
        EXPECT_STREQ(tiny.mRefused, "waste");
    }

    TEST(SceneUtilTextureAtlas, remapsOnlyUnitRangeCoordinates)
    {
        osg::ref_ptr<osg::Vec2Array> uv = new osg::Vec2Array;
        uv->push_back({ 0, 0 });
        uv->push_back({ 1, 1 });
        uv->push_back({ 0.5f, 0.25f });
        EXPECT_TRUE(texCoordsInUnitRange(*uv));
        remapTexCoords(*uv, osg::Vec4f(0.5f, 0.25f, 0.5f, 0.25f));
        EXPECT_EQ((*uv)[0], osg::Vec2f(0.5f, 0.25f));
        EXPECT_EQ((*uv)[1], osg::Vec2f(1.f, 0.5f));
        EXPECT_EQ((*uv)[2], osg::Vec2f(0.75f, 0.3125f));
        uv->push_back({ 1.5f, 0 });
        EXPECT_FALSE(texCoordsInUnitRange(*uv));
    }

    // The shape layout nifosg produces: a group per shape carrying the texture, with the geometry
    // under it.
    osg::ref_ptr<osg::Group> shape(osg::Image* img, osg::Material* mat, std::vector<osg::Vec2f> uvs,
        osg::Texture::WrapMode wrap = osg::Texture::REPEAT)
    {
        osg::ref_ptr<osg::Group> g = new osg::Group;
        osg::StateSet* ss = g->getOrCreateStateSet();
        osg::ref_ptr<osg::Texture2D> tex = new osg::Texture2D(img);
        tex->setWrap(osg::Texture::WRAP_S, wrap);
        tex->setWrap(osg::Texture::WRAP_T, wrap);
        ss->setTextureAttributeAndModes(0, tex, osg::StateAttribute::ON);
        ss->setTextureAttributeAndModes(0, new SceneUtil::TextureType("diffuseMap"), osg::StateAttribute::ON);
        ss->setAttributeAndModes(mat, osg::StateAttribute::ON);
        osg::ref_ptr<osg::Geometry> geom = new osg::Geometry;
        osg::ref_ptr<osg::Vec3Array> verts = new osg::Vec3Array(static_cast<unsigned>(uvs.size()));
        geom->setVertexArray(verts);
        geom->setTexCoordArray(0, new osg::Vec2Array(uvs.begin(), uvs.end()), osg::Array::BIND_PER_VERTEX);
        g->addChild(geom);
        return g;
    }

    const osg::Texture2D* texOf(osg::Group* g)
    {
        return static_cast<const osg::Texture2D*>(
            g->getStateSet()->getTextureAttribute(0, osg::StateAttribute::TEXTURE));
    }

    const osg::Vec2Array& uvOf(osg::Group* g)
    {
        return *static_cast<const osg::Vec2Array*>(g->getChild(0)->asGeometry()->getTexCoordArray(0));
    }

    TEST(SceneUtilTextureAtlas, sharesOneAtlasBetweenSiblingsThatDifferOnlyInTexture)
    {
        resetAtlasStats();
        auto a = makeDxt(64, 64, 1);
        auto b = makeDxt(64, 64, 2);
        osg::ref_ptr<osg::Material> mat = new osg::Material;
        osg::ref_ptr<osg::Material> sameMat = new osg::Material; // equal by value
        osg::ref_ptr<osg::Group> root = new osg::Group;
        auto s1 = shape(a.get(), mat.get(), { { 0, 0 }, { 1, 1 } });
        auto s2 = shape(b.get(), sameMat.get(), { { 0, 0 }, { 1, 1 } });
        auto tiled = shape(b.get(), mat.get(), { { 0, 0 }, { 4, 4 } }); // wraps: must keep its texture
        root->addChild(s1);
        root->addChild(s2);
        root->addChild(tiled);
        const osg::Array* tiledUv = tiled->getChild(0)->asGeometry()->getTexCoordArray(0);

        EXPECT_EQ(atlasTextures(*root), 2u);
        EXPECT_EQ(texOf(s1), texOf(s2));
        const osg::Image* atlas = texOf(s1)->getImage();
        EXPECT_NE(texOf(tiled), texOf(s1));
        EXPECT_EQ(tiled->getChild(0)->asGeometry()->getTexCoordArray(0), tiledUv);
        // (0,0) and (1,1) land exactly on a 64-texel tile's corners.
        const auto& uv1 = uvOf(s1);
        const auto& uv2 = uvOf(s2);
        EXPECT_NE(uv1[0], uv2[0]);
        for (const auto* uv : { &uv1, &uv2 })
        {
            EXPECT_FLOAT_EQ(((*uv)[1].x() - (*uv)[0].x()) * atlas->s(), 64.f);
            EXPECT_FLOAT_EQ(((*uv)[1].y() - (*uv)[0].y()) * atlas->t(), 64.f);
        }

        const AtlasStats st = atlasStats();
        EXPECT_EQ(st.mMeshes, 1u);
        EXPECT_EQ(st.mAtlases, 1u);
        EXPECT_EQ(st.mTiles, 2u);
        EXPECT_EQ(st.mShapes, 2u);
        EXPECT_EQ(st.mStatesMerged, 1u);
        EXPECT_EQ(st.mBuiltBytes, atlas->getTotalSizeInBytesIncludingMipmaps());
        EXPECT_GE(st.mLiveBytes, static_cast<std::int64_t>(st.mBuiltBytes));
        const std::int64_t live = st.mLiveBytes;
        root = nullptr;
        s1 = s2 = tiled = nullptr;
        EXPECT_EQ(atlasStats().mLiveBytes, live - static_cast<std::int64_t>(st.mBuiltBytes))
            << "the atlas leaves the live bytes with its template";
    }

    TEST(SceneUtilTextureAtlas, aClampTexturesGutterRepeatsItsEdge)
    {
        auto a = makeNoise(64, 64, 7, GL_COMPRESSED_RGB_S3TC_DXT1_EXT);
        auto b = makeNoise(64, 64, 8, GL_COMPRESSED_RGB_S3TC_DXT1_EXT);
        osg::ref_ptr<osg::Material> mat = new osg::Material;
        osg::ref_ptr<osg::Group> root = new osg::Group;
        auto s1 = shape(a.get(), mat.get(), { { 0, 0 }, { 1, 1 } }, osg::Texture::CLAMP_TO_EDGE);
        auto s2 = shape(b.get(), mat.get(), { { 0, 0 }, { 1, 1 } });
        root->addChild(s1);
        root->addChild(s2);
        ASSERT_EQ(atlasTextures(*root), 2u);
        const osg::Image& atlas = *texOf(s1)->getImage();
        const int ox = static_cast<int>(uvOf(s1)[0].x() * atlas.s()), oy = static_cast<int>(uvOf(s1)[0].y() * atlas.t());
        for (int y = 0; y < 64; y += 9)
        {
            EXPECT_EQ(texel(atlas, 0, ox - 1, oy + y), texel(*a, 0, 0, y)) << "clamped left of row " << y;
            EXPECT_EQ(texel(atlas, 0, ox + 64, oy + y), texel(*a, 0, 63, y)) << "clamped right of row " << y;
        }
        const int px = static_cast<int>(uvOf(s2)[0].x() * atlas.s()), py = static_cast<int>(uvOf(s2)[0].y() * atlas.t());
        for (int y = 0; y < 64; y += 9)
            EXPECT_EQ(texel(atlas, 0, px - 1, py + y), texel(*b, 0, 63, y)) << "repeated left of row " << y;
    }

    TEST(SceneUtilTextureAtlas, keepsTexturesWithNamesakeMapsAndThoseUnderATexMat)
    {
        resetAtlasStats();
        auto a = makeDxt(64, 64, 1);
        auto b = makeDxt(64, 64, 2);
        a->setFileName("textures/a.dds");
        b->setFileName("textures/b.dds");
        osg::ref_ptr<osg::Material> mat = new osg::Material;
        {
            osg::ref_ptr<osg::Group> root = new osg::Group;
            root->addChild(shape(a.get(), mat.get(), { { 0, 0 } }));
            root->addChild(shape(b.get(), mat.get(), { { 0, 0 } }));
            // b has a b_n.dds: it keeps its own texture, and a alone makes no atlas.
            EXPECT_EQ(atlasTextures(*root, 2048,
                          [](const osg::Image& img) { return img.getFileName() == "textures/b.dds"; }),
                0u);
            EXPECT_EQ(atlasStats().mKept, 1u);
        }
        {
            osg::ref_ptr<osg::Group> root = new osg::Group;
            osg::ref_ptr<osg::Group> animated = new osg::Group;
            animated->getOrCreateStateSet()->setTextureAttribute(0, new osg::TexMat);
            animated->addChild(shape(a.get(), mat.get(), { { 0, 0 } }));
            animated->addChild(shape(b.get(), mat.get(), { { 0, 0 } }));
            root->addChild(animated);
            EXPECT_EQ(atlasTextures(*root), 0u) << "a texture matrix above the shapes would move atlas UVs";
        }
    }

    TEST(SceneUtilTextureAtlas, leavesShapesWithDifferentStateAlone)
    {
        auto a = makeDxt(64, 64, 1);
        auto b = makeDxt(64, 64, 2);
        osg::ref_ptr<osg::Material> red = new osg::Material;
        red->setDiffuse(osg::Material::FRONT_AND_BACK, osg::Vec4f(1, 0, 0, 1));
        osg::ref_ptr<osg::Material> blue = new osg::Material;
        blue->setDiffuse(osg::Material::FRONT_AND_BACK, osg::Vec4f(0, 0, 1, 1));
        osg::ref_ptr<osg::Group> root = new osg::Group;
        root->addChild(shape(a.get(), red.get(), { { 0, 0 } }));
        root->addChild(shape(b.get(), blue.get(), { { 0, 0 } }));
        EXPECT_EQ(atlasTextures(*root), 0u);
    }
}
