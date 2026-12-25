// Host driver for mwmp/streamstamp.hpp (finding 610), run by server/test/streamstamp.test.ts.
#include "streamstamp.hpp"

#include <cstdio>
#include <set>
#include <vector>

static int sChecks = 0, sFailed = 0;
static void check(bool ok, const char* what)
{
    ++sChecks;
    if (!ok)
    {
        ++sFailed;
        std::printf("FAIL %s\n", what);
    }
}
static double of(const std::vector<std::uint64_t>& values)
{
    MWMP::StreamStamp s;
    for (std::uint64_t v : values)
        s.add(v);
    return s.value();
}
static double bars(float hp, float mp, float ft)
{
    MWMP::StreamStamp s;
    s.addBar(hp);
    s.addBar(mp);
    s.addBar(ft);
    return s.value();
}

int main()
{
    check(of({ 1, 2, 3 }) == of({ 1, 2, 3 }), "the same values give the same stamp");
    check(of({ 1, 2, 3 }) != of({ 3, 2, 1 }), "order matters: a dagger moved to another slot is a change");
    check(of({ 0 }) != of({ 0, 0 }), "one more value is a change, zero included");
    check(bars(60.2f, 30, 80) == bars(59.6f, 30, 80), "a bar that rounds to the same number is no change");
    check(bars(60.4f, 30, 80) != bars(60.6f, 30, 80), "a bar that rounds to another number is");
    check(bars(60, 30, 80) != bars(30, 60, 80), "health and magicka are not interchangeable");
    check(bars(-0.4f, 0, 0) == bars(0.4f, 0, 0), "floor(x + 0.5) on both sides of zero");
    std::set<double> seen;
    int n = 0;
    bool range = true;
    for (int hp = 0; hp <= 300; ++hp)
        for (int ft = 0; ft <= 300; ++ft)
        {
            const double v = bars(static_cast<float>(hp), 30, static_cast<float>(ft));
            range = range && v >= 0 && v < 4503599627370496.0 && v == std::floor(v);
            seen.insert(v);
            ++n;
        }
    check(static_cast<int>(seen.size()) == n, "90,601 neighbouring bar triples give 90,601 stamps");
    check(range, "a stamp is a whole number a Lua double holds exactly, never negative");
    std::printf("%d checks, %d failed\n", sChecks, sFailed);
    return sFailed == 0 ? 0 : 1;
}
