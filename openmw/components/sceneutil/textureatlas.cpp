#include "textureatlas.hpp"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <cstring>
#include <map>
#include <string>
#include <mutex>
#include <tuple>

#include <osg/Geometry>
#include <osg/Group>
#include <osg/NodeVisitor>
#include <osg/StateSet>
#include <osg/Texture2D>

#include "texturetype.hpp"

namespace SceneUtil
{
    namespace
    {
        bool isPowerOfTwo(int v)
        {
            return v > 0 && (v & (v - 1)) == 0;
        }

        int blockBytes(GLenum format)
        {
            switch (format)
            {
                case GL_COMPRESSED_RGB_S3TC_DXT1_EXT:
                case GL_COMPRESSED_RGBA_S3TC_DXT1_EXT:
                    return 8;
                case GL_COMPRESSED_RGBA_S3TC_DXT3_EXT:
                case GL_COMPRESSED_RGBA_S3TC_DXT5_EXT:
                    return 16;
                default:
                    return 0;
            }
        }

        int log2i(int v)
        {
            int r = 0;
            while (v > 1)
            {
                v >>= 1;
                ++r;
            }
            return r;
        }

        // Storage blocks along a level side of `texels` (a level smaller than a block still takes one).
        int blocksOf(int texels)
        {
            return std::max(1, (texels + 3) / 4);
        }

        std::size_t levelBytes(int w, int h, int bb)
        {
            return static_cast<std::size_t>(blocksOf(w)) * blocksOf(h) * bb;
        }

        std::mutex sStatsMutex;
        AtlasStats sStats;

        // The atlas image counts itself in the live bytes while it exists (templates leave the cache,
        // and their atlases with them).
        class AtlasImage : public osg::Image
        {
        public:
            explicit AtlasImage(std::int64_t bytes)
                : mBytes(bytes)
            {
                std::lock_guard<std::mutex> lock(sStatsMutex);
                sStats.mLiveBytes += mBytes;
                sStats.mPeakLiveBytes = std::max(sStats.mPeakLiveBytes, sStats.mLiveBytes);
            }

        protected:
            ~AtlasImage() override
            {
                std::lock_guard<std::mutex> lock(sStatsMutex);
                sStats.mLiveBytes -= mBytes;
            }

        private:
            std::int64_t mBytes;
        };

        int wrapCoord(int x, int n, AtlasWrap wrap)
        {
            switch (wrap)
            {
                case AtlasWrap::Clamp:
                    return std::clamp(x, 0, n - 1);
                case AtlasWrap::Mirror:
                {
                    const int p = 2 * n;
                    const int m = ((x % p) + p) % p;
                    return m < n ? m : p - 1 - m;
                }
                case AtlasWrap::Repeat:
                default:
                    return ((x % n) + n) % n;
            }
        }

        std::uint64_t readLe(const unsigned char* p, int bytes)
        {
            std::uint64_t v = 0;
            for (int i = bytes - 1; i >= 0; --i)
                v = (v << 8) | p[i];
            return v;
        }

        void writeLe(unsigned char* p, std::uint64_t v, int bytes)
        {
            for (int i = 0; i < bytes; ++i, v >>= 8)
                p[i] = static_cast<unsigned char>(v & 0xff);
        }

        bool hasAlphaBlock(GLenum format)
        {
            return format == GL_COMPRESSED_RGBA_S3TC_DXT3_EXT || format == GL_COMPRESSED_RGBA_S3TC_DXT5_EXT;
        }

        // A block whose texel i is the source block's texel perm[i] (row-major): the same endpoints,
        // the per-texel indices moved. Lossless.
        void permuteBlock(const unsigned char* src, unsigned char* dst, GLenum format, const int perm[16])
        {
            const int colorAt = hasAlphaBlock(format) ? 8 : 0;
            std::memcpy(dst + colorAt, src + colorAt, 4);
            const std::uint64_t idx = readLe(src + colorAt + 4, 4);
            std::uint64_t out = 0;
            for (int i = 0; i < 16; ++i)
                out |= ((idx >> (2 * perm[i])) & 3u) << (2 * i);
            writeLe(dst + colorAt + 4, out, 4);
            if (format == GL_COMPRESSED_RGBA_S3TC_DXT3_EXT)
            {
                const std::uint64_t a = readLe(src, 8);
                std::uint64_t o = 0;
                for (int i = 0; i < 16; ++i)
                    o |= ((a >> (4 * perm[i])) & 15u) << (4 * i);
                writeLe(dst, o, 8);
            }
            else if (format == GL_COMPRESSED_RGBA_S3TC_DXT5_EXT)
            {
                dst[0] = src[0];
                dst[1] = src[1];
                const std::uint64_t a = readLe(src + 2, 6);
                std::uint64_t o = 0;
                for (int i = 0; i < 16; ++i)
                    o |= ((a >> (3 * perm[i])) & 7u) << (3 * i);
                writeLe(dst + 2, o, 6);
            }
        }

        void expand565(unsigned v, unsigned char* rgb)
        {
            const unsigned r = (v >> 11) & 31, g = (v >> 5) & 63, b = v & 31;
            rgb[0] = static_cast<unsigned char>((r << 3) | (r >> 2));
            rgb[1] = static_cast<unsigned char>((g << 2) | (g >> 4));
            rgb[2] = static_cast<unsigned char>((b << 3) | (b >> 2));
        }

