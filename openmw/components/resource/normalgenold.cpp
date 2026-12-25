// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The relief as it was until OT3-2511, word for word, for one purpose: ?relief=old, one boot to compare with
// (s2009). To be deleted with [Shaders] web new relief and materials-old.yaml once the pictures are judged.
#include "normalgen.hpp"

#include <algorithm>
#include <cmath>

namespace Resource::NormalGen::Old
{
    namespace
    {
        constexpr float kPi = 3.14159265358979f;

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
}
