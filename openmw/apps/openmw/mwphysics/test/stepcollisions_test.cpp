// Finding 619: driver for server/test/stepcollisions.test.ts (host c++, no engine).
// The old way (a flag byte per object, every one of them cleared at each step) is the reference.
#include "stepcollisions.hpp"

#include <cstdio>
#include <random>
#include <thread>
#include <vector>

static int sChecks = 0;
static int sFailed = 0;

static void check(bool ok, const char* what)
{
    ++sChecks;
    if (ok)
        return;
    if (++sFailed <= 10)
        std::printf("FAILED: %s\n", what);
}

int main()
{
    using MWPhysics::StepCollisions;
    constexpr char kActor = 1;
    constexpr char kPlayer = 2;

    {
        StepCollisions fresh;
        check(!fresh.has(kActor) && !fresh.has(kPlayer), "a new object was touched by nobody");
        fresh.add(kActor);
        check(fresh.has(kActor) && !fresh.has(kPlayer), "touched by an actor is not touched by a player");
        fresh.add(kPlayer);
        check(fresh.has(kActor) && fresh.has(kPlayer), "both in one step add up");
        check(!fresh.has(0), "asking for nothing is no");
        StepCollisions::nextStep();
        check(!fresh.has(kActor) && !fresh.has(kPlayer), "the next step starts clean");
        fresh.add(kPlayer);
        check(!fresh.has(kActor) && fresh.has(kPlayer), "an old flag does not come back with a new one");
        for (int i = 0; i < 1000; ++i)
            StepCollisions::nextStep();
        check(!fresh.has(kPlayer), "nor many steps later");
    }

    // The same random steps both ways.
    std::mt19937 rng(619);
    std::vector<StepCollisions> objects(200);
    std::vector<char> old(objects.size(), 0);
    for (int step = 0; step < 3000; ++step)
    {
        StepCollisions::nextStep();
        for (char& flags : old)
            flags = 0;
        for (unsigned hits = rng() % 20; hits > 0; --hits)
        {
            const std::size_t i = rng() % objects.size();
            const char flag = rng() % 2 ? kActor : kPlayer;
            objects[i].add(flag);
            old[i] |= flag;
        }
        bool same = true;
        for (std::size_t i = 0; i < objects.size(); ++i)
            for (const char flag : { kActor, kPlayer })
                same = same && objects[i].has(flag) == ((old[i] & flag) != 0);
        check(same, "the same answers as clearing every object");
    }

    // The solver's worker threads touch one object at the same time: no flag gets lost.
    for (int round = 0; round < 300; ++round)
    {
        StepCollisions::nextStep();
        StepCollisions shared;
        std::thread a([&] { shared.add(kActor); });
        std::thread b([&] { shared.add(kPlayer); });
        a.join();
        b.join();
        check(shared.has(kActor) && shared.has(kPlayer), "two threads at once");
    }

    std::printf("%d checks, %d failed\n", sChecks, sFailed);
    return sFailed == 0 ? 0 : 1;
}