        unsigned pack565(float r, float g, float b)
        {
            auto q = [](float v, int max) {
                return static_cast<unsigned>(std::clamp(static_cast<int>(std::lround(v * max / 255.f)), 0, max));
            };
            return (q(r, 31) << 11) | (q(g, 63) << 5) | q(b, 31);
        }

        // The four colours a DXT1 colour block decodes to (alpha 0 for the transparent entry).
        void colorPalette(unsigned c0, unsigned c1, bool fourColor, bool punchAlpha, unsigned char pal[4][4])
        {
            expand565(c0, pal[0]);
            expand565(c1, pal[1]);
            pal[0][3] = pal[1][3] = 255;
            for (int ch = 0; ch < 3; ++ch)
            {
                if (fourColor)
                {
                    pal[2][ch] = static_cast<unsigned char>((2 * pal[0][ch] + pal[1][ch] + 1) / 3);
                    pal[3][ch] = static_cast<unsigned char>((pal[0][ch] + 2 * pal[1][ch] + 1) / 3);
                }
                else
                {
                    pal[2][ch] = static_cast<unsigned char>((pal[0][ch] + pal[1][ch] + 1) / 2);
                    pal[3][ch] = 0;
                }
            }
            pal[2][3] = 255;
            pal[3][3] = fourColor || !punchAlpha ? 255 : 0;
        }

        void encodeColor(const unsigned char rgba[64], unsigned char* out, bool punch, bool alphaBlock)
        {
            // The texels that count: all of them, or the opaque ones of a punch-through block.
            float mean[3] = { 0, 0, 0 };
            int n = 0;
            for (int i = 0; i < 16; ++i)
            {
                if (punch && rgba[i * 4 + 3] < 128)
                    continue;
                for (int c = 0; c < 3; ++c)
                    mean[c] += rgba[i * 4 + c];
                ++n;
            }
            if (n == 0)
            {
                // All transparent: 3-colour mode, every index the transparent one.
                writeLe(out, 0, 4);
                writeLe(out + 4, 0xffffffffu, 4);
                return;
            }
            for (float& m : mean)
                m /= n;
            float cov[6] = { 0, 0, 0, 0, 0, 0 };
            for (int i = 0; i < 16; ++i)
            {
                if (punch && rgba[i * 4 + 3] < 128)
                    continue;
                const float r = rgba[i * 4] - mean[0], g = rgba[i * 4 + 1] - mean[1], b = rgba[i * 4 + 2] - mean[2];
                cov[0] += r * r;
                cov[1] += r * g;
                cov[2] += r * b;
                cov[3] += g * g;
                cov[4] += g * b;
                cov[5] += b * b;
            }
            // The principal axis by power iteration.
            float axis[3] = { 1, 1, 1 };
            for (int it = 0; it < 8; ++it)
            {
                const float x = cov[0] * axis[0] + cov[1] * axis[1] + cov[2] * axis[2];
                const float y = cov[1] * axis[0] + cov[3] * axis[1] + cov[4] * axis[2];
                const float z = cov[2] * axis[0] + cov[4] * axis[1] + cov[5] * axis[2];
                const float len = std::max({ std::abs(x), std::abs(y), std::abs(z) });
                if (len <= 1e-6f)
                    break;
                axis[0] = x / len;
                axis[1] = y / len;
                axis[2] = z / len;
            }
            float lo = 1e30f, hi = -1e30f;
            const float norm2 = axis[0] * axis[0] + axis[1] * axis[1] + axis[2] * axis[2];
            for (int i = 0; i < 16; ++i)
            {
                if (punch && rgba[i * 4 + 3] < 128)
                    continue;
                const float t = ((rgba[i * 4] - mean[0]) * axis[0] + (rgba[i * 4 + 1] - mean[1]) * axis[1]
                                    + (rgba[i * 4 + 2] - mean[2]) * axis[2])
                    / std::max(norm2, 1e-6f);
                lo = std::min(lo, t);
                hi = std::max(hi, t);
            }
            unsigned c0 = pack565(mean[0] + axis[0] * hi, mean[1] + axis[1] * hi, mean[2] + axis[2] * hi);
            unsigned c1 = pack565(mean[0] + axis[0] * lo, mean[1] + axis[1] * lo, mean[2] + axis[2] * lo);
            // Four colours need c0 > c1 (DXT3/DXT5 always decode four); punch-through needs c0 <= c1.
            const bool four = !punch;
            if (four ? c0 < c1 : c0 > c1)
                std::swap(c0, c1);
            unsigned char pal[4][4];
            colorPalette(c0, c1, alphaBlock || c0 > c1, punch, pal);
            const int choices = (alphaBlock || c0 > c1) ? 4 : 3;
            std::uint32_t idx = 0;
            for (int i = 0; i < 16; ++i)
            {
                int best = 0;
                if (punch && rgba[i * 4 + 3] < 128)
                    best = 3;
                else
                {
                    int bestD = 1 << 30;
                    for (int p = 0; p < choices; ++p)
                    {
                        int d = 0;
                        for (int c = 0; c < 3; ++c)
                        {
                            const int e = static_cast<int>(rgba[i * 4 + c]) - pal[p][c];
                            d += e * e;
                        }
                        if (d < bestD)
                        {
                            bestD = d;
                            best = p;
                        }
                    }
                }
                idx |= static_cast<std::uint32_t>(best) << (2 * i);
            }
            writeLe(out, c0, 2);
            writeLe(out + 2, c1, 2);
            writeLe(out + 4, idx, 4);
        }

