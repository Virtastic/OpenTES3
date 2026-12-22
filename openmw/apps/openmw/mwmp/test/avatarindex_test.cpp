// Host driver for mwmechanics/avatarindex.hpp (finding 613), run by server/test/avatarindex.test.ts.
#include "../../mwmechanics/avatarindex.hpp"

#include <cstdio>
#include <iterator>
#include <list>
#include <random>
#include <set>
#include <vector>

struct Body
{
    int mRef;
    bool mInvalid = false;
    bool isInvalid() const { return mInvalid; }
};

static long sLooks = 0;

int main()
{
    std::mt19937 rnd(613);
    std::list<Body> actors;
    std::set<int> avatars;
    std::uint64_t registry = 1;
    MWMechanics::AvatarIndex<Body> index;
    int next = 0, failed = 0;
    long checks = 0, walked = 0;
    const auto isAvatar = [&](const Body& b) {
        ++sLooks;
        return avatars.count(b.mRef) != 0;
    };
    const auto pick = [&] { return std::next(actors.begin(), static_cast<long>(rnd() % actors.size())); };
    for (int step = 0; step < 200000; ++step)
    {
        const unsigned op = rnd() % 100;
        if (op < 3 || actors.empty())
        {
            actors.push_back(Body{ next++ }); // Actors::addActor
            index.listChanged();
        }
        else if (op < 5)
            pick()->mInvalid = true; // removeActor, dropActors: marked, still in the list
        else if (op < 6)
        {
            for (auto it = actors.begin(); it != actors.end();) // Actors::update's sweep
                if (it->isInvalid())
                {
                    it = actors.erase(it);
                    index.listChanged();
                }
                else
                    ++it;
        }
        else if (op < 8)
        {
            // MWMP::setAvatar, before or after the body is in the list
            const int ref = rnd() % 4 == 0 ? next + static_cast<int>(rnd() % 3) : pick()->mRef;
            if (rnd() % 2)
                avatars.insert(ref);
            else
                avatars.erase(ref);
            ++registry;
        }
        else if (step % 50000 == 49999)
        {
            actors.clear(); // Actors::clear
            index.listChanged();
        }
        std::vector<const Body*> want, got;
        for (const Body& b : actors) // the walk it replaces
            if (!b.isInvalid() && avatars.count(b.mRef))
                want.push_back(&b);
        for (const Body* b : index.bodies(actors, registry, isAvatar))
            if (!b->isInvalid())
                got.push_back(b);
        walked += static_cast<long>(actors.size());
        ++checks;
        if (want != got && ++failed <= 5)
            std::printf("FAIL step %d: %zu bodies wanted, %zu found\n", step, want.size(), got.size());
    }
    if (sLooks * 5 > walked && ++failed)
        std::printf("FAIL the index looked at %ld actors, the walk at %ld\n", sLooks, walked);
    std::printf("%ld checks, %d failed\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
