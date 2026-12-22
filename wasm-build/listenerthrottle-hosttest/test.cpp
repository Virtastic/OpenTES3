// OT3-1166 host test of the listener throttle.
#include <apps/openmw/mwsound/listenerthrottle.hpp>
#include <cstdio>
#include <cmath>
using namespace MWSound;
static int fails = 0;
#define CHECK(c) do { if (!(c)) { std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #c); ++fails; } } while (0)
int main()
{
    ListenerParam<3> p;
    float a[3] = { 100, 200, 300 };
    CHECK(p.changed(a, ListenerPosEpsilon));           // first call always sends
    CHECK(!p.changed(a, ListenerPosEpsilon));          // identical: skipped
    float b[3] = { 100.01f, 200, 300 };
    CHECK(!p.changed(b, ListenerPosEpsilon));          // jitter under epsilon: skipped
    float c[3] = { 100.2f, 200, 300 };
    CHECK(p.changed(c, ListenerPosEpsilon));           // real move: sent
    // slow drift is compared with the last value SENT, so it still gets through
    int sent = 0;
    float d[3] = { 100.2f, 200, 300 };
    for (int i = 0; i < 100; ++i) { d[1] += 0.01f; if (p.changed(d, ListenerPosEpsilon)) ++sent; }
    CHECK(sent >= 15 && sent <= 25);                   // ~1.0 unit of drift / 0.05
    float n[3] = { NAN, 0, 0 };
    CHECK(p.changed(n, ListenerPosEpsilon));           // NaN is never swallowed
    p.invalidate();
    CHECK(p.changed(d, ListenerPosEpsilon));           // a new context re-sends everything
    ListenerParam<6> o;
    float o1[6] = { 0, 1, 0, 0, 0, 1 };
    CHECK(o.changed(o1, ListenerDirEpsilon));
    CHECK(!o.changed(o1, ListenerDirEpsilon));
    float o2[6] = { 0.01f, 0.99995f, 0, 0, 0, 1 };     // ~0.57 degrees turn: sent
    CHECK(o.changed(o2, ListenerDirEpsilon));
    // frames of a stationary listener: 3 calls on the old code, 0 now
    ListenerParam<3> sp, sv; ListenerParam<6> sd; sp.changed(a, 0.05f); sv.changed(a, 0.05f); sd.changed(o1, 1e-4f);
    int calls = 0;
    for (int f = 0; f < 1000; ++f) calls += sp.changed(a, 0.05f) + sv.changed(a, 0.05f) + sd.changed(o1, 1e-4f);
    std::printf("ok   a stationary listener makes %d alListenerfv calls in 1000 frames (old code: 3000)\n", calls);
    CHECK(calls == 0);
    std::printf("%d failure(s)\n", fails);
    return fails ? 1 : 0;
}