        void dxt5AlphaPalette(unsigned a0, unsigned a1, unsigned pal[8])
        {
            pal[0] = a0;
            pal[1] = a1;
            if (a0 > a1)
                for (unsigned i = 1; i < 7; ++i)
                    pal[i + 1] = ((7 - i) * a0 + i * a1 + 3) / 7;
            else
            {
                for (unsigned i = 1; i < 5; ++i)
                    pal[i + 1] = ((5 - i) * a0 + i * a1 + 2) / 5;
                pal[6] = 0;
                pal[7] = 255;
            }
        }

        std::vector<unsigned char> decodeLevel(const unsigned char* data, int w, int h, GLenum format)
        {
            const int bb = blockBytes(format);
            std::vector<unsigned char> rgba(static_cast<std::size_t>(w) * h * 4);
            unsigned char block[64];
            const int bw = blocksOf(w), bh = blocksOf(h);
            for (int by = 0; by < bh; ++by)
                for (int bx = 0; bx < bw; ++bx)
                {
                    decodeDxtBlock(data + (static_cast<std::size_t>(by) * bw + bx) * bb, format, block);
                    for (int j = 0; j < 16; ++j)
                    {
                        const int x = bx * 4 + j % 4, y = by * 4 + j / 4;
                        if (x < w && y < h)
                            std::memcpy(&rgba[(static_cast<std::size_t>(y) * w + x) * 4], block + j * 4, 4);
                    }
                }
            return rgba;
        }

        void encodeLevel(const std::vector<unsigned char>& rgba, int w, int h, GLenum format, unsigned char* out)
        {
            const int bb = blockBytes(format);
            unsigned char block[64];
            const int bw = blocksOf(w), bh = blocksOf(h);
            for (int by = 0; by < bh; ++by)
                for (int bx = 0; bx < bw; ++bx)
                {
                    for (int j = 0; j < 16; ++j)
                    {
                        const int x = std::min(bx * 4 + j % 4, w - 1), y = std::min(by * 4 + j / 4, h - 1);
                        std::memcpy(block + j * 4, &rgba[(static_cast<std::size_t>(y) * w + x) * 4], 4);
                    }
                    encodeDxtBlock(block, format, out + (static_cast<std::size_t>(by) * bw + bx) * bb);
                }
        }

        // A 2x2 box filter (2x1 or 1x2 once a side is one texel). Punch-through alpha weights the
        // colours by alpha, so the black of transparent texels does not darken the edge.
        std::vector<unsigned char> downsample(const std::vector<unsigned char>& src, int w, int h, int ow, int oh,
            bool weightByAlpha)
        {
            std::vector<unsigned char> out(static_cast<std::size_t>(ow) * oh * 4);
            for (int y = 0; y < oh; ++y)
                for (int x = 0; x < ow; ++x)
                {
                    float sum[4] = { 0, 0, 0, 0 }, wsum = 0;
                    int n = 0;
                    for (int dy = 0; dy < 2; ++dy)
                        for (int dx = 0; dx < 2; ++dx)
                        {
                            const int sx = std::min(x * 2 + dx, w - 1), sy = std::min(y * 2 + dy, h - 1);
                            if ((dx && w == ow) || (dy && h == oh))
                                continue;
                            const unsigned char* p = &src[(static_cast<std::size_t>(sy) * w + sx) * 4];
                            const float wt = weightByAlpha ? p[3] / 255.f : 1.f;
                            for (int c = 0; c < 3; ++c)
                                sum[c] += p[c] * wt;
                            sum[3] += p[3];
                            wsum += wt;
                            ++n;
                        }
                    unsigned char* o = &out[(static_cast<std::size_t>(y) * ow + x) * 4];
                    for (int c = 0; c < 3; ++c)
                        o[c] = static_cast<unsigned char>(wsum > 0 ? std::lround(sum[c] / wsum) : 0);
                    o[3] = static_cast<unsigned char>(std::lround(sum[3] / n));
                }
            return out;
        }

        // Shelf packing of rectangles sorted tall to short. Every size is a multiple of `grain`, so
        // every placed corner is too.
        bool pack(const std::vector<std::pair<int, int>>& sizes, int atlasW, int atlasH,
            std::vector<std::pair<int, int>>& pos)
        {
            std::vector<std::size_t> order(sizes.size());
            for (std::size_t i = 0; i < order.size(); ++i)
                order[i] = i;
            std::stable_sort(order.begin(), order.end(), [&](std::size_t a, std::size_t b) {
                if (sizes[a].second != sizes[b].second)
                    return sizes[a].second > sizes[b].second;
                return sizes[a].first > sizes[b].first;
            });
            pos.assign(sizes.size(), { 0, 0 });
            int x = 0, y = 0, shelfH = 0;
            for (std::size_t i : order)
            {
                const auto [w, h] = sizes[i];
                if (w > atlasW)
                    return false;
                if (x + w > atlasW)
                {
                    y += shelfH;
                    x = 0;
                    shelfH = 0;
                }
                if (y + h > atlasH)
                    return false;
                pos[i] = { x, y };
                x += w;
                shelfH = std::max(shelfH, h);
            }
            return true;
        }

