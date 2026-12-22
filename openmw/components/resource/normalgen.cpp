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

            // Offsets are at most one size out (kernel radii are far below the edge), so one add
            // or subtract wraps; no modulo in the inner loops.
            int ix(int x) const
            {
                if (x < 0)
                    return mWrapU ? x + mW : 0;
                if (x >= mW)
                    return mWrapU ? x - mW : mW - 1;
                return x;
            }
            int iy(int y) const
            {
                if (y < 0)
                    return mWrapV ? y + mH : 0;
                if (y >= mH)
                    return mWrapV ? y - mH : mH - 1;
                return y;
            }
            float at(int x, int y) const { return mV[static_cast<std::size_t>(iy(y)) * mW + ix(x)]; }
            float& ref(int x, int y) { return mV[static_cast<std::size_t>(y) * mW + x]; }
        };

        /// Separable blur with a symmetric kernel (k[0] the centre weight).
        Field blur(const Field& in, const std::vector<float>& k)
        {
            const int r = static_cast<int>(k.size()) - 1;
            Field tmp(in.mW, in.mH, in.mWrapU, in.mWrapV);
            for (int y = 0; y < in.mH; ++y)
                for (int x = 0; x < in.mW; ++x)
                {
                    float s = k[0] * in.at(x, y);
                    for (int i = 1; i <= r; ++i)
                        s += k[i] * (in.at(x - i, y) + in.at(x + i, y));
                    tmp.ref(x, y) = s;
                }
            Field out(in.mW, in.mH, in.mWrapU, in.mWrapV);
            for (int y = 0; y < in.mH; ++y)
                for (int x = 0; x < in.mW; ++x)
                {
                    float s = k[0] * tmp.at(x, y);
                    for (int i = 1; i <= r; ++i)
                        s += k[i] * (tmp.at(x, y - i) + tmp.at(x, y + i));
                    out.ref(x, y) = s;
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
            for (int y = 0; y < in.mH; ++y)
            {
                float s = 0.f;
                for (int i = -r; i <= r; ++i)
                    s += in.at(i, y);
                for (int x = 0; x < in.mW; ++x)
                {
                    tmp.ref(x, y) = s * norm;
                    s += in.at(x + r + 1, y) - in.at(x - r, y);
                }
            }
            Field out(in.mW, in.mH, in.mWrapU, in.mWrapV);
            for (int x = 0; x < in.mW; ++x)
            {
                float s = 0.f;
                for (int i = -r; i <= r; ++i)
                    s += tmp.at(x, i);
                for (int y = 0; y < in.mH; ++y)
                {
                    out.ref(x, y) = s * norm;
                    s += tmp.at(x, y + r + 1) - tmp.at(x, y - r);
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
            for (int y = 0; y < h; ++y)
                for (int x = 0; x < w; ++x)
                {
                    float s = 0.f;
                    for (int j = 0; j < sy; ++j)
                        for (int i = 0; i < sx; ++i)
                            s += in.at(x * sx + i, y * sy + j);
                    out.ref(x, y) = s / static_cast<float>(sx * sy);
                }
            return out;
        }

        /// Sobel, normalised to height per texel (a ramp of slope a gives exactly a).
        void sobel(const Field& h, int x, int y, float& gx, float& gy)
        {
            gx = ((h.at(x + 1, y - 1) + 2.f * h.at(x + 1, y) + h.at(x + 1, y + 1))
                     - (h.at(x - 1, y - 1) + 2.f * h.at(x - 1, y) + h.at(x - 1, y + 1)))
                / 8.f;
            gy = ((h.at(x - 1, y + 1) + 2.f * h.at(x, y + 1) + h.at(x + 1, y + 1))
                     - (h.at(x - 1, y - 1) + 2.f * h.at(x, y - 1) + h.at(x + 1, y - 1)))
                / 8.f;
        }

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
        auto lum = [&](int x, int y) { return luminance(rgba + (static_cast<std::size_t>(y) * w + x) * 4); };
        double edgeU = 0, innerU = 0, edgeV = 0, innerV = 0;
        for (int y = 0; y < h; ++y)
        {
            edgeU += std::abs(lum(w - 1, y) - lum(0, y));
            for (int x = 0; x + 1 < w; ++x)
                innerU += std::abs(lum(x + 1, y) - lum(x, y));
        }
        for (int x = 0; x < w; ++x)
        {
            edgeV += std::abs(lum(x, h - 1) - lum(x, 0));
            for (int y = 0; y + 1 < h; ++y)
                innerV += std::abs(lum(x, y + 1) - lum(x, y));
        }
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

        Field lum(ow, oh, out.mWrap.mU, out.mWrap.mV);
        Field alpha(ow, oh, out.mWrap.mU, out.mWrap.mV);
        bool cutout = false;
        for (int y = 0; y < oh; ++y)
            for (int x = 0; x < ow; ++x)
            {
                float l = 0.f, a = 0.f;
                for (int j = 0; j < sy; ++j)
                    for (int i = 0; i < sx; ++i)
                    {
                        const std::uint8_t* p = rgba + (static_cast<std::size_t>(y * sy + j) * w + (x * sx + i)) * 4;
                        l += luminance(p);
                        a += p[3] / 255.f;
                    }
                lum.ref(x, y) = l / (sx * sy);
                alpha.ref(x, y) = a / (sx * sy);
                cutout = cutout || alpha.ref(x, y) < 0.5f;
            }

        // G2 (alpha): a cutout texel takes its valid neighbours' height, so the cut edge is no cliff.
        if (cutout)
        {
            std::vector<char> valid(lum.mV.size());
            for (std::size_t i = 0; i < valid.size(); ++i)
                valid[i] = alpha.mV[i] >= 0.5f;
            for (int pass = 0; pass < 16; ++pass)
            {
                bool changed = false;
                std::vector<char> next = valid;
                Field filled = lum;
                for (int y = 0; y < oh; ++y)
                    for (int x = 0; x < ow; ++x)
                    {
                        const std::size_t i = static_cast<std::size_t>(y) * ow + x;
                        if (valid[i])
                            continue;
                        float s = 0.f;
                        int n = 0;
                        for (auto [dx, dy] : { std::pair{ -1, 0 }, std::pair{ 1, 0 }, std::pair{ 0, -1 }, std::pair{ 0, 1 } })
                        {
                            const int nx = lum.ix(x + dx), ny = lum.iy(y + dy);
                            const std::size_t j = static_cast<std::size_t>(ny) * ow + nx;
                            if (valid[j])
                            {
                                s += lum.mV[j];
                                ++n;
                            }
                        }
                        if (n > 0)
                        {
                            filled.ref(x, y) = s / n;
                            next[i] = 1;
                            changed = true;
                        }
                    }
                lum = std::move(filled);
                valid = std::move(next);
                if (!changed)
                    break;
            }
        }

        // G2: pre-blur 0.7 px (the DXT 4x4 block grid), minus a broad blur (painted shading, stains).
        Field fine = blur(lum, gaussian(0.7f));
        const int broadR = std::max(1, static_cast<int>(std::lround(ow / 24.0)));
        Field broad = boxBlur(boxBlur(fine, broadR), broadR);
        Field height(ow, oh, out.mWrap.mU, out.mWrap.mV);
        for (std::size_t i = 0; i < height.mV.size(); ++i)
            height.mV[i] = fine.mV[i] - broad.mV[i];

        // G3: unit-strength slopes, median tilt, gain to the class target.
        std::vector<float> slopes;
        slopes.reserve(height.mV.size());
        for (int y = 0; y < oh; ++y)
            for (int x = 0; x < ow; ++x)
            {
                float gx, gy;
                sobel(height, x, y, gx, gy);
                slopes.push_back(std::sqrt(gx * gx + gy * gy));
            }
        const float median = percentile(slopes, 0.5f);
        if (median < 1e-4f)
            return false; // flat: nothing to show
        out.mGain = std::min(std::tan(target * kPi / 180.f) / median, 64.f);

        ClassSpecular spec = classSpecular(options.mClass);
        if (options.mRoughness)
            spec.mRoughness = *options.mRoughness;
        const float crevice = options.mGloss ? percentile(height.mV, 0.2f) : 0.f;

        // G4: each level from the downsampled height; the slope in level-0 texels, x0.8 per level.
        Field levelHeight = height;
        std::vector<float> prevNx, prevNy, prevNz;
        int prevW = 0;
        for (int level = 0;; ++level)
        {
            const int lw = levelHeight.mW, lh = levelHeight.mH;
            const float fade = std::pow(0.8f, static_cast<float>(level));
            const float kx = out.mGain * fade * static_cast<float>(lw) / ow;
            const float ky = out.mGain * fade * static_cast<float>(lh) / oh;
            Level n;
            n.mWidth = lw;
            n.mHeight = lh;
            n.mData.resize(static_cast<std::size_t>(lw) * lh * 2);
            Level g;
            if (options.mGloss)
            {
                g.mWidth = lw;
                g.mHeight = lh;
                g.mData.resize(static_cast<std::size_t>(lw) * lh * 4);
            }
            std::vector<float> nxs(static_cast<std::size_t>(lw) * lh), nys(nxs.size()), nzs(nxs.size());
            for (int y = 0; y < lh; ++y)
                for (int x = 0; x < lw; ++x)
                {
                    float gx, gy;
                    sobel(levelHeight, x, y, gx, gy);
                    float nx = -gx * kx, ny = -gy * ky, nz = 1.f;
                    const float len = std::sqrt(nx * nx + ny * ny + nz * nz);
                    nx /= len;
                    ny /= len;
                    nz /= len;
                    const std::size_t i = static_cast<std::size_t>(y) * lw + x;
                    nxs[i] = nx;
                    nys[i] = ny;
                    nzs[i] = nz;
                    n.mData[i * 2] = encodeUnorm(nx);
                    n.mData[i * 2 + 1] = encodeUnorm(ny);
                    if (options.mGloss)
                    {
                        // Toksvig: the length of the averaged level-0 normals under this texel.
                        float avgLen = 1.f;
                        if (level > 0)
                        {
                            const int f = prevW / lw;
                            float ax = 0, ay = 0, az = 0;
                            int cnt = 0;
                            const int ph = static_cast<int>(prevNx.size()) / prevW;
                            for (int j = 0; j < f; ++j)
                                for (int k = 0; k < f; ++k)
                                {
                                    const int px = std::min(x * f + k, prevW - 1);
                                    const int py = std::min(y * f + j, ph - 1);
                                    const std::size_t p = static_cast<std::size_t>(py) * prevW + px;
                                    ax += prevNx[p];
                                    ay += prevNy[p];
                                    az += prevNz[p];
                                    ++cnt;
                                }
                            avgLen = std::sqrt(ax * ax + ay * ay + az * az) / std::max(1, cnt);
                            // Carry the averaged (unnormalised) normal down for the next level.
                            nxs[i] = ax / cnt;
                            nys[i] = ay / cnt;
                            nzs[i] = az / cnt;
                        }
                        const bool inCrevice = levelHeight.at(x, y) < crevice;
                        const float rough = spec.mRoughness + (inCrevice ? 0.2f : 0.f);
                        const float s = shininessOf(rough);
                        const float ft = avgLen / (avgLen + s * (1.f - avgLen));
                        const float shin = std::max(1.f, ft * s);
                        const float dim = inCrevice ? 0.5f : 1.f;
                        for (int c = 0; c < 3; ++c)
                            g.mData[i * 4 + c] = static_cast<std::uint8_t>(std::lround(std::clamp(spec.mF0[c] * dim, 0.f, 1.f) * 255.f));
                        g.mData[i * 4 + 3] = static_cast<std::uint8_t>(std::lround(shin));
                    }
                }
            out.mNormal.push_back(std::move(n));
            if (options.mGloss)
                out.mGloss.push_back(std::move(g));
            prevNx = std::move(nxs);
            prevNy = std::move(nys);
            prevNz = std::move(nzs);
            prevW = lw;
            if (lw == 1 && lh == 1)
                break;
            levelHeight = downsample(levelHeight);
        }
        // The tilt is monotonic in the slope, so the median tilt is the tilt of the median slope.
        out.mMedianTiltDegrees = std::atan(median * out.mGain) * 180.f / kPi;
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
