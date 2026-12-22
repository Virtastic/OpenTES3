// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "normalgen.hpp"

#include <algorithm>
#include <cmath>
#include <initializer_list>

namespace Resource::NormalGen
{
    namespace
    {
        constexpr float kPi = 3.14159265358979f;

        bool has(std::string_view s, std::string_view needle)
        {
            return s.find(needle) != std::string_view::npos;
        }

        bool hasAny(std::string_view s, std::initializer_list<std::string_view> needles)
        {
            for (std::string_view n : needles)
                if (has(s, n))
                    return true;
            return false;
        }

        /// A float field with per-axis wrap (G1): wrap on an axis that tiles, clamp on one that does not.
        struct Field
        {
            int mW = 0;
            int mH = 0;
            bool mWrapU = false;
            bool mWrapV = false;
            std::vector<float> mV;

            Field(int w, int h, bool wu, bool wv)
                : mW(w)
                , mH(h)
                , mWrapU(wu)
                , mWrapV(wv)
                , mV(static_cast<std::size_t>(w) * static_cast<std::size_t>(h), 0.f)
            {
            }

            static int index(int i, int n, bool wrap)
            {
                if (i >= 0 && i < n)
                    return i;
                return wrap ? ((i % n) + n) % n : (i < 0 ? 0 : n - 1);
            }
            int ix(int x) const { return index(x, mW, mWrapU); }
            int iy(int y) const { return index(y, mH, mWrapV); }
            const float* row(int y) const { return mV.data() + static_cast<std::size_t>(iy(y)) * mW; }
            float* row(int y) { return mV.data() + static_cast<std::size_t>(iy(y)) * mW; }
            float& ref(int x, int y) { return mV[static_cast<std::size_t>(y) * mW + x]; }

            /// Row y with `r` texels of border on both sides (wrapped or clamped), so the filters'
            /// inner loops need no edge test.
            void padRow(int y, int r, std::vector<float>& out) const
            {
                const float* src = row(y);
                out.resize(static_cast<std::size_t>(mW) + 2 * static_cast<std::size_t>(r));
                std::copy(src, src + mW, out.begin() + r);
                for (int i = 1; i <= r; ++i)
                {
                    out[r - i] = src[ix(-i)];
                    out[r + mW - 1 + i] = src[ix(mW - 1 + i)];
                }
            }
        };

        /// Separable blur with a symmetric kernel (k[0] the centre weight).
        Field blur(const Field& in, const std::vector<float>& k)
        {
            const int r = static_cast<int>(k.size()) - 1;
            Field tmp(in.mW, in.mH, in.mWrapU, in.mWrapV);
            std::vector<float> pad;
            for (int y = 0; y < in.mH; ++y)
            {
                in.padRow(y, r, pad);
                float* o = tmp.row(y);
                const float* c = pad.data() + r;
                for (int x = 0; x < in.mW; ++x)
                    o[x] = k[0] * c[x];
                for (int i = 1; i <= r; ++i)
                    for (int x = 0; x < in.mW; ++x)
                        o[x] += k[i] * (c[x - i] + c[x + i]);
            }
            Field out(in.mW, in.mH, in.mWrapU, in.mWrapV);
            for (int y = 0; y < in.mH; ++y)
            {
                float* o = out.row(y);
                const float* c = tmp.row(y);
                for (int x = 0; x < in.mW; ++x)
                    o[x] = k[0] * c[x];
                for (int i = 1; i <= r; ++i)
                {
                    const float* a = tmp.row(y - i);
                    const float* b = tmp.row(y + i);
                    for (int x = 0; x < in.mW; ++x)
                        o[x] += k[i] * (a[x] + b[x]);
                }
            }
            return out;
        }

        std::vector<float> gaussian(float sigma)
        {
            const int r = std::max(1, static_cast<int>(std::ceil(sigma * 2.5f)));
            std::vector<float> k(static_cast<std::size_t>(r) + 1);
            float sum = 0.f;
            for (int i = 0; i <= r; ++i)
            {
                k[i] = std::exp(-(i * i) / (2.f * sigma * sigma));
                sum += i == 0 ? k[i] : 2.f * k[i];
            }
            for (float& v : k)
                v /= sum;
            return k;
        }

