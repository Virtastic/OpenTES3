// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-3640: the tree that picks the land's detail, as plain records (the engine's own quadtreenode.cpp), beside the tree as it was when
// each place was a scene node (Old below, quadtreeworld.cpp's QuadTreeBuilder before the change): the same places, neighbours and
// boxes, and the same tiles in the same order for every eye. Built and run by server/test/landtree3640.test.ts.
#include <components/terrain/quadtreenode.hpp>
#include <components/terrain/viewdata.hpp>

#include <cstdio>
#include <cstring>
#include <limits>
#include <unordered_map>

using namespace Terrain;

namespace
{
    struct Old
    {
        Old* mParent;
        ChildDirection mDirection;
        float mSize;
        osg::Vec2f mCenter;
        osg::BoundingBox mBox;
        std::vector<Old*> mChildren;
        Old* mNeighbours[4] = {};
    };

    struct OldBuilder
    {
        const QuadTree::Land& mLand;
        void addChildren(Old* parent)
        {
            float halfSize = parent->mSize / 2.f;
            osg::BoundingBox boundingBox;
            for (unsigned int i = 0; i < 4; ++i)
            {
                Old* child = addChild(parent, static_cast<ChildDirection>(i), halfSize);
                boundingBox.expandBy(child->mBox);
                parent->mChildren.push_back(child);
            }
            if (!boundingBox.valid())
                parent->mChildren.clear();
            else
                parent->mBox = boundingBox;
        }
        Old* addChild(Old* parent, ChildDirection direction, float size)
        {
            float halfSize = size / 2.f;
            osg::Vec2f center;
            switch (direction)
            {
                case SW:
                    center = parent->mCenter + osg::Vec2f(-halfSize, -halfSize);
                    break;
                case SE:
                    center = parent->mCenter + osg::Vec2f(halfSize, -halfSize);
                    break;
                case NW:
                    center = parent->mCenter + osg::Vec2f(-halfSize, halfSize);
                    break;
                case NE:
                    center = parent->mCenter + osg::Vec2f(halfSize, halfSize);
                    break;
                default:
                    break;
            }
            Old* node = new Old{ parent, direction, size, center, {}, {} }; // nothing is freed: the test ends with the process
            if (center.x() - halfSize > mLand.mMaxX || center.x() + halfSize < mLand.mMinX
                || center.y() - halfSize > mLand.mMaxY || center.y() + halfSize < mLand.mMinY)
                return node;
            if (size == 1
                && !mLand.mHasData(static_cast<int>(center.x() - 0.5f), static_cast<int>(center.y() - 0.5f)))
                return node;
            if (size <= mLand.mMinSize)
            {
                constexpr float minZ = -std::numeric_limits<float>::max();
                constexpr float maxZ = std::numeric_limits<float>::max();
                const float world = mLand.mCellWorldSize;
                node->mBox = osg::BoundingBox(
                    osg::Vec3f((center.x() - halfSize) * world, (center.y() - halfSize) * world, minZ),
                    osg::Vec3f((center.x() + halfSize) * world, (center.y() + halfSize) * world, maxZ));
                return node;
            }
            addChildren(node);
            return node;
        }
    };

    Old* searchNeighbour(Old* node, Direction dir)
    {
        constexpr int reflect[4][4] = { { SW, SE, NW, NE }, { NE, NW, SE, SW }, { SW, SE, NW, NE }, { NE, NW, SE, SW } };
        constexpr bool adjacent[4][4]
            = { { true, true, false, false }, { false, true, false, true }, { false, false, true, true }, { true, false, true, false } };
        if (node->mDirection == Root)
            return nullptr;
        Old* next = adjacent[dir][node->mDirection] ? searchNeighbour(node->mParent, dir) : node->mParent;
        return next && !next->mChildren.empty() ? next->mChildren[reflect[dir][node->mDirection]] : nullptr;
    }

    void initNeighbours(Old* node)
    {
        for (int i = 0; i < 4; ++i)
            node->mNeighbours[i] = searchNeighbour(node, static_cast<Direction>(i));
        for (Old* child : node->mChildren)
            initNeighbours(child);
    }

    unsigned log2u(unsigned v)
    {
        unsigned r = 0;
        while (v >>= 1)
            ++r;
        return r;
    }

    // DefaultLodCallback's distance rule.
    struct Lod : LodCallback
    {
        float mFactor, mMinSize, mView, mCell;
        ReturnValue pick(float size, float dist) const
        {
            if (dist > mView)
                return StopTraversal;
            return log2u(static_cast<unsigned>(size / mMinSize))
                    <= log2u(static_cast<unsigned>(dist / (mCell * mMinSize * mFactor)))
                ? StopTraversalAndUse
                : Deeper;
        }
        ReturnValue isSufficientDetail(QuadTreeNode* node, float dist) override { return pick(node->getSize(), dist); }
    };

