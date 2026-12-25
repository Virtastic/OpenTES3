// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 1398 (OT3-2601): host test of what a view that is not a number does. The terrain part compiles the
// engine's own viewdata.cpp and quadtreenode.cpp (stub/ holds the little of OSG they use); the callback is
// quadtreeworld.cpp's DefaultLodCallback rule. Built and run by server/test/viewnan1398.test.ts.
#include <components/misc/notanumber.hpp>
#include <components/sceneutil/webshadowfit.hpp>
#include <components/terrain/quadtreenode.hpp>
#include <components/terrain/viewdata.hpp>

#include <cstdio>
#include <limits>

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

using namespace Terrain;

namespace
{
    constexpr float cell = 8192.f;
    constexpr float leaf = 0.125f;

    unsigned log2u(unsigned v)
    {
        unsigned r = 0;
        while (v >>= 1)
            ++r;
        return r;
    }

    struct Lod : LodCallback
    {
        ReturnValue isSufficientDetail(QuadTreeNode* node, float dist) override
        {
            dist = std::max(0.f, dist);
            if (dist > 12288.f)
                return StopTraversal;
            return log2u(static_cast<unsigned>(node->getSize() / leaf))
                    <= log2u(static_cast<unsigned>(dist / (cell * leaf)))
                ? StopTraversalAndUse
                : Deeper;
        }
    };

    void grow(QuadTreeNode* parent)
    {
        const float size = parent->getSize() / 2;
        osg::BoundingBox all;
        for (int i = 0; i < 4; ++i)
        {
            const osg::Vec2f c = parent->getCenter() + osg::Vec2f((i & 1 ? .5f : -.5f) * size, (i & 2 ? -.5f : .5f) * size);
            auto* child = new QuadTreeNode(parent, static_cast<ChildDirection>(i), size, c);
            if (size > leaf)
                grow(child);
            else
                child->setBoundingBox(osg::BoundingBox({ (c.x() - size / 2) * cell, (c.y() - size / 2) * cell, -FLT_MAX },
                    { (c.x() + size / 2) * cell, (c.y() + size / 2) * cell, FLT_MAX }));
            all.expandBy(child->getBoundingBox());
            parent->addChildNode(child);
        }
        parent->setBoundingBox(all);
    }

    // Ten frames of one camera, as QuadTreeWorld::accept asks for them.
    struct Frames
    {
        ViewDataMap mViews;
        osg::Object mCamera;
        unsigned mTiles = 0;
        int mRebuilt = 0;
        void run(QuadTreeNode& root, const osg::Vec3f& eye)
        {
            mRebuilt = 0;
            for (int frame = 0; frame < 10; ++frame)
            {
                bool needsUpdate = false;
                ViewData* view = mViews.getViewData(&mCamera, eye, osg::Vec4i(-3, -10, 0, -7), needsUpdate);
                if (needsUpdate)
                {
                    view->reset();
                    Lod lod;
                    root.traverseNodes(view, eye, &lod);
                    ++mRebuilt;
                }
                mTiles = view->getNumEntries();
            }
        }
    };
}