        /// Separable box blur of radius r with a running sum (O(1) per texel whatever the radius).
        Field boxBlur(const Field& in, int r)
        {
            r = std::min({ r, in.mW - 1, in.mH - 1 });
            const float norm = 1.f / (2 * r + 1);
            Field tmp(in.mW, in.mH, in.mWrapU, in.mWrapV);
            std::vector<float> pad;
            for (int y = 0; y < in.mH; ++y)
            {
                in.padRow(y, r + 1, pad);
                const float* c = pad.data() + r + 1;
                float* o = tmp.row(y);
                float s = 0.f;
                for (int i = -r; i <= r; ++i)
                    s += c[i];
                for (int x = 0; x < in.mW; ++x)
                {
                    o[x] = s * norm;
                    s += c[x + r + 1] - c[x - r];
                }
            }
            Field out(in.mW, in.mH, in.mWrapU, in.mWrapV);
            std::vector<float> sum(in.mW, 0.f);
            for (int i = -r; i <= r; ++i)
            {
                const float* a = tmp.row(i);
                for (int x = 0; x < in.mW; ++x)
                    sum[x] += a[x];
            }
            for (int y = 0; y < in.mH; ++y)
            {
                float* o = out.row(y);
                const float* add = tmp.row(y + r + 1);
                const float* sub = tmp.row(y - r);
                for (int x = 0; x < in.mW; ++x)
                {
                    o[x] = sum[x] * norm;
                    sum[x] += add[x] - sub[x];
                }
            }
            return out;
        }

        /// 2x2 box downsample (an odd edge keeps its size halved, rounded down, at least 1).
        Field downsample(const Field& in)
        {
            const int w = std::max(1, in.mW / 2);
            const int h = std::max(1, in.mH / 2);
            Field out(w, h, in.mWrapU, in.mWrapV);
            const int sx = in.mW / w;
            const int sy = in.mH / h;
            const float norm = 1.f / static_cast<float>(sx * sy);
            for (int y = 0; y < h; ++y)
            {
                float* o = out.row(y);
                for (int j = 0; j < sy; ++j)
                {
                    const float* a = in.row(y * sy + j);
                    for (int x = 0; x < w; ++x)
                        for (int i = 0; i < sx; ++i)
                            o[x] += a[x * sx + i];
                }
                for (int x = 0; x < w; ++x)
                    o[x] *= norm;
            }
            return out;
        }

        /// Sobel, normalised to height per texel (a ramp of slope a gives exactly a).
        void sobel(const Field& h, Field& gx, Field& gy)
        {
            std::vector<float> a, b, c;
            for (int y = 0; y < h.mH; ++y)
            {
                h.padRow(y - 1, 1, a);
                h.padRow(y, 1, b);
                h.padRow(y + 1, 1, c);
                float* ox = gx.row(y);
                float* oy = gy.row(y);
                for (int x = 0; x < h.mW; ++x)
                {
                    ox[x] = ((a[x + 2] + 2.f * b[x + 2] + c[x + 2]) - (a[x] + 2.f * b[x] + c[x])) / 8.f;
                    oy[x] = ((c[x] + 2.f * c[x + 1] + c[x + 2]) - (a[x] + 2.f * a[x + 1] + a[x + 2])) / 8.f;
                }
            }
        }

        /// A cutout texel takes its valid neighbours' value, so the cut edge is no cliff.
        void fillCutout(std::initializer_list<Field*> fields, std::vector<char>& valid)
        {
            const Field& shape = **fields.begin();
            std::vector<std::pair<std::size_t, std::size_t>> next; // texel <- the neighbour it copies
            for (int pass = 0; pass < 16; ++pass)
            {
                next.clear();
                for (int y = 0; y < shape.mH; ++y)
                    for (int x = 0; x < shape.mW; ++x)
                    {
                        const std::size_t i = static_cast<std::size_t>(y) * shape.mW + x;
                        if (valid[i])
                            continue;
                        for (auto [dx, dy] : { std::pair{ -1, 0 }, std::pair{ 1, 0 }, std::pair{ 0, -1 }, std::pair{ 0, 1 } })
                        {
                            const std::size_t j
                                = static_cast<std::size_t>(shape.iy(y + dy)) * shape.mW + shape.ix(x + dx);
                            if (valid[j])
                            {
                                next.emplace_back(i, j);
                                break;
                            }
                        }
                    }
                if (next.empty())
                    break;
                for (const auto& [i, j] : next)
                {
                    for (Field* f : fields)
                        f->mV[i] = f->mV[j];
                    valid[i] = 1;
                }
            }
        }

