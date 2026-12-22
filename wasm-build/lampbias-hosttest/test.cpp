// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1178: no hard line across a body turned from the lamp. The room's light comes from Morrowind's fixed diagonal,
// the shadow map from the lamp, so a body's own shade used to end in the middle of a lit side. Compiles the shader's own
// lib/light/lampbias.glsl. The body has eight sides and smooth normals, as Morrowind's have; shade is found by casting rays.
// Measured once on 55 retail meshes (heads, bodies, armour, furniture): of the room's light on the side turned from the lamp
// 42 to 83% was lost to the body's own shade, 0.03 to 7% is now; of real shade on the side facing it 2 to 4% goes.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>

#include <components/sceneutil/lampaim.hpp>

struct vec3
{
    float x, y, z;
};
static vec3 operator+(vec3 a, vec3 b) { return { a.x + b.x, a.y + b.y, a.z + b.z }; }
static vec3 operator-(vec3 a, vec3 b) { return { a.x - b.x, a.y - b.y, a.z - b.z }; }
static vec3 operator*(vec3 a, float s) { return { a.x * s, a.y * s, a.z * s }; }
static float dot(vec3 a, vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static vec3 cross(vec3 a, vec3 b) { return { a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x }; }
static vec3 normalize(vec3 a) { return a * (1.f / std::sqrt(dot(a, a))); }
static float clamp(float x, float a, float b) { return std::min(std::max(x, a), b); }
static float max(float a, float b) { return std::max(a, b); }
static float inversesqrt(float x) { return 1.f / std::sqrt(x); }

#include "../../openmw/files/shaders/lib/light/lampbias.glsl"

static int failures = 0;
#define CHECK(c, ...)                                                                                                  \
    do                                                                                                                 \
    {                                                                                                                  \
        if (!(c))                                                                                                      \
        {                                                                                                              \
            ++failures;                                                                                                \
            std::printf("FAIL line %d: %s: ", __LINE__, #c);                                                           \
            std::printf(__VA_ARGS__);                                                                                  \
            std::printf("\n");                                                                                         \
        }                                                                                                              \
    } while (0)

struct Vertex
{
    vec3 p, n;
};
using Mesh = std::vector<Vertex>; // three a triangle

// A closed tube: hips, chest, shoulders and a head's height, or a limb. A corner's normal is the mean of its sides'.
static Mesh body(vec3 at, float radius, float height)
{
    const float ring[5] = { 0.8f, 1.f, 1.1f, 0.6f, 0.05f }, level[5] = { 0.f, 0.4f, 0.7f, 0.9f, 1.f };
    const auto corner = [&](int side, int k) {
        const float a = (side % 8) * 0.785398f;
        return at + vec3{ std::cos(a) * radius * ring[k], std::sin(a) * radius * ring[k], height * level[k] };
    };
    Mesh m;
    for (int k = 0; k < 4; ++k)
        for (int side = 0; side < 8; ++side)
        {
            const vec3 a = corner(side, k), b = corner(side + 1, k), c = corner(side + 1, k + 1), d = corner(side, k + 1);
            for (const vec3& p : { a, b, c, a, c, d })
                m.push_back({ p, normalize(cross(b - a, d - a)) });
        }
    const Mesh flat = m;
    for (Vertex& v : m)
    {
        v.n = {};
        for (const Vertex& f : flat)
            if (dot(f.p - v.p, f.p - v.p) < 1e-6f)
                v.n = v.n + f.n;
        v.n = normalize(v.n);
    }
    return m;
}

// The farthest thing between p and the lamp: what the shadow map holds is nearer to the lamp than p by this much.
static float occluder(const Mesh& m, vec3 p, vec3 light)
{
    float far = 0.f;
    for (std::size_t i = 0; i < m.size(); i += 3)
    {
        const vec3 e1 = m[i + 1].p - m[i].p, e2 = m[i + 2].p - m[i].p, h = cross(light, e2);
        const float det = dot(e1, h);
        if (std::abs(det) < 1e-6f)
            continue;
        const vec3 s = p - m[i].p, q = cross(s, e1);
        const float u = dot(s, h) / det, w = dot(light, q) / det, t = dot(e2, q) / det;
        if (u >= 0.f && w >= 0.f && u + w <= 1.f && t > far)
            far = t;
    }
    return far;
}

struct Seen
{
    float light; // the room's light that reaches the eye, 0 in shade
    bool shade;
};

// A point of a triangle as the shaders see it: the look-up point moves per vertex, the light is per pixel.
static Seen look(const Mesh& casters, const Vertex* tri, float u, float w, vec3 light, float reach)
{
    const float k[3] = { 1.f - u - w, u, w };
    const SceneUtil::LampAim::Vec d = SceneUtil::LampAim::diagonal();
    vec3 p{}, n{};
    for (int i = 0; i < 3; ++i)
    {
        const vec3 moved = tri[i].p + tri[i].n // normal offset distance = 1
            + (reach > 0.f ? lampShadowOffset(tri[i].n, light * -0.0005f, reach) : vec3{});
        p = p + moved * k[i];
        n = n + tri[i].n * k[i];
    }
    const bool shade = occluder(casters, p, light) > 0.5f; // the map's own bias
    return { shade ? 0.f : std::max(0.f, dot(normalize(n), { d.x, d.y, d.z })), shade };
}

// The largest step in light between two points a unit or so apart, anywhere on the body.
static float hardestLine(const Mesh& m, vec3 light, float reach)
{
    constexpr int steps = 14;
    float worst = 0.f;
    for (std::size_t t = 0; t < m.size(); t += 3)
        for (int i = 0; i < steps; ++i)
            for (int j = 0; i + j < steps; ++j)
            {
                const float u = (i + 0.3f) / (steps + 1), w = (j + 0.3f) / (steps + 1), d = 1.f / (steps + 1);
                const float a = look(m, &m[t], u, w, light, reach).light;
                worst = std::max({ worst, std::abs(a - look(m, &m[t], u + d, w, light, reach).light),
                    std::abs(a - look(m, &m[t], u, w + d, light, reach).light) });
            }
    return worst;
}

int main()
{
    using namespace SceneUtil::LampAim;
    const Mesh person = body({ 0, 0, 0 }, 20.f, 125.f), giant = body({ 0, 0, 0 }, 45.f, 200.f), arm = body({ 0, 0, 0 }, 5.f, 60.f);
    float before = 0.f, after = 0.f;
    const Mesh* bodies[3] = { &person, &giant, &arm };
    for (int which = 0; which < 3; ++which)
        for (int azimuth = 0; azimuth < 360; azimuth += 30)
            for (const float z : { sLowest, 0.8f, sHighest })
            {
                const float flat = std::sqrt(1.f - z * z), a = azimuth * 0.0174533f;
                const vec3 light{ flat * std::cos(a), flat * std::sin(a), z };
                before = std::max(before, hardestLine(*bodies[which], light, 0.f));
                const float line = hardestLine(*bodies[which], light, sOwnShade);
                after = std::max(after, line);
                CHECK(line < 0.2f, "a step of %.2f with the lamp at %d degrees, height %.2f, body %d", line, azimuth, z, which);
            }
    CHECK(before > 0.5f, "the line this is about: %.2f", before);

    // What the lamp still throws. From a person: on the floor, and on a wall that faces the lamp.
    const vec3 light = normalize({ 0.7f, 0.f, 0.7f });
    const auto at = [&](const Mesh& casters, vec3 p, vec3 n, float reach) {
        const Vertex tri[3] = { { p, n }, { p + vec3{ 0, 1, 0 }, n }, { p + vec3{ 0, 0.5f, 0 }, n } };
        return look(casters, tri, 0.3f, 0.3f, light, reach);
    };
    CHECK(at(person, { -50, 0, 0 }, { 0, 0, 1 }, sOwnShade).shade, "the shadow on the floor");
    CHECK(at(person, { -40, 0, 30 }, { 1, 0, 0 }, sOwnShade).shade, "the shadow on the wall behind a person");
    // From an arm held before the chest, on the chest.
    const Mesh raised = body({ 30, 0, 80 }, 5.f, 60.f);
    CHECK(at(raised, { 20, 0, 95 }, { 1, 0, 0 }, sOwnShade).shade, "the arm's shadow on the chest");
    // Not on the back of that wall: walls cast no shadow, so a person used to show through it.
    CHECK(at(person, { -40, 0, 30 }, { -1, 0, 0 }, 0.f).shade, "the shadow through the wall, before");
    CHECK(!at(person, { -40, 0, 30 }, { -1, 0, 0 }, sOwnShade).shade, "the shadow through the wall");
    // A surface that faces the light by more than 3 degrees is looked up exactly where it was.
    for (int i = 0; i < 1000; ++i)
    {
        const float a = i * 2.399963f, z = 1.f - (i + 0.5f) / 500.f, r = std::sqrt(1.f - z * z);
        const vec3 n{ r * std::cos(a), r * std::sin(a), z }, o = lampShadowOffset(n, light * -0.0005f, sOwnShade);
        CHECK(dot(n, light) < 0.0501f || dot(o, o) == 0.f, "normal %d moved by %.3f", i, std::sqrt(dot(o, o)));
        CHECK(std::sqrt(dot(cross(o, light), cross(o, light))) < 1e-2f, "sideways, normal %d", i);
    }
    // Indoor shadows off: no map was ever cast and its matrix is all zero. Nothing moves, nothing is not a number.
    const vec3 none = lampShadowOffset({ 0, 0, 1 }, { 0, 0, 0 }, sOwnShade);
    CHECK(none.x == 0.f && none.y == 0.f && none.z == 0.f, "%f %f %f", none.x, none.y, none.z);
    std::printf("%d failure(s), hardest line %.2f before, %.2f after\n", failures, before, after);
    return failures ? 1 : 0;
}
