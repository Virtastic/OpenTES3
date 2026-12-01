// OT3-1175 (O1): host test of the sunless-sky light split. It compiles lib/light/skylight.glsl itself
// (plain float/vec3 arithmetic, so the same text is C++ with a small vec3 shim) and checks the maths.
//   g++ -std=c++20 -I openmw wasm-build/skylight-hosttest/test.cpp && ./a.out
#include <cmath>
#include <cstdio>
#include <cstring>
#include <initializer_list>

struct vec3
{
    float x, y, z;
};
static vec3 operator*(vec3 a, float s) { return { a.x * s, a.y * s, a.z * s }; }
static vec3 operator+(vec3 a, vec3 b) { return { a.x + b.x, a.y + b.y, a.z + b.z }; }
static float dot(vec3 a, vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }

#include "../../openmw/files/shaders/lib/light/skylight.glsl"

static int failures = 0;
#define CHECK(cond, ...)                                                                                               \
    do                                                                                                                 \
    {                                                                                                                  \
        const bool ok_ = (cond);                                                                                       \
        std::printf("%s ", ok_ ? "ok  " : "FAIL");                                                                     \
        std::printf(__VA_ARGS__);                                                                                      \
        std::printf("\n");                                                                                             \
        if (!ok_)                                                                                                      \
            ++failures;                                                                                                \
    } while (0)

static float luma(vec3 c) { return 0.2126f * c.x + 0.7152f * c.y + 0.0722f * c.z; }
static bool bitEq(float a, float b) { return std::memcmp(&a, &b, sizeof a) == 0; }

// the old doLighting: sun colour x lambert, then the shadow map's term, in every weather
static vec3 oldLight(vec3 direct, float shadowing) { return direct * shadowing; }

int main()
{
    const vec3 up{ 0, 0, 1 };
    const vec3 sun{ 0.66f, 0.66f, 0.66f }; // Overcast's Sun_Day_Color luma (the ticket's table)
    const float ambient = 0.38f; // Overcast's ambient luma
    const float nl = 0.7f; // a wall or slope lit at N.L = 0.7

    // d = 1 (Clear, Cloudy, interiors): bit-for-bit the old light, shadowed or not, for any normal.
    {
        bool same = true;
        const vec3 normals[] = { { 0, 0, 1 }, { 0, 0, -1 }, { 1, 0, 0 }, { 0.6f, 0, 0.8f }, { 0, -0.8f, -0.6f } };
        for (vec3 n : normals)
            for (float sh : { 0.f, 0.3f, 1.f })
            {
                const vec3 direct = sun * nl;
                const vec3 a = sunSkySplit(direct, sun, sh, 1.f, n, up);
                const vec3 b = oldLight(direct, sh);
                same = same && bitEq(a.x, b.x) && bitEq(a.y, b.y) && bitEq(a.z, b.z);
            }
        CHECK(same, "d = 1 is bit-for-bit the old direct x shadowing");
    }

    // d = 0 (Overcast, Rain, Thunderstorm, Ashstorm, Blight, Snow, Blizzard): no shadow-map term, no N.L.
    {
        const vec3 n{ 0, 0, 1 };
        const vec3 lit = sunSkySplit(sun * nl, sun, 1.f, 0.f, n, up);
        const vec3 shaded = sunSkySplit(sun * nl, sun, 0.f, 0.f, n, up);
        CHECK(bitEq(lit.x, shaded.x) && bitEq(lit.y, shaded.y), "d = 0: the shadow map changes nothing (%.3f lit, %.3f shaded)", lit.x, shaded.x);
        CHECK(std::fabs(lit.x - 0.75f * 0.66f) < 1e-6f, "d = 0: flat ground gets k x sun = %.4f (ticket: 0.75 x 0.66)", lit.x);
        CHECK(std::fabs((ambient + luma(lit)) - 0.875f) < 1e-3f, "d = 0: flat ground at noon %.3f (ticket: 0.88)", ambient + luma(lit));
        // the old light's lit : shade ratio against the new one
        const float oldRatio = (ambient + luma(oldLight(sun * nl, 1.f))) / (ambient + luma(oldLight(sun * nl, 0.f)));
        const float newRatio = (ambient + luma(lit)) / (ambient + luma(shaded));
        CHECK(oldRatio > 1.9f, "old code: Overcast lit : shade %.2f (the hard shadows)", oldRatio);
        CHECK(newRatio < 1.01f, "new code: Overcast lit : shade %.2f (no shadow edge)", newRatio);
        // a wall facing the sun against one facing away: same sky light, whatever the sun's side
        const vec3 wall{ 1, 0, 0 };
        const vec3 toward = sunSkySplit(sun * nl, sun, 1.f, 0.f, wall, up);
        const vec3 away = sunSkySplit(sun * 0.f, sun, 1.f, 0.f, wall, up);
        CHECK((ambient + luma(toward)) / (ambient + luma(away)) < 1.01f, "d = 0: a wall facing the sun vs one facing away: %.3f vs %.3f",
            ambient + luma(toward), ambient + luma(away));
        // the hemisphere: brightest facing up, half on a wall, dark facing down
        const vec3 downN{ 0, 0, -1 };
        const vec3 d = sunSkySplit(sun * 0.f, sun, 1.f, 0.f, downN, up);
        const vec3 w = sunSkySplit(sun * 0.f, sun, 1.f, 0.f, wall, up);
        CHECK(d.x == 0.f && std::fabs(w.x - 0.5f * lit.x) < 1e-6f && lit.x > w.x, "up %.3f > wall %.3f > down %.3f", lit.x, w.x, d.x);
    }

    // Foggy (d = 0.25): the shadow depth falls from 1.85x toward 1.1x, never below the sky share.
    {
        const vec3 n{ 0, 0, 1 };
        const vec3 lit = sunSkySplit(sun * nl, sun, 1.f, 0.25f, n, up);
        const vec3 shaded = sunSkySplit(sun * nl, sun, 0.f, 0.25f, n, up);
        const float r = (ambient + luma(lit)) / (ambient + luma(shaded));
        CHECK(r < 1.25f && r > 1.0f, "d = 0.25: lit : shade %.2f (was %.2f)", r, (ambient + luma(sun * nl)) / ambient);
    }

    // d between 0 and 1: the shadow depth falls monotonically as the sky gets sunless.
    {
        float prev = 1e9f;
        bool mono = true;
        for (int i = 10; i >= 0; --i)
        {
            const float d = i / 10.f;
            const vec3 n{ 0, 0, 1 };
            const float lit = luma(sunSkySplit(sun * nl, sun, 1.f, d, n, up));
            const float sh = luma(sunSkySplit(sun * nl, sun, 0.f, d, n, up));
            const float r = (ambient + lit) / (ambient + sh);
            mono = mono && r <= prev + 1e-6f;
            prev = r;
        }
        CHECK(mono, "the shadow ratio falls monotonically from d = 1 to d = 0");
    }

    std::printf("%d failure(s)\n", failures);
    return failures;
}