        constexpr float kDark = 0.08f; // about the darkest paint: under it the logarithm flattens
        constexpr float kPaint = 0.25f; // a hue slope of half the brightness slope halves the depth
        constexpr float kHueNoise = 0.0004f; // the hue slope block compression makes by itself
        constexpr float kGrain = 0.7f; // the slope, in medians, that shrinks to half
        constexpr float kStrong = 1.52f; // the 80th percentile's tilt, in class targets
        constexpr float kMaxGain = 16.f; // a texture that needs more has no relief painted in, only noise

        float luminance(const std::uint8_t* p)
        {
            return (0.299f * p[0] + 0.587f * p[1] + 0.114f * p[2]) / 255.f;
        }

        float percentile(std::vector<float> v, float q)
        {
            if (v.empty())
                return 0.f;
            const std::size_t n = std::min(v.size() - 1, static_cast<std::size_t>(q * (v.size() - 1) + 0.5f));
            std::nth_element(v.begin(), v.begin() + static_cast<std::ptrdiff_t>(n), v.end());
            return v[n];
        }

        /// G5 at half the normal map's size: the class's roughness, +0.2 in the lowest fifth of the
        /// height, and Toksvig (the shorter the mean normal under a texel, the rougher it reads).
        void makeGloss(const Field& gx, const Field& gy, const Field& height, const ClassSpecular& spec, std::vector<Level>& out)
        {
            const Field like(gx.mW, gx.mH, gx.mWrapU, gx.mWrapV);
            Field nx = like, ny = like, nz = like, low = like;
            const float crevice = percentile(height.mV, 0.2f);
            for (std::size_t i = 0; i < gx.mV.size(); ++i)
            {
                const float inv = 1.f / std::sqrt(gx.mV[i] * gx.mV[i] + gy.mV[i] * gy.mV[i] + 1.f);
                nx.mV[i] = gx.mV[i] * inv;
                ny.mV[i] = gy.mV[i] * inv;
                nz.mV[i] = inv;
                low.mV[i] = height.mV[i] < crevice ? 1.f : 0.f;
            }
            while (nx.mW > 1 || nx.mH > 1)
            {
                for (Field* f : { &nx, &ny, &nz, &low })
                    *f = downsample(*f);
                Level g;
                g.mWidth = nx.mW;
                g.mHeight = nx.mH;
                g.mData.resize(nx.mV.size() * 4);
                for (std::size_t i = 0; i < nx.mV.size(); ++i)
                {
                    const float len = std::sqrt(nx.mV[i] * nx.mV[i] + ny.mV[i] * ny.mV[i] + nz.mV[i] * nz.mV[i]);
                    const float s = shininessOf(spec.mRoughness + 0.2f * low.mV[i]);
                    const float shin = std::max(1.f, s * len / (len + s * (1.f - len)));
                    const float dim = 1.f - 0.5f * low.mV[i];
                    for (int c = 0; c < 3; ++c)
                        g.mData[i * 4 + c] = static_cast<std::uint8_t>(std::lround(std::clamp(spec.mF0[c] * dim, 0.f, 1.f) * 255.f));
                    g.mData[i * 4 + 3] = static_cast<std::uint8_t>(std::lround(shin));
                }
                out.push_back(std::move(g));
            }
        }
    }