        // The smallest power-of-two atlas (then the squarest) the padded tiles pack into.
        bool layout(const std::vector<AtlasInput>& inputs, int gutter, int maxSize, int& outW, int& outH,
            std::vector<std::pair<int, int>>& pos)
        {
            std::vector<std::pair<int, int>> sizes;
            int needW = 0, needH = 0;
            for (const AtlasInput& in : inputs)
            {
                sizes.emplace_back(in.mImage->s() + 2 * gutter, in.mImage->t() + 2 * gutter);
                needW = std::max(needW, sizes.back().first);
                needH = std::max(needH, sizes.back().second);
            }
            std::vector<std::pair<int, int>> dims;
            for (int w = 4; w <= maxSize; w *= 2)
                for (int h = 4; h <= maxSize; h *= 2)
                    if (w >= needW && h >= needH)
                        dims.emplace_back(w, h);
            std::stable_sort(dims.begin(), dims.end(), [](const auto& a, const auto& b) {
                const long long aa = static_cast<long long>(a.first) * a.second;
                const long long ba = static_cast<long long>(b.first) * b.second;
                if (aa != ba)
                    return aa < ba;
                return std::abs(log2i(a.first) - log2i(a.second)) < std::abs(log2i(b.first) - log2i(b.second));
            });
            for (const auto& [w, h] : dims)
                if (pack(sizes, w, h, pos))
                {
                    outW = w;
                    outH = h;
                    return true;
                }
            return false;
        }
    }

    int atlasMipLevelsNeeded(int w, int h)
    {
        // Levels down to where the shorter side is 8 texels or less (a 4- or 8-texel texture: its
        // level 0 alone). The retail chain (256 x 256: 256 ... 8, six levels) passes; the copied
        // levels never go past sAtlasMaxExactLevels, so a longer chain is not needed either.
        const int toEight = log2i(std::max(1, std::min(w, h) / 8)) + 1;
        return std::min(toEight, sAtlasMaxExactLevels);
    }

    const char* atlasRefusal(const osg::Image& image, int maxTile)
    {
        if (blockBytes(image.getPixelFormat()) == 0 || image.data() == nullptr || image.r() != 1)
            return "notDxt";
        const int s = image.s(), t = image.t();
        if (!(isPowerOfTwo(s) && isPowerOfTwo(t) && s >= 4 && t >= 4 && s <= maxTile && t <= maxTile))
            return "notDxt";
        // OT3-1069: the stored chain must hold every level the atlas may copy from it (buildDxtAtlas
        // copies no more levels than the shortest input holds, and rebuilds the rest to 1x1). Not
        // "down to one block" as before: the retail chains stop at 8 texels.
        if (static_cast<int>(image.getNumMipmapLevels()) < atlasMipLevelsNeeded(s, t))
            return "mipsShort";
        return "";
    }

    void decodeDxtBlock(const unsigned char* block, GLenum format, unsigned char rgba[64])
    {
        const bool alphaBlock = hasAlphaBlock(format);
        const unsigned char* c = block + (alphaBlock ? 8 : 0);
        const unsigned c0 = static_cast<unsigned>(readLe(c, 2)), c1 = static_cast<unsigned>(readLe(c + 2, 2));
        unsigned char pal[4][4];
        colorPalette(c0, c1, alphaBlock || c0 > c1, format == GL_COMPRESSED_RGBA_S3TC_DXT1_EXT, pal);
        const std::uint64_t idx = readLe(c + 4, 4);
        for (int i = 0; i < 16; ++i)
            std::memcpy(rgba + i * 4, pal[(idx >> (2 * i)) & 3u], 4);
        if (format == GL_COMPRESSED_RGBA_S3TC_DXT3_EXT)
        {
            const std::uint64_t a = readLe(block, 8);
            for (int i = 0; i < 16; ++i)
                rgba[i * 4 + 3] = static_cast<unsigned char>(((a >> (4 * i)) & 15u) * 17);
        }
        else if (format == GL_COMPRESSED_RGBA_S3TC_DXT5_EXT)
        {
            unsigned apal[8];
            dxt5AlphaPalette(block[0], block[1], apal);
            const std::uint64_t a = readLe(block + 2, 6);
            for (int i = 0; i < 16; ++i)
                rgba[i * 4 + 3] = static_cast<unsigned char>(apal[(a >> (3 * i)) & 7u]);
        }
    }

    void encodeDxtBlock(const unsigned char rgba[64], GLenum format, unsigned char* block)
    {
        const bool alphaBlock = hasAlphaBlock(format);
        if (format == GL_COMPRESSED_RGBA_S3TC_DXT3_EXT)
        {
            std::uint64_t a = 0;
            for (int i = 0; i < 16; ++i)
                a |= static_cast<std::uint64_t>((rgba[i * 4 + 3] * 15 + 127) / 255) << (4 * i);
            writeLe(block, a, 8);
        }
        else if (format == GL_COMPRESSED_RGBA_S3TC_DXT5_EXT)
        {
            unsigned lo = 255, hi = 0;
            for (int i = 0; i < 16; ++i)
            {
                lo = std::min<unsigned>(lo, rgba[i * 4 + 3]);
                hi = std::max<unsigned>(hi, rgba[i * 4 + 3]);
            }
            block[0] = static_cast<unsigned char>(hi);
            block[1] = static_cast<unsigned char>(lo);
            std::uint64_t a = 0;
            if (hi != lo)
            {
                unsigned apal[8];
                dxt5AlphaPalette(hi, lo, apal);
                for (int i = 0; i < 16; ++i)
                {
                    int best = 0, bestD = 1 << 30;
                    for (int p = 0; p < 8; ++p)
                    {
                        const int d = std::abs(static_cast<int>(rgba[i * 4 + 3]) - static_cast<int>(apal[p]));
                        if (d < bestD)
                        {
                            bestD = d;
                            best = p;
                        }
                    }
                    a |= static_cast<std::uint64_t>(best) << (3 * i);
                }
            }
            writeLe(block + 2, a, 6);
        }
        bool punch = false;
        if (format == GL_COMPRESSED_RGBA_S3TC_DXT1_EXT)
            for (int i = 0; i < 16; ++i)
                punch = punch || rgba[i * 4 + 3] < 128;
        encodeColor(rgba, block + (alphaBlock ? 8 : 0), punch, alphaBlock);
    }