    void traverse(Old* node, const osg::Vec3f& eye, const Lod& lod, std::vector<Old*>& out)
    {
        if (!node->mBox.valid())
            return;
        const LodCallback::ReturnValue r = lod.pick(node->mSize, distance(node->mBox, eye));
        if (r == LodCallback::StopTraversal)
            return;
        if (r == LodCallback::Deeper && !node->mChildren.empty())
            for (Old* child : node->mChildren)
                traverse(child, eye, lod, out);
        else
            out.push_back(node);
    }

    std::unordered_map<const Old*, QuadTreeNode*> sTwin;
    std::size_t sPlaces;
    int sFailures;
    void fail(const char* what)
    {
        if (++sFailures <= 5)
            std::printf("FAIL %s\n", what);
    }

    void pair(Old* o, QuadTreeNode* n)
    {
        ++sPlaces;
        sTwin[o] = n;
        if (n->getSize() != o->mSize || n->getCenter().x() != o->mCenter.x() || n->getCenter().y() != o->mCenter.y()
            || n->getDirection() != o->mDirection)
            return fail("a place is not where it was");
        if (n->hasValidBounds() != o->mBox.valid() || std::memcmp(&n->getBoundingBox(), &o->mBox, sizeof(o->mBox)) != 0)
            fail("a box differs");
        if (n->getNumChildren() != o->mChildren.size())
            return fail("not as many children");
        for (unsigned i = 0; i < o->mChildren.size(); ++i)
            pair(o->mChildren[i], n->getChild(i));
    }

    unsigned sSeed = 3640;
    float rnd(float a, float b)
    {
        sSeed = sSeed * 1664525u + 1013904223u;
        return a + (b - a) * ((sSeed >> 8) / 16777216.f);
    }
}

int main()
{
    if (sizeof(QuadTreeNode) > 96)
        fail("a place takes more than 96 bytes");
    std::size_t places = 0, tiles = 0;
    // Islands of several shapes in lands whose sides are no power of two, a full land and an empty one; an eighth and half a cell.
    for (int world = 0; world < 10; ++world)
    {
        const float minX = world % 3 ? -18.f : -36.f, minY = world % 2 ? -23.f : -27.f;
        const float maxX = minX + 21 + 5 * world, maxY = minY + 41 - 4 * world;
        const float share = world == 0 ? 1.f : world == 9 ? 0.f : 0.1f * world;
        std::vector<char> land(200 * 200);
        for (char& c : land)
            c = rnd(0, 1) < share;
        QuadTree::Land l{ minX, maxX, minY, maxY, world % 4 == 3 ? 0.5f : 0.125f, world % 4 == 3 ? 4096.f : 8192.f, {} };
        l.mHasData = [&](int x, int y) { return land[(y + 100) * 200 + x + 100] != 0; };
        const osg::Vec2f center(minX + 32, minY + 32);

        Old root{ nullptr, Root, 64, center, {}, {} };
        OldBuilder{ l }.addChildren(&root);
        initNeighbours(&root);
        QuadTree tree(64, center, l);

        sTwin.clear();
        sPlaces = 0;
        pair(&root, &tree.getRoot());
        if (sPlaces != tree.getNumNodes())
            fail("places are kept that nobody reaches");
        places += sPlaces;
        const auto twin = [&](Old* o) { return o ? sTwin.at(o) : nullptr; };
        for (const auto& [o, n] : sTwin)
        {
            if (n->getParent() != twin(o->mParent))
                fail("another parent");
            for (int d = 0; d < 4; ++d)
                if (n->getNeighbour(static_cast<Direction>(d)) != twin(o->mNeighbours[d]))
                    fail("another neighbour: a seam could open");
        }
        for (int e = 0; e < 200; ++e)
        {
            Lod lod;
            lod.mFactor = rnd(0.5f, 2.f);
            lod.mMinSize = l.mMinSize;
            lod.mView = rnd(4000.f, 120000.f);
            lod.mCell = l.mCellWorldSize;
            const osg::Vec3f eye(rnd(minX - 3, maxX + 3) * lod.mCell, rnd(minY - 3, maxY + 3) * lod.mCell, rnd(-500, 9000));
            std::vector<Old*> was;
            traverse(&root, eye, lod, was);
            ViewData now;
            tree.getRoot().traverseNodes(&now, eye, &lod);
            bool same = now.getNumEntries() == was.size();
            for (std::size_t i = 0; same && i < was.size(); ++i)
                same = now.getEntry(static_cast<unsigned>(i)).mNode == twin(was[i]);
            if (!same)
                fail("other tiles, or in another order");
            tiles += was.size();
        }
    }
    std::printf("%zu places of %zu bytes, %zu tiles, %d failure(s)\n", places, sizeof(QuadTreeNode), tiles, sFailures);
    return sFailures != 0 || places < 100000 || tiles < 20000;
}