    MaterialClass classify(std::string_view path)
    {
        if (!path.starts_with("textures/"))
            return MaterialClass::Off;
        std::string_view name = path.substr(9);
        if (const auto slash = name.rfind('/'); slash != std::string_view::npos)
        {
            // Subfolders of textures/ are mod or effect folders; keep only their file name.
            if (hasAny(name.substr(0, slash), { "fx", "effect", "magic", "menu", "gui", "sky", "water" }))
                return MaterialClass::Off;
            name = name.substr(slash + 1);
        }
        if (const auto dot = name.rfind('.'); dot != std::string_view::npos)
            name = name.substr(0, dot);

        // Generated maps never feed generation, and an existing _n/_nh/_spec is not a diffuse.
        if (name.ends_with("_n") || name.ends_with("_nh") || name.ends_with("_spec"))
            return MaterialClass::Off;

        // G3 exclusions: skin, bodies, heads, hair (tx_b_*: luminance is painted features, not height),
        // creature skins, sky and clouds, water, effects, GUI art, signs and text, foliage cards.
        if (name.starts_with("tx_b_") || name.starts_with("b_") || name.starts_with("tx_cr_"))
            return MaterialClass::Off;
        if (hasAny(name,
                { "menu", "cursor", "icon", "compass", "target", "scroll_bar", "splash", "bookart", "char_",
                    "face", "head", "hair", "skin", "eye", "body", "beard", "sky", "cloud", "night", "moon",
                    "masser", "secunda", "sun", "star", "water", "lava", "ocean", "wave", "fx_", "_fx", "magic",
                    "spell", "glow", "flame", "fire", "smoke", "spark", "blood", "light", "lantern", "candle",
                    "sign", "text", "paper", "parchment", "book", "scroll", "map", "letter", "glass", "crystal",
                    "ice", "leaf", "leaves", "fern", "flower", "kelp", "vine", "plant", "bush", "shrub",
                    "web", "hav_", "ghost", "dust" }))
        {
            // "ice" also hides in "apprentice", "lattice", "justice", "office", "nice": those are not glass.
            const bool falseIce = has(name, "ice") && hasAny(name, { "apprentice", "lattice", "justice", "office" });
            if (!falseIce)
                return MaterialClass::Off;
        }
        // Creature skins (the bestiary is painted fur, scale and shell: features, not height).
        if (hasAny(name,
                { "guar", "netch", "kwama", "cliffracer", "mudcrab", "nix", "alit", "kagouti", "dreugh",
                    "slaughter", "scamp", "daedroth", "atronach", "ogrim", "durzog", "dremora", "saint", "corprus",
                    "ascended", "ashghoul", "ash_ghoul", "ash_zombie", "rat_", "_rat", "bear", "wolf", "riekling",
                    "spriggan", "fabricant", "hunger", "winged", "lich", "ghost", "wraith", "centurion",
                    "golem", "dagoth", "sload", "imp_skin", "wing" }))
        {
            // "golemvent" is Dwemer machinery, not a creature.
            if (!hasAny(name, { "dwrv", "dwemer", "dwe_" }))
                return MaterialClass::Off;
        }
        // Grass cards (alpha-tested groundcover) are off; grassy ground is terrain.
        if (has(name, "grass") && !hasAny(name, { "dirt", "ground", "rock", "mud", "sand", "soil" }))
            return MaterialClass::Off;

        if (hasAny(name, { "dwrv", "dwemer", "dwe_" }))
            return MaterialClass::Dwemer;
        if (hasAny(name, { "plaster", "marble", "stucco" }))
            return MaterialClass::Plaster;
        if (hasAny(name,
                { "stone", "brick", "rock", "cobble", "rubble", "cave", "boulder", "slate", "cliff", "wall",
                    "flagstone", "tile", "pillar", "column", "masonry", "ruin" }))
            return MaterialClass::Stone;
        if (hasAny(name,
                { "wood", "plank", "board", "log", "bark", "timber", "hull", "crate", "barrel", "shelf", "table",
                    "chair", "beam", "door", "bench", "dock", "pier", "ship" }))
            return MaterialClass::Wood;
        if (hasAny(name,
                { "metal", "iron", "steel", "silver", "gold", "brass", "bronze", "copper", "ebony", "daedric",
                    "chain", "rust" })
            || name.starts_with("tx_w_") || name.starts_with("tx_a_"))
            return MaterialClass::Metal;
        if (hasAny(name,
                { "cloth", "rug", "carpet", "tapestry", "banner", "fabric", "fur", "linen", "pillow", "curtain",
                    "sack", "bedroll", "leather" })
            || name.starts_with("tx_c_"))
            return MaterialClass::Cloth;
        if (hasAny(name,
                { "dirt", "ground", "mud", "sand", "muck", "soil", "road", "path", "lichen", "moss", "gravel",
                    "pebble", "ash", "scrub", "rough" }))
            return MaterialClass::Terrain;
        // The landscape textures carry a region prefix (Ascadian Isles, Bitter Coast, West Gash, ...).
        for (std::string_view region :
            { "tx_ai_", "tx_bc_", "tx_wg_", "tx_rm_", "tx_ac_", "tx_gl_", "tx_ma_", "tx_bm_", "tx_al_", "tx_mh_" })
            if (name.starts_with(region))
                return MaterialClass::Terrain;
        return MaterialClass::Default;
    }