    AtlasResult buildDxtAtlas(const std::vector<AtlasInput>& inputs, int maxSize)
    {
        AtlasResult result;
        result.mRefused = "inputs";
        if (inputs.size() < 2 || inputs.front().mImage == nullptr)
            return result;
        const GLenum format = inputs.front().mImage->getPixelFormat();
        const int bb = blockBytes(format);
        long long area = 0;
        int minDim = maxSize;
        int minLevels = sAtlasMaxExactLevels;
        for (const AtlasInput& in : inputs)
        {
            const osg::Image* img = in.mImage;
            if (img == nullptr || !isAtlasable(*img, maxSize) || img->getPixelFormat() != format)
                return result;
            area += static_cast<long long>(img->s()) * img->t();
            minDim = std::min({ minDim, img->s(), img->t() });
            minLevels = std::min(minLevels, static_cast<int>(img->getNumMipmapLevels()));
        }

        // The gutter: the widest of 16, 8 and 4 texels (no wider than the smallest tile) whose atlas
        // is no larger than the one-block gutter's. Wider keeps more levels copied block for block.
        int w = 0, h = 0, gutter = 4;
        std::vector<std::pair<int, int>> pos;
        if (!layout(inputs, gutter, maxSize, w, h, pos))
        {
            result.mRefused = "fit";
            return result;
        }
        for (int g : { 16, 8 })
        {
            int gw = 0, gh = 0;
            std::vector<std::pair<int, int>> gpos;
            if (g <= minDim && layout(inputs, g, maxSize, gw, gh, gpos)
                && static_cast<long long>(gw) * gh <= static_cast<long long>(w) * h)
            {
                w = gw;
                h = gh;
                gutter = g;
                pos = std::move(gpos);
                break;
            }
        }
        if (static_cast<double>(w) * h > sAtlasMaxWaste * static_cast<double>(area))
        {
            result.mRefused = "waste";
            return result;
        }

        // The levels copied block for block: those where the gutter is at least one block, and only
        // those every input stores (OT3-1069: a retail chain stops at 8 texels, so a 16-texel tile
        // has two levels where a 16-texel gutter would allow three). On each of them every tile and
        // gutter is still whole blocks: l < log2(gutter / 4) + 1 and gutter <= minDim, so a tile is
        // at least gutter >> l >= 4 texels. The rest is rebuilt from the last of them.
        const int exactLevels = std::max(1, std::min(log2i(gutter / 4) + 1, minLevels));
        const int levels = log2i(std::max(w, h)) + 1;
        osg::Image::MipmapDataType offsets;
        std::vector<std::size_t> levelOffset(levels);
        std::size_t total = 0;
        for (int l = 0; l < levels; ++l)
        {
            levelOffset[l] = total;
            if (l > 0)
                offsets.push_back(static_cast<unsigned int>(total));
            total += levelBytes(std::max(1, w >> l), std::max(1, h >> l), bb);
        }
        unsigned char* data = new unsigned char[total];
        std::memset(data, 0, total);

        // The exact levels: every tile's blocks as they are, and its gutter from its own blocks.
        for (int l = 0; l < exactLevels; ++l)
        {
            const int rowBlocks = (w >> l) / 4;
            unsigned char* level = data + levelOffset[l];
            for (std::size_t i = 0; i < inputs.size(); ++i)
            {
                const osg::Image& img = *inputs[i].mImage;
                const int tw = img.s() >> l, th = img.t() >> l, gb = (gutter >> l) / 4;
                const int tbw = tw / 4, tbh = th / 4;
                const int obx = ((pos[i].first + gutter) >> l) / 4, oby = ((pos[i].second + gutter) >> l) / 4;
                const unsigned char* src = img.getMipmapData(l);
                for (int by = -gb; by < tbh + gb; ++by)
                    for (int bx = -gb; bx < tbw + gb; ++bx)
                    {
                        unsigned char* dst = level + (static_cast<std::size_t>(oby + by) * rowBlocks + obx + bx) * bb;
                        if (bx >= 0 && bx < tbw && by >= 0 && by < tbh)
                        {
                            std::memcpy(dst, src + (static_cast<std::size_t>(by) * tbw + bx) * bb, bb);
                            continue;
                        }
                        // Gutter: every texel of this block maps (by the tile's wrap) into ONE source
                        // block, since tiles and gutters are whole blocks.
                        int perm[16];
                        const int sbx = wrapCoord(bx * 4, tw, inputs[i].mWrapS) / 4;
                        const int sby = wrapCoord(by * 4, th, inputs[i].mWrapT) / 4;
                        for (int j = 0; j < 16; ++j)
                        {
                            const int sx = wrapCoord(bx * 4 + j % 4, tw, inputs[i].mWrapS);
                            const int sy = wrapCoord(by * 4 + j / 4, th, inputs[i].mWrapT);
                            perm[j] = (sy & 3) * 4 + (sx & 3);
                        }
                        permuteBlock(src + (static_cast<std::size_t>(sby) * tbw + sbx) * bb, dst, format, perm);
                    }
            }
        }

        // The levels below: rebuilt from the last exact one, down to 1x1.
        if (levels > exactLevels)
        {
            int lw = std::max(1, w >> (exactLevels - 1)), lh = std::max(1, h >> (exactLevels - 1));
            std::vector<unsigned char> rgba = decodeLevel(data + levelOffset[exactLevels - 1], lw, lh, format);
            for (int l = exactLevels; l < levels; ++l)
            {
                const int nw = std::max(1, lw / 2), nh = std::max(1, lh / 2);
                rgba = downsample(rgba, lw, lh, nw, nh, format == GL_COMPRESSED_RGBA_S3TC_DXT1_EXT);
                encodeLevel(rgba, nw, nh, format, data + levelOffset[l]);
                lw = nw;
                lh = nh;
            }
        }

        const float iw = 1.f / w, ih = 1.f / h;
        for (std::size_t i = 0; i < inputs.size(); ++i)
        {
            const osg::Image& img = *inputs[i].mImage;
            const int ox = pos[i].first + gutter, oy = pos[i].second + gutter;
            result.mOrigins.emplace_back(ox, oy);
            result.mRects.emplace_back(ox * iw, oy * ih, img.s() * iw, img.t() * ih);
        }

        osg::ref_ptr<osg::Image> atlas = new AtlasImage(static_cast<std::int64_t>(total));
        atlas->setImage(w, h, 1, format, format, GL_UNSIGNED_BYTE, data, osg::Image::USE_NEW_DELETE);
        atlas->setMipmapLevels(offsets);
        // OT3-1450: a name of its own. osg::Image::compare calls two images with the same non-empty
        // name, size, format, mip offsets and modified count equal without reading their data, and
        // the shared state manager shares textures by that compare. With one name for every atlas,
        // two different atlases of one layout (common: 512x512 DXT1 with the same tile sizes) became
        // one texture across meshes, and the second mesh's remapped UVs sampled the first mesh's
        // atlas: wrong tiles, or its empty (zero, so black) area -- s992's black wall panels.
        static std::atomic<unsigned long long> sAtlasSerial{ 0 };
        atlas->setFileName("atlas#" + std::to_string(++sAtlasSerial));
        result.mImage = atlas;
        result.mBytes = total;
        result.mGutter = gutter;
        result.mExactLevels = exactLevels;
        result.mRefused = "";
        return result;
    }

