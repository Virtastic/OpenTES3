// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-925: the pure logic of the WebGL2 sun occlusion queries (skyutil.cpp, web build, behind
// [Video] web sun glare). No OSG, no GL: host-tested by wasm-build/webgpu/test/sun_query_grid_test.cpp
// against the WebGPU path's grid (OT3-249, wasm-build/webgpu/scene_logic.cpp occlusionGrid).
//
// The sun flash and the full-screen sun glare scale and fade by OcclusionCallback::getVisibleRatio
// = visible / total pixels of the sun quad's two occlusion queries. Desktop OSG counts pixels with
// GL_SAMPLES_PASSED; WebGL2 only has the boolean ANY_SAMPLES_PASSED. The substitute is the one
// the WebGPU path uses: the query quad is drawn as an n x n grid of cells, one boolean query each,
// and the number of cells with a sample passing stands in for the pixel count (a 1/(n*n) ratio
// resolution). Results arrive a frame or more later (WebGL never answers a query in the frame that
// issued it); until a round is answered the previous count stands and no new round is issued, as
// OSG keeps a TestResult `_active` until its query is retrieved.

#ifndef OPENMW_MWRENDER_SUNQUERYGRID_H
#define OPENMW_MWRENDER_SUNQUERYGRID_H

#include <cstddef>
#include <cstdint>
#include <vector>

namespace MWRender::SunQueryGrid
{
    constexpr std::uint32_t kGrid = 4;
    constexpr std::uint32_t kCells = kGrid * kGrid;

    // The 4 corners of the sun quad (perimeter order, as createTexturedQuad's TRIANGLE_FAN gives
    // them) as n x n cells of 4 vertices each, one TRIANGLE_FAN per cell with the quad's winding:
    // cell corners c00 c01 c11 c10 like v0 v1 v2 v3, corner at
    // P(s, t) = (1-s)(1-t) v0 + (1-s) t v1 + s t v2 + s (1-t) v3, texcoords interpolated alike.
    // Cell k = i * n + j covers s in [i/n, (i+1)/n], t in [j/n, (j+1)/n] (the WebGPU grid's order).
    inline void buildCells(const float corners[4][3], const float uvs[4][2], std::uint32_t n,
        std::vector<float>& positions, std::vector<float>& texcoords)
    {
        if (n == 0)
            return;
        auto at = [&](float s, float t) {
            const float w0 = (1 - s) * (1 - t), w1 = (1 - s) * t, w2 = s * t, w3 = s * (1 - t);
            for (int k = 0; k < 3; ++k)
                positions.push_back(w0 * corners[0][k] + w1 * corners[1][k] + w2 * corners[2][k] + w3 * corners[3][k]);
            for (int k = 0; k < 2; ++k)
                texcoords.push_back(w0 * uvs[0][k] + w1 * uvs[1][k] + w2 * uvs[2][k] + w3 * uvs[3][k]);
        };
        positions.reserve(positions.size() + static_cast<std::size_t>(n) * n * 12);
        texcoords.reserve(texcoords.size() + static_cast<std::size_t>(n) * n * 8);
        const float step = 1.f / static_cast<float>(n);
        for (std::uint32_t i = 0; i < n; ++i)
            for (std::uint32_t j = 0; j < n; ++j)
            {
                const float s0 = i * step, s1 = (i + 1 == n) ? 1.f : (i + 1) * step;
                const float t0 = j * step, t1 = (j + 1 == n) ? 1.f : (j + 1) * step;
                at(s0, t0); // c00 ~ v0
                at(s0, t1); // c01 ~ v1
                at(s1, t1); // c11 ~ v2
                at(s1, t0); // c10 ~ v3
            }
    }

    // Cells whose ANY_SAMPLES_PASSED answer is non-zero: the pixel-count stand-in.
    inline std::uint32_t countPassed(const std::uint32_t* answers, std::uint32_t cells)
    {
        std::uint32_t passed = 0;
        for (std::uint32_t c = 0; c < cells; ++c)
            passed += answers[c] != 0 ? 1u : 0u;
        return passed;
    }

    // One camera's query round: issued at a draw, answered at a later one.
    class Round
    {
    public:
        // At a draw, before issuing: whether a round is still waiting for its answers.
        bool inFlight() const { return mInFlight; }

        // The round's cells were drawn between begin/end query.
        void issued() { mInFlight = true; }

        // At a later draw: `available[c]` is GL_QUERY_RESULT_AVAILABLE of cell c. True when every
        // cell has answered: the round is over and its answers may be read (then a new round can be
        // issued). False: the previous count stands and nothing is issued this draw.
        bool answered(const std::uint32_t* available, std::uint32_t cells)
        {
            if (!mInFlight)
                return false;
            for (std::uint32_t c = 0; c < cells; ++c)
                if (available[c] == 0)
                    return false;
            mInFlight = false;
            return true;
        }

        // The context lost its query objects (releaseGLObjects): nothing is waiting any more.
        void reset() { mInFlight = false; }

    private:
        bool mInFlight = false;
    };
}

#endif