    float targetTiltDegrees(MaterialClass cls)
    {
        switch (cls)
        {
            case MaterialClass::Off:
                return 0.f;
            case MaterialClass::Stone:
                return 12.f;
            case MaterialClass::Wood:
                return 9.f;
            case MaterialClass::Terrain:
                return 6.f;
            case MaterialClass::Plaster:
                return 4.f;
            case MaterialClass::Metal:
            case MaterialClass::Dwemer:
            case MaterialClass::Cloth:
                return 3.f;
            case MaterialClass::Default:
                return 5.f;
        }
        return 0.f;
    }

    float maxTiltDegrees(MaterialClass cls)
    {
        switch (cls)
        {
            case MaterialClass::Stone:
                return 45.f;
            case MaterialClass::Wood:
                return 35.f;
            case MaterialClass::Terrain:
                return 25.f;
            case MaterialClass::Plaster:
                return 18.f;
            case MaterialClass::Metal:
            case MaterialClass::Dwemer:
                return 18.f;
            case MaterialClass::Cloth:
                return 12.f;
            default:
                return 20.f;
        }
    }

    ClassSpecular classSpecular(MaterialClass cls)
    {
        // materials-pbr-lite.md: the default is a rough dielectric (f0 0.04, roughness 0.85), which
        // looks like today; Dwemer copper f0 (0.95, 0.64, 0.54) at 0.45; other metals 0.6 at 0.5;
        // wood 0.7; stone 0.75. Kept low and broad: subtle relief, no plastic shine.
        switch (cls)
        {
            case MaterialClass::Dwemer:
                return { { 0.95f * 0.35f, 0.64f * 0.35f, 0.54f * 0.35f }, 0.45f };
            case MaterialClass::Metal:
                return { { 0.6f * 0.3f, 0.6f * 0.3f, 0.6f * 0.3f }, 0.5f };
            case MaterialClass::Wood:
                return { { 0.04f, 0.04f, 0.04f }, 0.7f };
            case MaterialClass::Stone:
            case MaterialClass::Plaster:
                return { { 0.04f, 0.04f, 0.04f }, 0.75f };
            default:
                return { { 0.04f, 0.04f, 0.04f }, 0.85f };
        }
    }

    float shininessOf(float roughness)
    {
        const float r = std::clamp(roughness, 0.05f, 1.f);
        return std::clamp(2.f / (r * r * r * r) - 2.f, 1.f, 255.f);
    }

