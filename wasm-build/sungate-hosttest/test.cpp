// OT3-1187: host test of the sunless-weather shadow gate (openmw/components/sceneutil/sungate.hpp).
//   g++ -std=c++20 -I openmw wasm-build/sungate-hosttest/test.cpp && ./a.out
#include <components/sceneutil/sungate.hpp>

#include <cstdio>
#include <vector>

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

static int switches(const std::vector<float>& seq, std::vector<int>* states = nullptr)
{
    SceneUtil::SunShadowGate g;
    int n = 0;
    for (float d : seq)
    {
        const bool before = g.mSuppressed;
        const bool now = g.update(d);
        if (now != before)
            ++n;
        if (states)
            states->push_back(now);
    }
    return n;
}

int main()
{
    {
        // the ticket's sequence: off at 0.01, back on at 0.06, never flapping
        std::vector<int> s;
        const int n = switches({ 1.f, 0.04f, 0.01f, 0.03f, 0.06f }, &s);
        CHECK((s == std::vector<int>{ 0, 0, 1, 1, 0 }), "1,0.04,0.01,0.03,0.06 -> on,on,off,off,on");
        CHECK(n == 2, "two switches (%d)", n);
    }
    CHECK(switches({ 1.f, 0.5f, 0.1f, 0.05f, 0.04f, 0.03f, 0.021f }) == 0, "falling to just above 0.02 never suppresses");
    CHECK(switches({ 0.f, 0.03f, 0.049f, 0.03f, 0.049f, 0.02f }) == 1, "hovering between 0.02 and 0.05 after off stays off");
    {
        std::vector<float> hover;
        for (int i = 0; i < 100; ++i)
            hover.push_back(i % 2 ? 0.019f : 0.051f);
        CHECK(switches(hover) == 99, "control: crossing both thresholds each step does switch");
        std::vector<float> noisy;
        noisy.push_back(0.f);
        for (int i = 0; i < 100; ++i)
            noisy.push_back(i % 2 ? 0.021f : 0.049f);
        CHECK(switches(noisy) == 1, "noise inside the band is one switch, not 100");
    }
    {
        SceneUtil::SunShadowGate g;
        CHECK(!g.mSuppressed, "starts with the shadow pass on");
        CHECK(g.update(0.f), "0 suppresses");
        CHECK(!g.update(0.05f), "0.05 exactly re-enables");
        CHECK(g.update(0.0199f), "0.0199 suppresses");
        CHECK(g.update(0.0499f), "0.0499 stays off");
    }
    std::printf("%d failure(s)\n", failures);
    return failures;
}
