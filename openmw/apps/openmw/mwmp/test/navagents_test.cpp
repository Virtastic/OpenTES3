// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Host driver of navrooms.hpp's count of bodies (finding 2570), run by server/test/agentcount2570.test.ts.
// With -DOLD_COUNT the bodies are counted as they were before the mend; the test wants that to fail.
#include "navrooms.hpp"

#include <array>
#include <cstdio>
#include <map>
#include <optional>

static int checks = 0, failed = 0;
static void check(bool ok, const char* what)
{
    ++checks;
    if (!ok)
    {
        ++failed;
        std::printf("FAIL %s\n", what);
    }
}

// The navigator's own count (navigatorimpl.cpp addAgent and removeAgent). A size is a number here: 1 is the one size
// used outdoors, anything else the size of the body itself, 99 is not taken.
struct Navigator
{
    std::map<int, int> mCount;
    int mCalls = 0;
    bool addAgent(int size)
    {
        ++mCalls;
        if (size == 99)
            return false;
        ++mCount[size];
        return true;
    }
    void removeAgent(int size)
    {
        ++mCalls;
        if (mCount[size] > 0)
            --mCount[size];
    }
    int meshes() const
    {
        int n = 0;
        for (const auto& [size, count] : mCount)
            n += count > 0;
        return n;
    }
};

// The places of the peer: outdoors, a room it only holds, the room its own body is in.
enum Place
{
    Outdoors,
    Held,
    Own
};
[[maybe_unused]] static int sHeld, sOwn;

struct Body
{
    int mSize;
    std::optional<int> mCounted;
#ifdef OLD_COUNT
    // Put in once, by the size of the place it was loaded in, a held room too; taken out by the size of the place it is
    // in at the end.
    bool mLoaded = false;
    Place mPlace = Outdoors;
    int size() const { return mPlace == Outdoors ? 1 : mSize; }
    void at(Navigator& n, Place p, bool = true)
    {
        mPlace = p;
        if (!mLoaded)
            n.addAgent(size());
        mLoaded = true;
    }
    void gone(Navigator& n)
    {
        n.removeAgent(size());
        mLoaded = false;
    }
#else
    void at(Navigator& n, Place p, bool simPeer = true)
    {
        const void* cell = p == Held ? &sHeld : &sOwn;
        std::optional<int> wanted;
        if (MWMP::inNavmesh(simPeer, p == Outdoors, cell))
            wanted = p == Outdoors ? 1 : mSize;
        MWMP::countAgent(n, mCounted, wanted);
    }
    void gone(Navigator& n) { MWMP::countAgent(n, mCounted, std::optional<int>()); }
#endif
};

static Body body(int size)
{
    Body b;
    b.mSize = size;
    return b;
}

int main()
{
    MWMP::navigatedRoom() = &sOwn;
    {
        Navigator n;
        Body rats[5] = { body(2), body(3), body(4), body(5), body(6) };
        Body guard = body(7);
        guard.at(n, Outdoors);
        for (Body& b : rats)
            b.at(n, Held);
        check(n.meshes() == 1, "five sizes in a held room: the outdoors has its one mesh");
        for (Body& b : rats)
            b.gone(n);
        check(n.mCount[1] == 1, "the held room goes: the outdoors is still counted");
        for (Body& b : rats)
            b.at(n, Own);
        check(n.meshes() == 6, "the room of the peer's own body: each size has its mesh");
    }
    {
        Navigator n;
        std::array<Body, 3> bodies{ { body(2), body(3), body(4) } };
        for (Body& b : bodies)
            b.at(n, Held, false);
        check(n.meshes() == 3, "a page or single player: every size indoors, as before");
    }
    {
        Navigator n;
        Body guard = body(7), walker = body(2);
        guard.at(n, Outdoors);
        walker.at(n, Held);
        walker.at(n, Outdoors);
        check(n.mCount[1] == 2, "out of a held room: counted outdoors");
        walker.gone(n);
        check(n.mCount[1] == 1, "and gone there: the guard keeps the mesh");
        walker.at(n, Outdoors);
        walker.at(n, Held);
        check(n.mCount[1] == 1, "into a held room: no longer counted outdoors");
        walker.gone(n);
        guard.gone(n);
        check(n.meshes() == 0, "everybody gone: nothing is left behind");
    }
    {
        Navigator n;
        Body b = body(2);
        b.at(n, Own);
        MWMP::navigatedRoom() = nullptr; // the peer's own body has left, the room is held on
        b.gone(n);
        check(n.meshes() == 0, "counted in the own room, gone when it is only held: taken out all the same");
        MWMP::navigatedRoom() = &sOwn;
        b.at(n, Own);
        b.mSize = 3;
        b.at(n, Own);
        check(n.mCount[2] == 0 && n.mCount[3] == 1, "another size: the old one is taken out");
        const int calls = n.mCalls;
        b.at(n, Own);
        check(n.mCalls == calls, "the same again: the navigator is not asked");
        b.mSize = 99;
        b.at(n, Own);
        check(!b.mCounted && n.mCount[3] == 0, "a size it does not take is not counted");
        b.gone(n);
        check(n.meshes() == 0, "and is not taken out either");
    }
    std::printf("%d checks, %d failed\n", checks, failed);
    return failed != 0;
}