    Wrap detectWrap(const std::uint8_t* rgba, int w, int h)
    {
        Wrap wrap;
        if (w < 4 || h < 4)
            return wrap;
        // Each texel's brightness once, row by row: this reads the whole diffuse on the main thread.
        double edgeU = 0, innerU = 0, edgeV = 0, innerV = 0;
        const std::size_t n = static_cast<std::size_t>(w);
        std::vector<float> first(n), above(n), row(n);
        for (int y = 0; y < h; ++y)
        {
            for (std::size_t x = 0; x < n; ++x)
                row[x] = luminance(rgba + (y * n + x) * 4);
            edgeU += std::abs(row[n - 1] - row[0]);
            for (std::size_t x = 0; x + 1 < n; ++x)
                innerU += std::abs(row[x + 1] - row[x]);
            if (y == 0)
                first = row;
            else
                for (std::size_t x = 0; x < n; ++x)
                    innerV += std::abs(row[x] - above[x]);
            above.swap(row);
        }
        for (std::size_t x = 0; x < n; ++x)
            edgeV += std::abs(above[x] - first[x]);
        edgeU /= h;
        innerU /= static_cast<double>(h) * (w - 1);
        edgeV /= w;
        innerV /= static_cast<double>(w) * (h - 1);
        constexpr double floor = 1.0 / 255.0;
        wrap.mU = edgeU < 1.6 * innerU + floor;
        wrap.mV = edgeV < 1.6 * innerV + floor;
        return wrap;
    }

