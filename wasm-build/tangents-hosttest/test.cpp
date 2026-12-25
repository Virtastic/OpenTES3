// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-3422: components/shader/tangents.hpp on the host (server/test/nanpixel.test.ts builds and runs it).
#include <components/shader/tangents.hpp>

#include <cstdio>
#include <limits>
#include <vector>

struct V3
{
    float v[3];
    float x() const { return v[0]; }
    float y() const { return v[1]; }
    float z() const { return v[2]; }
};
struct V4
{
    float v[4];
    V4(float a, float b, float c, float d)
        : v{ a, b, c, d }
    {
    }
    float x() const { return v[0]; }
    float y() const { return v[1]; }
    float z() const { return v[2]; }
};

int main()
{
    int bad = 0;
    const auto check = [&](bool ok, const char* what) {
        std::printf("%s   %s\n", ok ? "ok" : "FAIL", what);
        bad += !ok;
    };
    const float nan = std::numeric_limits<float>::quiet_NaN(), inf = std::numeric_limits<float>::infinity();
    const std::vector<V3> normals{ { { 0, 0, 1 } }, { { 0, 1, 0 } }, { { 1, 0, 0 } }, { { 0.57735f, 0.57735f, -0.57735f } },
        { { 0, 0, 0 } }, { { nan, nan, nan } } };
    for (float none : { 0.f, nan, inf })
    {
        std::vector<V4> tangents(normals.size() + 1, V4(none, 0, 0, -1));
        check(Shader::mendTangents(tangents, &normals) == tangents.size(), "every tangent without a direction gets one");
        bool unit = true, across = true;
        for (std::size_t i = 0; i < tangents.size(); ++i)
        {
            const V4& t = tangents[i];
            unit = unit && std::abs(t.x() * t.x() + t.y() * t.y() + t.z() * t.z() - 1.f) < 1e-5f && t.v[3] == 1.f;
            if (i < 4)
                across = across
                    && std::abs(t.x() * normals[i].x() + t.y() * normals[i].y() + t.z() * normals[i].z()) < 1e-5f;
        }
        check(unit, "of length 1, not mirrored, also without a normal");
        check(across, "across the normal");
    }
    std::vector<V4> good{ V4(0.6f, 0.8f, 0, -1), V4(0, 0, 1, 1) };
    check(Shader::mendTangents(good, &normals) == 0 && good[0].v[0] == 0.6f && good[0].v[1] == 0.8f && good[0].v[3] == -1.f
            && good[1].v[2] == 1.f,
        "a tangent with a length stays as it is");
    check(Shader::mendTangents(good, static_cast<const std::vector<V3>*>(nullptr)) == 0, "no normals at all");
    std::printf("%d failure(s)\n", bad);
    return bad != 0;
}