    AtlasResult buildDxtAtlas(const std::vector<const osg::Image*>& images, int maxSize)
    {
        std::vector<AtlasInput> inputs;
        for (const osg::Image* img : images)
            inputs.push_back({ img, AtlasWrap::Repeat, AtlasWrap::Repeat });
        return buildDxtAtlas(inputs, maxSize);
    }

    bool texCoordsInUnitRange(const osg::Vec2Array& uvs)
    {
        for (const osg::Vec2f& uv : uvs)
            if (!(uv.x() >= 0.f && uv.x() <= 1.f && uv.y() >= 0.f && uv.y() <= 1.f))
                return false;
        return true;
    }

    void remapTexCoords(osg::Vec2Array& uvs, const osg::Vec4f& rect)
    {
        for (osg::Vec2f& uv : uvs)
            uv.set(rect.x() + uv.x() * rect.z(), rect.y() + uv.y() * rect.w());
        uvs.dirty();
    }

    AtlasStats atlasStats()
    {
        std::lock_guard<std::mutex> lock(sStatsMutex);
        return sStats;
    }

    void resetAtlasStats()
    {
        std::lock_guard<std::mutex> lock(sStatsMutex);
        const std::int64_t live = sStats.mLiveBytes;
        sStats = AtlasStats();
        sStats.mLiveBytes = live;
        sStats.mPeakLiveBytes = live;
    }

    namespace
    {
        AtlasWrap wrapOf(const osg::Texture& tex, osg::Texture::WrapParameter which)
        {
            switch (tex.getWrap(which))
            {
                case osg::Texture::REPEAT:
                    return AtlasWrap::Repeat;
                case osg::Texture::MIRROR:
                    return AtlasWrap::Mirror;
                default:
                    return AtlasWrap::Clamp;
            }
        }

        struct Candidate
        {
            osg::Group* mGroup;
            osg::Texture2D* mTexture;
            std::vector<osg::Geometry*> mGeometries;
        };

        // A shape group as nifosg builds it: its own state set carries the base texture on unit 0
        // and nothing on other units, no controllers anywhere, no texture matrix on it or above it,
        // and only plain Geometry children whose unit-0 UVs stay inside [0,1].
        class CollectVisitor : public osg::NodeVisitor
        {
        public:
            explicit CollectVisitor(const std::function<bool(const osg::Image&)>& keep)
                : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
                , mKeep(keep)
            {
            }

            std::vector<Candidate> mCandidates;
            unsigned mKept = 0;
            AtlasStats mWhy; // the mShapesScanned and mWhy* counters only

            void apply(osg::Group& group) override
            {
                consider(group);
                traverse(group);
            }

        private:
            const std::function<bool(const osg::Image&)>& mKeep;

            bool texMatAbove() const
            {
                const osg::NodePath& path = getNodePath();
                for (std::size_t i = 0; i + 1 < path.size(); ++i)
                {
                    const osg::StateSet* ss = path[i]->getStateSet();
                    if (ss != nullptr && ss->getTextureAttribute(0, osg::StateAttribute::TEXMAT) != nullptr)
                        return true;
                }
                return false;
            }