int main()
{
    const float nan = std::numeric_limits<float>::quiet_NaN();
    const float inf = std::numeric_limits<float>::infinity();

    QuadTreeNode root(nullptr, Root, 32, osg::Vec2f(0, 0));
    grow(&root);
    const unsigned all = 256 * 256;
    const osg::Vec3f seydaNeen(-12288, -69632, 300);
    Frames good;
    good.run(root, seydaNeen);
    const unsigned near = good.mTiles;
    CHECK(near > 0 && near < all / 100 && good.mRebuilt == 1, "a good eye: %u tiles, built once in ten frames", near);
    for (const osg::Vec3f& eye : { osg::Vec3f(nan, nan, nan), osg::Vec3f(0, 0, nan), osg::Vec3f(inf, 0, 0) })
    {
        good.run(root, eye);
        CHECK(good.mTiles == near && good.mRebuilt == 0, "eye (%g %g %g): the last good %u tiles stay (%u, rebuilt in %d of 10)",
            eye.x(), eye.y(), eye.z(), near, good.mTiles, good.mRebuilt);
        Frames fresh;
        fresh.run(root, eye);
        CHECK(fresh.mTiles == 0 && fresh.mRebuilt == 0, "...and a camera that had none gets none, not the island (%u of %u, rebuilt in %d of 10)",
            fresh.mTiles, all, fresh.mRebuilt);
    }
    good.run(root, osg::Vec3f(0, 0, 300));
    CHECK(good.mRebuilt == 1 && good.mTiles > 0, "the next good eye is followed at once");

    CHECK(Misc::usable(-400000.) && Misc::usable(0.) && !Misc::usable(nan) && !Misc::usable(inf) && !Misc::usable(-inf),
        "a coordinate is a finite number");
    CHECK(!Misc::usable(1e20), "1e20 is finite, its square is not a float: it is no coordinate");

    // The flood: 300 objects, eight lines each, in every frame of a minute at 60 fps.
    Misc::LineBudget budget;
    long said = 0, closes = 0, dropped = 0;
    for (int frame = 0; frame < 3600; ++frame)
        for (int line = 0; line < 2400; ++line)
        {
            const auto v = budget.ask(100.0 + frame / 60.0);
            if (v == Misc::LineBudget::Verdict::Drop)
                continue;
            ++said;
            closes += v == Misc::LineBudget::Verdict::SayAndClose;
            dropped += static_cast<long>(budget.takeDropped());
        }
    dropped += static_cast<long>(budget.takeDropped());
    CHECK(said <= 6 * Misc::LineBudget::sLines && closes == 6, "a flood of 8,640,000 lines writes %ld", said);
    CHECK(said + dropped == 8640000, "every dropped line is counted");
    Misc::LineBudget quiet;
    int kept = 0;
    for (int i = 0; i < 1000; ++i)
        kept += quiet.ask(i) != Misc::LineBudget::Verdict::Drop;
    CHECK(kept == 1000, "a line a second is always written");

    Misc::SayRarely say;
    int times = 0;
    for (int frame = 0; frame < 60 * 180; ++frame)
        times += say.due(5.0 + frame / 60.0);
    CHECK(times == 3 && say.count() == 60 * 180, "a refusal in every frame of three minutes is told %d times", times);

    Misc::SayRarelyEach each;
    CHECK(each.due("the shadow camera", 1) && !each.due("the shadow camera", 2) && each.due("SkyCamera", 2),
        "each camera is told once a minute, and none hides another");
    {
        const Misc::CullingFor shadow("the shadow camera");
        CHECK(Misc::CullingFor::camera() == "the shadow camera", "inside its walk the camera has its name");
        const Misc::CullingFor nobody("");
        CHECK(Misc::CullingFor::camera() == "a camera without a name", "one without a name is no other's");
    }
    CHECK(Misc::CullingFor::camera() == "the main view", "after it the main view has its name back");

    float head = 0.2f;
    for (const float target : { 0.3f, nan, 0.3f, 0.3f })
        head = Misc::usableOr(0.5f * head + 0.5f * target, head);
    CHECK(head > 0.2f && head < 0.3f, "a head that looked nowhere for one frame looks on (%g)", head);
    CHECK(Misc::usableOr(nan, nan) == 0.f, "a head that was already lost looks straight ahead");

    double latch = 0.0;
    SceneUtil::WebShadowFit::fit(0, 0, 0, 0, 3000, 2048, latch);
    const double before = latch;
    SceneUtil::WebShadowFit::fit(0, 0, 0, 0, inf, 2048, latch);
    SceneUtil::WebShadowFit::fit(0, 0, 0, 0, nan, 2048, latch);
    CHECK(latch == before && latch == 4096, "one shadow frustum without a size does not stay for good (latch %g)", latch);

    std::printf("%d failure(s)\n", failures);
    return failures != 0;
}
