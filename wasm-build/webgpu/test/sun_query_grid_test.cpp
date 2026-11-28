// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// Host unit tests for openmw/apps/openmw/mwrender/sunquerygrid.hpp (OT3-925: the sun flash and
// glare on WebGL2, skyutil.cpp GridQueryGeometry), checked against the WebGPU path's grid
// (OT3-249, scene_logic.cpp occlusionGrid) so both renderers query the same cells. No GPU, no OSG.
// server/test/webgpu-logic.test.ts compiles and runs every test/*_test.cpp.

#include "../scene_logic.cpp"

#include "../../../openmw/apps/openmw/mwrender/sunquerygrid.hpp"

#include <cmath>
#include <cstdio>
#include <functional>
#include <vector>

namespace
{
    int gFailures = 0;
    int gChecks = 0;
    const char* gTest = "";

    void check(bool ok, const char* expr, int line)
    {
        ++gChecks;
        if (!ok)
        {
            ++gFailures;
            std::printf("FAIL %s:%d: %s\n", gTest, line, expr);
        }
    }
#define CHECK(x) check((x), #x, __LINE__)
#define CHECK_EQ(a, b) check((a) == (b), #a " == " #b, __LINE__)

    void run(const char* name, const std::function<void()>& f)
    {
        gTest = name;
        const int before = gFailures;
        f();
        std::printf("%s %s\n", gFailures == before ? "ok  " : "FAIL", name);
    }

    bool near(float a, float b)
    {
        return std::fabs(a - b) < 1e-5f;
    }

    // skyutil.cpp createTexturedQuad (the sun quad the query geometry copies): (-0.5,-0.5)
    // (-0.5,0.5) (0.5,0.5) (0.5,-0.5) times the scale, uv 00 01 11 10, one TRIANGLE_FAN.
    const float kCorners[4][3] = { { -0.5f, -0.5f, 0 }, { -0.5f, 0.5f, 0 }, { 0.5f, 0.5f, 0 }, { 0.5f, -0.5f, 0 } };
    const float kUvs[4][2] = { { 0, 0 }, { 0, 1 }, { 1, 1 }, { 1, 0 } };
}

