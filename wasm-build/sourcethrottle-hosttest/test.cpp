// Finding 1323 host test of the source throttle: the source ends every update with the values it would have had
// (Old: all five sent each time), and what did not change is not sent.
#include <apps/openmw/mwsound/sourcethrottle.hpp>
#include <cstdio>
#include <cstring>
using namespace MWSound;
static int fails = 0;
#define CHECK(c) do { if (!(c)) { std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #c); ++fails; } } while (0)
struct Source
{
    float v[8] = {}; // gain, pitch, position, velocity
    int calls = 0;
    void gain(float x) { v[0] = x; ++calls; }
    void pitch(float x) { v[1] = x; ++calls; }
    void position(const float* x) { std::memcpy(v + 2, x, 12); ++calls; }
    void direction() { ++calls; }
    void velocity(const float* x) { std::memcpy(v + 5, x, 12); ++calls; }
};
int main()
{
    SourceThrottle t;
    Source still, walks, fades;
    int oldCalls = 0;
    for (int f = 0; f < 300; ++f)
    {
        const float zero[3] = {}, at[3] = { 10, 20, 30 }, step[3] = { f * 2.5f, 1, 0 }, vel[3] = { f < 200 ? 75.f : 0.f, 0, 0 };
        const float fade = f < 30 ? f / 30.f : 1.f;
        const auto same = [](const Source& s, float g, float p, const float* pos, const float* v) {
            return s.v[0] == g && s.v[1] == p && !std::memcmp(s.v + 2, pos, 12) && !std::memcmp(s.v + 5, v, 12);
        };
        t.update(1, 0.5f, 1.f, at, zero, still);
        t.update(2, 1.f, 1.f, step, vel, walks);
        t.update(3, fade, 0.7f, at, zero, fades);
        oldCalls += 15;
        CHECK(same(still, 0.5f, 1.f, at, zero));
        CHECK(same(walks, 1.f, 1.f, step, vel));
        CHECK(same(fades, fade, 0.7f, at, zero));
    }
    CHECK(still.calls == 5); // the first update
    CHECK(walks.calls == 5 + 299 + 1); // its place each time, and its stop
    CHECK(fades.calls == 5 + 30);
    std::printf("ok   three sources, 300 updates: %d calls (old code: %d)\n", still.calls + walks.calls + fades.calls, oldCalls);
    // another sound on the same source: initCommon set other values meanwhile
    t.forget(1);
    const float at[3] = { 10, 20, 30 }, zero[3] = {};
    Source again;
    t.update(1, 0.5f, 1.f, at, zero, again);
    CHECK(again.calls == 5);
    t.clear();
    t.update(2, 1.f, 1.f, at, zero, again);
    CHECK(again.calls == 10);
    std::printf("%d failure(s)\n", fails);
    return fails ? 1 : 0;
}