            void consider(osg::Group& group)
            {
                // A textured shape group: a state set with a unit-0 texture, and geometry under it.
                // Anything else is not a shape and is not counted.
                osg::StateSet* ss = group.getStateSet();
                if (ss == nullptr || group.getNumChildren() == 0)
                    return;
                auto* tex = dynamic_cast<osg::Texture2D*>(ss->getTextureAttribute(0, osg::StateAttribute::TEXTURE));
                if (tex == nullptr || tex->getImage() == nullptr)
                    return;
                bool hasGeometry = false;
                for (unsigned i = 0; i < group.getNumChildren() && !hasGeometry; ++i)
                    hasGeometry = group.getChild(i)->asGeometry() != nullptr;
                if (!hasGeometry)
                    return;
                ++mWhy.mShapesScanned;

                // OT3-1069: each refusal counted by its first reason, structure first and the
                // texture's own format last (so mipsShort counts shapes that only their mips stop).
                const osg::StateAttribute* type = ss->getTextureAttribute(0, TextureType::AttributeType);
                if (ss->getTextureAttributeList().size() != 1 || type == nullptr || type->getName() != "diffuseMap")
                {
                    ++mWhy.mWhyUnits;
                    return;
                }
                int overrideFx = 0;
                if (group.getUpdateCallback() != nullptr || ss->getUpdateCallback() != nullptr
                    || ss->getEventCallback() != nullptr || group.getUserValue("overrideFx", overrideFx))
                {
                    ++mWhy.mWhyControllers;
                    return;
                }
                if (ss->getTextureAttribute(0, osg::StateAttribute::TEXMAT) != nullptr || texMatAbove())
                {
                    ++mWhy.mWhyTexMat;
                    return;
                }
                Candidate c{ &group, tex, {} };
                for (unsigned i = 0; i < group.getNumChildren(); ++i)
                {
                    osg::Geometry* geom = group.getChild(i)->asGeometry();
                    // Exactly osg::Geometry: rig and morph geometry rebuild their arrays.
                    if (geom == nullptr || std::strcmp(geom->className(), "Geometry") != 0
                        || geom->getStateSet() != nullptr)
                    {
                        ++mWhy.mWhyRigMorph;
                        return;
                    }
                    if (geom->getUpdateCallback() != nullptr)
                    {
                        ++mWhy.mWhyControllers;
                        return;
                    }
                    if (geom->getNumTexCoordArrays() != 1)
                    {
                        ++mWhy.mWhyUnits;
                        return;
                    }
                    auto* uvs = dynamic_cast<osg::Vec2Array*>(geom->getTexCoordArray(0));
                    if (uvs == nullptr || !texCoordsInUnitRange(*uvs))
                    {
                        ++mWhy.mWhyUvRange;
                        return;
                    }
                    c.mGeometries.push_back(geom);
                }
                const char* refused = atlasRefusal(*tex->getImage());
                if (std::strcmp(refused, "mipsShort") == 0)
                {
                    ++mWhy.mWhyMipsShort;
                    return;
                }
                if (*refused != '\0')
                {
                    ++mWhy.mWhyNotDxt;
                    return;
                }
                // Last: a texture with a namesake normal or specular map keeps its file name.
                if (mKeep && mKeep(*tex->getImage()))
                {
                    ++mKept;
                    return;
                }
                mCandidates.push_back(std::move(c));
            }
        };

        bool sameAttributes(const osg::StateSet::AttributeList& a, const osg::StateSet::AttributeList& b,
            bool skipTexture)
        {
            if (a.size() != b.size())
                return false;
            for (auto ia = a.begin(), ib = b.begin(); ia != a.end(); ++ia, ++ib)
            {
                if (ia->first != ib->first || ia->second.second != ib->second.second)
                    return false;
                if (skipTexture && ia->first.first == osg::StateAttribute::TEXTURE)
                    continue;
                if (ia->second.first->compare(*ib->second.first) != 0)
                    return false;
            }
            return true;
        }

        // Two state sets that differ only in the unit-0 texture, compared by value as
        // SHARE_DUPLICATE_STATE will compare them afterwards. Read-only: the attributes are shared
        // between templates, so nothing here may touch their parent lists.
        bool sameExceptTexture(const osg::StateSet& a, const osg::StateSet& b)
        {
            return a.getModeList() == b.getModeList() && a.getTextureModeList() == b.getTextureModeList()
                && a.getRenderingHint() == b.getRenderingHint() && a.getRenderBinMode() == b.getRenderBinMode()
                && a.getBinNumber() == b.getBinNumber() && a.getBinName() == b.getBinName()
                && a.getNestRenderBins() == b.getNestRenderBins() && a.getUniformList().empty()
                && b.getUniformList().empty() && a.getDefineList().empty() && b.getDefineList().empty()
                && sameAttributes(a.getAttributeList(), b.getAttributeList(), false)
                && a.getTextureAttributeList().size() == 1 && b.getTextureAttributeList().size() == 1
                && sameAttributes(a.getTextureAttributeList()[0], b.getTextureAttributeList()[0], true);
        }

        std::size_t imageBytes(const osg::Image& img)
        {
            return img.getTotalSizeInBytesIncludingMipmaps();
        }
    }