int main()
{
    using namespace MWRender::SunQueryGrid;

    run("the grid is the WebGPU path's: 4x4 = 16 cells", [] {
        CHECK_EQ(kGrid, OmwWgpu::kOcclusionGrid);
        CHECK_EQ(kCells, 16u);
    });

    run("n = 1 is the sun quad itself", [] {
        std::vector<float> pos, uv;
        buildCells(kCorners, kUvs, 1, pos, uv);
        CHECK_EQ(pos.size(), 12u);
        CHECK_EQ(uv.size(), 8u);
        bool same = true;
        for (int v = 0; v < 4; ++v)
        {
            for (int k = 0; k < 3; ++k)
                same = same && near(pos[v * 3 + k], kCorners[v][k]);
            for (int k = 0; k < 2; ++k)
                same = same && near(uv[v * 2 + k], kUvs[v][k]);
        }
        CHECK(same);
        std::vector<float> none, noneUv;
        buildCells(kCorners, kUvs, 0, none, noneUv);
        CHECK(none.empty() && noneUv.empty());
    });

    run("every cell's fan is the WebGPU grid's two triangles (same cell order, positions, texcoords)", [] {
        // A scaled, tilted quad, so no coordinate is trivially symmetric.
        const float c[4][3] = { { -1.3f, -0.7f, 0.2f }, { -1.1f, 1.4f, 0.1f }, { 1.6f, 1.2f, -0.3f }, { 1.2f, -0.9f, 0.4f } };
        std::vector<float> pos, uv, wpos, wuv;
        buildCells(c, kUvs, kGrid, pos, uv);
        OmwWgpu::occlusionGrid(c, kUvs, kGrid, wpos, wuv);
        CHECK_EQ(pos.size(), std::size_t(kCells) * 4 * 3);
        CHECK_EQ(uv.size(), std::size_t(kCells) * 4 * 2);
        CHECK_EQ(wpos.size(), std::size_t(kCells) * 6 * 3);
        bool same = true;
        const int fanToList[6] = { 0, 1, 2, 0, 2, 3 }; // TRIANGLE_FAN v0 v1 v2 v3 as a list
        for (std::uint32_t cell = 0; cell < kCells; ++cell)
            for (int v = 0; v < 6; ++v)
            {
                const std::size_t f = cell * 4 + fanToList[v], w = cell * 6 + v;
                for (int k = 0; k < 3; ++k)
                    same = same && near(pos[f * 3 + k], wpos[w * 3 + k]);
                for (int k = 0; k < 2; ++k)
                    same = same && near(uv[f * 2 + k], wuv[w * 2 + k]);
            }
        CHECK(same);
    });

    run("the cells tile the quad with its winding; texcoords follow the positions", [] {
        std::vector<float> pos, uv;
        buildCells(kCorners, kUvs, kGrid, pos, uv);
        double area = 0;
        bool wound = true;
        for (std::uint32_t cell = 0; cell < kCells; ++cell)
        {
            const float* p = &pos[cell * 12];
            // The fan's two triangles (v0 v1 v2, v0 v2 v3), signed area in the z = 0 plane.
            for (int tri = 0; tri < 2; ++tri)
            {
                const float* a = p;
                const float* b = p + 3 * (1 + tri);
                const float* d = p + 3 * (2 + tri);
                const double z = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
                wound = wound && z < 0; // createTexturedQuad's fan has negative z here
                area += -z / 2;
            }
        }
        CHECK(wound);
        CHECK(std::fabs(area - 1.0) < 1e-5);
        bool uvOk = true;
        for (std::size_t v = 0; v < pos.size() / 3; ++v)
            uvOk = uvOk && near(uv[v * 2], pos[v * 3] + 0.5f) && near(uv[v * 2 + 1], pos[v * 3 + 1] + 0.5f);
        CHECK(uvOk);
        // The last cell ends exactly on the far corner (no float drift past the quad).
        CHECK(near(pos[(kCells - 1) * 12 + 6], 0.5f) && near(pos[(kCells - 1) * 12 + 7], 0.5f));
    });

    run("the pixel-count stand-in counts cells with a non-zero answer", [] {
        std::uint32_t answers[kCells] = {};
        CHECK_EQ(countPassed(answers, kCells), 0u);
        answers[0] = 1;
        answers[5] = 1;
        answers[15] = 7; // any non-zero (GL_TRUE) is a passing cell
        CHECK_EQ(countPassed(answers, kCells), 3u);
        for (auto& a : answers)
            a = 1;
        CHECK_EQ(countPassed(answers, kCells), kCells);
        CHECK_EQ(countPassed(answers, 4), 4u);
        // getVisibleRatio's ratio (visible / total) keeps a 1/16 resolution.
        const float ratio = static_cast<float>(countPassed(answers, 4)) / static_cast<float>(kCells);
        CHECK(near(ratio, 0.25f));
    });

    run("a round: issued, then answered only once every cell is available, then a new round", [] {
        Round r;
        std::uint32_t available[kCells] = {};
        CHECK(!r.inFlight());
        CHECK(!r.answered(available, kCells)); // nothing issued: nothing to read
        r.issued();
        CHECK(r.inFlight());
        CHECK(!r.answered(available, kCells)); // WebGL: never in the issuing frame
        for (std::uint32_t c = 0; c + 1 < kCells; ++c)
            available[c] = 1;
        CHECK(!r.answered(available, kCells)); // one cell still out: the previous count stands
        CHECK(r.inFlight());
        available[kCells - 1] = 1;
        CHECK(r.answered(available, kCells));
        CHECK(!r.inFlight()); // read once; the next draw issues the next round
        CHECK(!r.answered(available, kCells));
        r.issued();
        r.reset(); // the context's query objects were released
        CHECK(!r.inFlight());
    });

    std::printf("%d checks, %d failed\n", gChecks, gFailures);
    return gFailures == 0 ? 0 : 1;
}
