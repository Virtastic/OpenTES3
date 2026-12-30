#ifndef OPENMW_COMPONENTS_TERRAIN_QUADTREENODE_H
#define OPENMW_COMPONENTS_TERRAIN_QUADTREENODE_H

#include <array>
#include <cstddef>
#include <deque>
#include <functional>

#include <osg/BoundingBox>
#include <osg/Referenced>
#include <osg/Vec2f>
#include <osg/Vec3f>

#include "defs.hpp"

namespace Terrain
{

    enum ChildDirection
    {
        NW = 0,
        NE = 1,
        SW = 2,
        SE = 3,
        Root
    };

    class QuadTreeNode;
    class LodCallback : public osg::Referenced
    {
    public:
        virtual ~LodCallback() {}

        enum ReturnValue
        {
            Deeper,
            StopTraversal,
            StopTraversalAndUse
        };
        virtual ReturnValue isSufficientDetail(QuadTreeNode* node, float dist) = 0;
    };

    class ViewData;

    float distance(const osg::BoundingBox&, const osg::Vec3f& v);

    /// OT3-3640: a plain record, not a scene node: the tree of Vvardenfell and Solstheim has about 131,600 of them, and as
    /// osg::Group each took over 300 bytes. Nothing draws or visits one; only RootNode (quadtreeworld.cpp) is in the scene.
    /// Lives in a QuadTree and stays where it is.
    class QuadTreeNode
    {
    public:
        QuadTreeNode() = default;
        QuadTreeNode(QuadTreeNode* parent, ChildDirection dir, float size, const osg::Vec2f& center);

        QuadTreeNode* getParent() { return mParent; }
        QuadTreeNode* getChild(unsigned int i) { return mChildren + i; }
        /// Four or none.
        unsigned int getNumChildren() const { return mChildren ? 4 : 0; }
        void setChildren(QuadTreeNode* firstOfFour) { mChildren = firstOfFour; }

        float distance(const osg::Vec3f& v) const;

        /// Returns our direction relative to the parent node, or Root if we are the root node.
        ChildDirection getDirection() { return mDirection; }

        /// Get neighbour node in this direction
        QuadTreeNode* getNeighbour(Direction dir);

        /// Initialize neighbours - do this after the quadtree is built
        void initNeighbours();

        void setBoundingBox(const osg::BoundingBox& boundingBox);
        const osg::BoundingBox& getBoundingBox() const;
        bool hasValidBounds() const { return mBoundingBox.valid(); }

        /// size in cell coordinates
        float getSize() const;

        /// center in cell coordinates
        const osg::Vec2f& getCenter() const;

        /// Traverse nodes according to LOD selection.
        void traverseNodes(ViewData* vd, const osg::Vec3f& viewPoint, LodCallback* lodCallback);

    private:
        QuadTreeNode* mParent = nullptr;
        QuadTreeNode* mChildren = nullptr;
        QuadTreeNode* mNeighbours[4] = {};
        osg::BoundingBox mBoundingBox;
        osg::Vec2f mCenter;
        float mSize = 0.f;
        ChildDirection mDirection = Root;
    };

    /// The whole tree, down to mMinSize wherever there is land.
    class QuadTree
    {
    public:
        struct Land
        {
            // in cells
            float mMinX = 0.f, mMaxX = 0.f, mMinY = 0.f, mMaxY = 0.f;
            float mMinSize = 1.f;
            float mCellWorldSize = 1.f;
            std::function<bool(int x, int y)> mHasData;
        };

        QuadTree(float size, const osg::Vec2f& center, const Land& land);
        QuadTree(const QuadTree&) = delete;
        QuadTree& operator=(const QuadTree&) = delete;

        QuadTreeNode& getRoot() { return mRoot; }
        std::size_t getNumNodes() const { return 1 + 4 * mFours.size(); }

    private:
        void addChildren(QuadTreeNode& parent, const Land& land);
        void fill(QuadTreeNode& node, const Land& land);

        QuadTreeNode mRoot;
        // The children of one node stand side by side. A deque: what is in it does not move when it grows.
        std::deque<std::array<QuadTreeNode, 4>> mFours;
    };

}

#endif
