#include "quadtreenode.hpp"

#include <cassert>
#include <limits>

#include "defs.hpp"
#include "viewdata.hpp"

namespace Terrain
{

    float distance(const osg::BoundingBox& box, const osg::Vec3f& v)
    {
        if (box.contains(v))
            return 0;
        else
        {
            osg::Vec3f maxDist(0, 0, 0);
            if (v.x() < box.xMin())
                maxDist.x() = box.xMin() - v.x();
            else if (v.x() > box.xMax())
                maxDist.x() = v.x() - box.xMax();
            if (v.y() < box.yMin())
                maxDist.y() = box.yMin() - v.y();
            else if (v.y() > box.yMax())
                maxDist.y() = v.y() - box.yMax();
            if (v.z() < box.zMin())
                maxDist.z() = box.zMin() - v.z();
            else if (v.z() > box.zMax())
                maxDist.z() = v.z() - box.zMax();
            return maxDist.length();
        }
    }

    ChildDirection reflect(ChildDirection dir, Direction dir2)
    {
        assert(dir != Root);
        const int lookupTable[4][4] = {
            // NW  NE  SW  SE
            { SW, SE, NW, NE }, // N
            { NE, NW, SE, SW }, // E
            { SW, SE, NW, NE }, // S
            { NE, NW, SE, SW } // W
        };
        return (ChildDirection)lookupTable[dir2][dir];
    }

    bool adjacent(ChildDirection dir, Direction dir2)
    {
        assert(dir != Root);
        const bool lookupTable[4][4] = {
            // NW    NE    SW     SE
            { true, true, false, false }, // N
            { false, true, false, true }, // E
            { false, false, true, true }, // S
            { true, false, true, false } // W
        };
        return lookupTable[dir2][dir];
    }

    QuadTreeNode* searchNeighbour(QuadTreeNode* currentNode, Direction dir)
    {
        if (currentNode->getDirection() == Root)
            return nullptr; // Arrived at root node, the root node does not have neighbours

        QuadTreeNode* nextNode;
        if (adjacent(currentNode->getDirection(), dir))
            nextNode = searchNeighbour(currentNode->getParent(), dir);
        else
            nextNode = currentNode->getParent();

        if (nextNode && nextNode->getNumChildren())
            return nextNode->getChild(reflect(currentNode->getDirection(), dir));
        else
            return nullptr;
    }

    QuadTreeNode::QuadTreeNode(QuadTreeNode* parent, ChildDirection direction, float size, const osg::Vec2f& center)
        : mParent(parent)
        , mCenter(center)
        , mSize(size)
        , mDirection(direction)
    {
    }

    QuadTree::QuadTree(float size, const osg::Vec2f& center, const Land& land)
        : mRoot(nullptr, Root, size, center)
    {
        addChildren(mRoot, land);
        mRoot.initNeighbours();
    }

    void QuadTree::addChildren(QuadTreeNode& parent, const Land& land)
    {
        const float size = parent.getSize() / 2.f;
        const float half = size / 2.f;
        const osg::Vec2f& c = parent.getCenter();
        std::array<QuadTreeNode, 4>& four = mFours.emplace_back();
        four[NW] = QuadTreeNode(&parent, NW, size, c + osg::Vec2f(-half, half));
        four[NE] = QuadTreeNode(&parent, NE, size, c + osg::Vec2f(half, half));
        four[SW] = QuadTreeNode(&parent, SW, size, c + osg::Vec2f(-half, -half));
        four[SE] = QuadTreeNode(&parent, SE, size, c + osg::Vec2f(half, -half));

        osg::BoundingBox boundingBox;
        for (QuadTreeNode& child : four)
        {
            fill(child, land);
            boundingBox.expandBy(child.getBoundingBox());
        }

        if (boundingBox.valid())
        {
            parent.setChildren(four.data());
            parent.setBoundingBox(boundingBox);
        }
        else // no land in any of the four, so none of them has kept children, and they are the last ones here
            mFours.pop_back();
    }

    void QuadTree::fill(QuadTreeNode& node, const Land& land)
    {
        const float size = node.getSize();
        const float half = size / 2.f;
        const osg::Vec2f& center = node.getCenter();

        // Out of bounds of the actual terrain - this will happen because
        // we rounded the size up to the next power of two
        if (center.x() - half > land.mMaxX || center.x() + half < land.mMinX || center.y() - half > land.mMaxY
            || center.y() + half < land.mMinY)
            return;

        // Do not add child nodes for default cells without data.
        // size = 1 means that the single shape covers the whole cell.
        if (size == 1 && !land.mHasData(static_cast<int>(center.x() - 0.5f), static_cast<int>(center.y() - 0.5f)))
            return;

        if (size > land.mMinSize)
        {
            addChildren(node, land);
            return;
        }

        // We arrived at a leaf.
        // Since the tree is used for LOD level selection instead of culling, we do not need to load the actual
        // height data here.
        constexpr float maxZ = std::numeric_limits<float>::max();
        const float cell = land.mCellWorldSize;
        node.setBoundingBox(
            osg::BoundingBox(osg::Vec3f((center.x() - half) * cell, (center.y() - half) * cell, -maxZ),
                osg::Vec3f((center.x() + half) * cell, (center.y() + half) * cell, maxZ)));
    }

    QuadTreeNode* QuadTreeNode::getNeighbour(Direction dir)
    {
        return mNeighbours[dir];
    }

    float QuadTreeNode::distance(const osg::Vec3f& v) const
    {
        const osg::BoundingBox& box = getBoundingBox();
        return Terrain::distance(box, v);
    }

    void QuadTreeNode::initNeighbours()
    {
        for (int i = 0; i < 4; ++i)
            mNeighbours[i] = searchNeighbour(this, (Direction)i);

        for (unsigned int i = 0; i < getNumChildren(); ++i)
            getChild(i)->initNeighbours();
    }

    void QuadTreeNode::traverseNodes(ViewData* vd, const osg::Vec3f& viewPoint, LodCallback* lodCallback)
    {
        if (!hasValidBounds())
            return;
        LodCallback::ReturnValue lodResult = lodCallback->isSufficientDetail(this, distance(viewPoint));
        if (lodResult == LodCallback::StopTraversal)
            return;
        else if (lodResult == LodCallback::Deeper && getNumChildren())
        {
            for (unsigned int i = 0; i < getNumChildren(); ++i)
                getChild(i)->traverseNodes(vd, viewPoint, lodCallback);
        }
        else
            vd->add(this);
    }

    void QuadTreeNode::setBoundingBox(const osg::BoundingBox& boundingBox)
    {
        mBoundingBox = boundingBox;
    }

    const osg::BoundingBox& QuadTreeNode::getBoundingBox() const
    {
        return mBoundingBox;
    }

    float QuadTreeNode::getSize() const
    {
        return mSize;
    }

    const osg::Vec2f& QuadTreeNode::getCenter() const
    {
        return mCenter;
    }

}