    bool generate(const std::uint8_t* rgba, int w, int h, const Options& options, Result& out)
    {
        out = Result{};
        const float target = targetTiltDegrees(options.mClass);
        if (target <= 0.f || rgba == nullptr || w < 32 || h < 32)
            return false;

        // G1
        out.mWrap = detectWrap(rgba, w, h);

        // Output size: the tier's downscale, further while over the largest edge.
        int scale = std::max(1, options.mDownscale);
        while ((w / scale > options.mMaxSize || h / scale > options.mMaxSize) && w / scale > 4 && h / scale > 4)
            scale *= 2;
        const int ow = std::max(4, w / scale);
        const int oh = std::max(4, h / scale);
        const int sx = w / ow;
        const int sy = h / oh;

        const bool wu = out.mWrap.mU, wv = out.mWrap.mV;
        const std::size_t texels = static_cast<std::size_t>(ow) * oh;
        // The height is the logarithm of the brightness (light and shadow scale the paint, so a joint in a
        // dark stone counts like one in a light stone), beside it the hue: what changes the hue is paint.
        Field lum(ow, oh, wu, wv), red(ow, oh, wu, wv), blue(ow, oh, wu, wv);
        std::vector<char> valid(texels, 1);
        bool cutout = false;
        const float norm = 1.f / (255.f * static_cast<float>(sx * sy));
        for (int y = 0; y < oh; ++y)
            for (int x = 0; x < ow; ++x)
            {
                int r = 0, g = 0, b = 0, a = 0;
                for (int j = 0; j < sy; ++j)
                    for (int i = 0; i < sx; ++i)
                    {
                        const std::uint8_t* p = rgba + (static_cast<std::size_t>(y * sy + j) * w + (x * sx + i)) * 4;
                        r += p[0];
                        g += p[1];
                        b += p[2];
                        a += p[3];
                    }
                const float l = (0.299f * r + 0.587f * g + 0.114f * b) * norm;
                const std::size_t i = static_cast<std::size_t>(y) * ow + x;
                lum.mV[i] = (0.5f + kDark) * std::log(l + kDark);
                red.mV[i] = (r * norm - l) / (l + kDark);
                blue.mV[i] = (b * norm - l) / (l + kDark);
                valid[i] = a * norm >= 0.5f;
                cutout = cutout || !valid[i];
            }
        if (cutout)
            fillCutout({ &lum, &red, &blue }, valid);

        // G2: pre-blur 0.7 px (the DXT 4x4 block grid), minus a broad blur (painted shading, stains).
        Field height = blur(lum, gaussian(0.7f));
        const int broadR = std::max(1, static_cast<int>(std::lround(ow / 24.0)));
        Field gx(ow, oh, wu, wv), gy(ow, oh, wu, wv), hx(ow, oh, wu, wv), hy(ow, oh, wu, wv);
        // G2 (hue): where the hue changes as much as the brightness, it is paint, not depth.
        std::vector<float> hue2(texels, 0.f), edge2(texels, 0.f);
        for (Field* c : { &red, &blue })
        {
            sobel(blur(*c, gaussian(1.f)), hx, hy);
            for (std::size_t i = 0; i < texels; ++i)
                hue2[i] += hx.mV[i] * hx.mV[i] + hy.mV[i] * hy.mV[i];
        }
        sobel(height, hx, hy);
        for (std::size_t i = 0; i < texels; ++i)
            edge2[i] = hx.mV[i] * hx.mV[i] + hy.mV[i] * hy.mV[i];
        const Field broad = boxBlur(boxBlur(height, broadR), broadR);
        for (std::size_t i = 0; i < texels; ++i)
            height.mV[i] -= broad.mV[i];
        sobel(height, gx, gy);
        for (std::size_t i = 0; i < texels; ++i)
        {
            // Light joints are another paint than the stones, and still a joint.
            const float keep = options.mLightIsLow ? 1.f : kPaint * edge2[i] / (kPaint * edge2[i] + std::max(0.f, hue2[i] - kHueNoise) + 1e-9f);
            gx.mV[i] *= keep;
            gy.mV[i] *= keep;
        }

        // G3: the gain brings the slopes to the class's tilt. Small slopes are the grain of the paint and the
        // compression: they shrink against the large ones (joints, cracks, gaps).
        auto quantile = [&](float q) {
            std::vector<float> v;
            const std::size_t step = std::max<std::size_t>(1, texels / 16384) | 1; // odd: no column twice
            v.reserve(texels / step + 1);
            for (std::size_t i = 0; i < texels; i += step)
                v.push_back(gx.mV[i] * gx.mV[i] + gy.mV[i] * gy.mV[i]);
            return std::sqrt(percentile(std::move(v), q));
        };
        const float grain = std::max(1e-5f, quantile(0.5f) * kGrain);
        for (std::size_t i = 0; i < texels; ++i)
        {
            const float m2 = gx.mV[i] * gx.mV[i] + gy.mV[i] * gy.mV[i];
            const float keep = m2 / (m2 + grain * grain);
            gx.mV[i] *= keep;
            gy.mV[i] *= keep;
        }
        const float strong = quantile(0.8f);
        const float wanted = std::tan(target * kPi / 180.f) * kStrong;
        if (strong < 1e-4f)
            return false; // flat: nothing to show
        out.mGain = std::min(wanted / strong, kMaxGain);
        const float up = options.mLightIsLow ? -1.f : 1.f;
        const float clip = std::tan(maxTiltDegrees(options.mClass) * kPi / 180.f);
        for (std::size_t i = 0; i < texels; ++i)
        {
            const float px = gx.mV[i] * out.mGain, py = gy.mV[i] * out.mGain;
            const float k = 1.f / std::sqrt(1.f + (px * px + py * py) / (clip * clip));
            gx.mV[i] = px * k * up;
            gy.mV[i] = py * k * up;
        }
        out.mMedianTiltDegrees = std::atan(quantile(0.5f)) * 180.f / kPi;

        ClassSpecular spec = classSpecular(options.mClass);
        if (options.mRoughness)
            spec.mRoughness = *options.mRoughness;

        // G5: from level 0, before the slope fields shrink.
        if (options.mGloss)
        {
            for (float& v : height.mV)
                v *= up;
            makeGloss(gx, gy, height, spec, out.mGloss);
        }

        // G4: each level the mean slope of the one above, x0.8 per level.
        float fade = 1.f;
        for (;;)
        {
            Level n;
            n.mWidth = gx.mW;
            n.mHeight = gx.mH;
            n.mData.resize(gx.mV.size() * 2);
            for (std::size_t i = 0; i < gx.mV.size(); ++i)
            {
                const float x = gx.mV[i] * fade, y = gy.mV[i] * fade;
                const float inv = 1.f / std::sqrt(x * x + y * y + 1.f);
                n.mData[i * 2] = encodeUnorm(-x * inv);
                n.mData[i * 2 + 1] = encodeUnorm(-y * inv);
            }
            out.mNormal.push_back(std::move(n));
            if (gx.mW == 1 && gx.mH == 1)
                break;
            gx = downsample(gx);
            gy = downsample(gy);
            fade *= 0.8f;
        }
        return true;
    }

    std::size_t byteSize(const Result& result)
    {
        std::size_t n = 0;
        for (const Level& l : result.mNormal)
            n += l.mData.size();
        for (const Level& l : result.mGloss)
            n += l.mData.size();
        return n;
    }
}