    unsigned atlasTextures(
        osg::Node& root, int maxSize, const std::function<bool(const osg::Image&)>& keep, std::int64_t budgetBytes)
    {
        const auto start = std::chrono::steady_clock::now();
        CollectVisitor collect(keep);
        root.accept(collect);
        AtlasStats add = collect.mWhy;
        add.mMeshesScanned = 1;
        add.mKept = collect.mKept;

        // Bucket by parent and compatible state: only siblings that will merge are worth it.
        std::vector<std::vector<Candidate*>> buckets;
        for (Candidate& c : collect.mCandidates)
        {
            bool placed = false;
            for (auto& bucket : buckets)
            {
                Candidate* first = bucket.front();
                if (first->mGroup->getParents() == c.mGroup->getParents()
                    && first->mTexture->getImage()->getPixelFormat() == c.mTexture->getImage()->getPixelFormat()
                    && sameExceptTexture(*first->mGroup->getStateSet(), *c.mGroup->getStateSet()))
                {
                    bucket.push_back(&c);
                    placed = true;
                    break;
                }
            }
            if (!placed)
                buckets.push_back({ &c });
        }

        unsigned changed = 0;
        for (auto& bucket : buckets)
        {
            if (bucket.size() < 2)
            {
                // Alone in its bucket: a sibling under the same parent went elsewhere (its state or
                // format differs), or there is none.
                const Candidate* c = bucket.front();
                const bool sibling = std::any_of(collect.mCandidates.begin(), collect.mCandidates.end(),
                    [c](const Candidate& o) { return &o != c && o.mGroup->getParents() == c->mGroup->getParents(); });
                ++(sibling ? add.mWhyStateDiffers : add.mWhySingle);
                continue;
            }
            // One tile per image AND wrap: the gutter holds what that wrap samples.
            using Key = std::tuple<const osg::Image*, AtlasWrap, AtlasWrap>;
            std::vector<AtlasInput> inputs;
            std::map<Key, std::size_t> index;
            std::vector<std::size_t> tileOf;
            for (Candidate* c : bucket)
            {
                const AtlasInput in{ c->mTexture->getImage(), wrapOf(*c->mTexture, osg::Texture::WRAP_S),
                    wrapOf(*c->mTexture, osg::Texture::WRAP_T) };
                const auto [it, added] = index.emplace(Key(in.mImage, in.mWrapS, in.mWrapT), inputs.size());
                if (added)
                    inputs.push_back(in);
                tileOf.push_back(it->second);
            }
            if (inputs.size() < 2)
            {
                add.mWhySingle += bucket.size(); // siblings that all share one texture: nothing to pack
                continue;
            }
            if (budgetBytes > 0 && atlasStats().mLiveBytes >= budgetBytes)
            {
                ++add.mRefusedBudget;
                continue;
            }
            AtlasResult atlas = buildDxtAtlas(inputs, maxSize);
            if (!atlas.mImage)
            {
                if (std::strcmp(atlas.mRefused, "fit") == 0)
                    ++add.mRefusedFit;
                else if (std::strcmp(atlas.mRefused, "waste") == 0)
                    ++add.mRefusedWaste;
                continue;
            }

            osg::ref_ptr<osg::Texture2D> tex = new osg::Texture2D(atlas.mImage);
            tex->setTextureSize(atlas.mImage->s(), atlas.mImage->t());
            tex->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
            tex->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);
            for (std::size_t b = 0; b < bucket.size(); ++b)
            {
                Candidate* c = bucket[b];
                const osg::Vec4f& rect = atlas.mRects[tileOf[b]];
                for (osg::Geometry* geom : c->mGeometries)
                {
                    // Copy: nifosg may share one array between shapes that keep their texture.
                    osg::ref_ptr<osg::Vec2Array> uvs = new osg::Vec2Array(
                        *static_cast<osg::Vec2Array*>(geom->getTexCoordArray(0)), osg::CopyOp::DEEP_COPY_ALL);
                    remapTexCoords(*uvs, rect);
                    geom->setTexCoordArray(0, uvs, osg::Array::BIND_PER_VERTEX);
                    ++changed;
                    ++add.mShapes;
                }
                c->mGroup->getStateSet()->setTextureAttribute(0, tex);
            }
            ++add.mAtlases;
            add.mTiles += inputs.size();
            add.mStatesMerged += bucket.size() - 1;
            add.mBuiltBytes += atlas.mBytes;
            for (const AtlasInput& in : inputs)
                add.mInputBytes += imageBytes(*in.mImage);
        }

        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
        std::lock_guard<std::mutex> lock(sStatsMutex);
        sStats.mMeshes += add.mAtlases != 0 ? 1 : 0;
        sStats.mAtlases += add.mAtlases;
        sStats.mTiles += add.mTiles;
        sStats.mShapes += add.mShapes;
        sStats.mStatesMerged += add.mStatesMerged;
        sStats.mBuiltBytes += add.mBuiltBytes;
        sStats.mInputBytes += add.mInputBytes;
        sStats.mRefusedFit += add.mRefusedFit;
        sStats.mRefusedWaste += add.mRefusedWaste;
        sStats.mRefusedBudget += add.mRefusedBudget;
        sStats.mKept += add.mKept;
        sStats.mBuildMs += ms;
        sStats.mMeshesScanned += add.mMeshesScanned;
        sStats.mShapesScanned += add.mShapesScanned;
        sStats.mWhyUnits += add.mWhyUnits;
        sStats.mWhyControllers += add.mWhyControllers;
        sStats.mWhyTexMat += add.mWhyTexMat;
        sStats.mWhyRigMorph += add.mWhyRigMorph;
        sStats.mWhyUvRange += add.mWhyUvRange;
        sStats.mWhyNotDxt += add.mWhyNotDxt;
        sStats.mWhyMipsShort += add.mWhyMipsShort;
        sStats.mWhySingle += add.mWhySingle;
        sStats.mWhyStateDiffers += add.mWhyStateDiffers;
        return changed;
    }
}
