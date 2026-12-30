#include "quadtreeworld.hpp"

#include <osg/Group>
#include <osg/Material>
#include <osg/PolygonMode>
#include <osg/ShapeDrawable>
#include <osgUtil/CullVisitor>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <functional>
#include <limits>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

#include <components/debug/debuglog.hpp>
#include <components/esm/util.hpp>
#include <components/loadinglistener/reporter.hpp>
#include <components/misc/constants.hpp>
#include <components/misc/mathutil.hpp>
#include <components/misc/notanumber.hpp>
#include <components/resource/resourcesystem.hpp>
#include <components/sceneutil/positionattitudetransform.hpp>
#include <components/sceneutil/wgen.hpp>

#include "chunkmanager.hpp"
#include "compositemaprenderer.hpp"
#include "heightcull.hpp"
#include "preloadsteps.hpp"
#include "quadtreenode.hpp"
#include "storage.hpp"
#include "terraindrawable.hpp"
#include "viewdata.hpp"

namespace
{
#ifdef __EMSCRIPTEN__
    // OT3-978: WHAT THE TERRAIN VIEW REACHES, for the harness (globalThis.__omwTerrainStats). On this
    // build every chunk (land and paged objects) is built synchronously inside the cull that first
    // needs it (the WorkQueue runs inline), so nothing is ever "pending": a far shore that is not
    // drawn is either outside the live view distance (the OT3-212 controller lowers it) or a chunk
    // built empty. The quadtree covers everything within the view distance by construction, so the
    // view distance the terrain actually uses is the reach. Published once per rebuilt view, never
    // per frame: the rebuilds so far, the chunk builds and the milliseconds they took (all views),
    // and for the last rebuilt view its view distance (world units, the camera's distance over
    // cos(fov/2)) and its number of chunks.
    struct WebTerrainStats
    {
        double mRebuilds = 0;
        double mBuilds = 0;
        double mBuildMs = 0;
    };
    WebTerrainStats sWebTerrainStats;
#endif

    unsigned int Log2(unsigned int n)
    {
        unsigned int targetlevel = 0;
        while (n >>= 1)
            ++targetlevel;
        return targetlevel;
    }

}

namespace Terrain
{

    class DefaultLodCallback : public LodCallback
    {
    public:
        DefaultLodCallback(float factor, float minSize, float viewDistance, const osg::Vec4i& grid, int cellSizeInUnits,
            float distanceModifier = 0.f)
            : mFactor(factor)
            , mMinSize(minSize)
            , mViewDistance(viewDistance)
            , mActiveGrid(grid)
            , mDistanceModifier(distanceModifier)
            , mCellSizeInUnits(cellSizeInUnits)
        {
        }

        ReturnValue isSufficientDetail(QuadTreeNode* node, float dist) override
        {
            const osg::Vec2f& center = node->getCenter();
            bool activeGrid = (center.x() > mActiveGrid.x() && center.y() > mActiveGrid.y()
                && center.x() < mActiveGrid.z() && center.y() < mActiveGrid.w());

            if (node->getSize() > 1)
            {
                float halfSize = node->getSize() / 2;
                osg::Vec4i nodeBounds(static_cast<int>(center.x() - halfSize), static_cast<int>(center.y() - halfSize),
                    static_cast<int>(center.x() + halfSize), static_cast<int>(center.y() + halfSize));
                bool intersects = (std::max(nodeBounds.x(), mActiveGrid.x()) < std::min(nodeBounds.z(), mActiveGrid.z())
                    && std::max(nodeBounds.y(), mActiveGrid.y()) < std::min(nodeBounds.w(), mActiveGrid.w()));
                // to prevent making chunks who will cross the activegrid border
                if (intersects)
                    return Deeper;
            }
            dist = std::max(0.f, dist + mDistanceModifier);
            if (dist > mViewDistance && !activeGrid) // for Scene<->ObjectPaging sync the activegrid must remain loaded
                return StopTraversal;
            return getNativeLodLevel(node, mMinSize)
                    <= convertDistanceToLodLevel(dist, mMinSize, mFactor, mCellSizeInUnits)
                ? StopTraversalAndUse
                : Deeper;
        }
        static unsigned int getNativeLodLevel(const QuadTreeNode* node, float minSize)
        {
            return Log2(static_cast<unsigned int>(node->getSize() / minSize));
        }
        static unsigned int convertDistanceToLodLevel(float dist, float minSize, float factor, int cellSize)
        {
            return Log2(static_cast<unsigned int>(dist / (cellSize * minSize * factor)));
        }

    private:
        float mFactor;
        float mMinSize;
        float mViewDistance;
        osg::Vec4i mActiveGrid;
        float mDistanceModifier;
        int mCellSizeInUnits;
    };

    /// The terrain's place in the scene, and the tree that picks its detail.
    class RootNode : public osg::Group
    {
    public:
        RootNode(QuadTreeWorld& world, float size, const osg::Vec2f& center, const QuadTree::Land& land)
            : mWorld(world)
            , mTree(size, center, land)
        {
        }

        QuadTree& getTree() { return mTree; }

        void accept(osg::NodeVisitor& nv) override
        {
            if (!nv.validNodeMask(*this))
                return;
            nv.pushOntoNodePath(this);
            mWorld.accept(nv);
            nv.popFromNodePath();
        }

    private:
        QuadTreeWorld& mWorld;
        QuadTree mTree;
    };

    class DebugChunkManager : public QuadTreeWorld::ChunkManager
    {
    public:
        DebugChunkManager(
            Resource::SceneManager* sceneManager, Storage* storage, unsigned int nodeMask, ESM::RefId worldspace)
            : QuadTreeWorld::ChunkManager(worldspace)
            , mSceneManager(sceneManager)
            , mStorage(storage)
            , mNodeMask(nodeMask)
        {
        }
        osg::ref_ptr<osg::Node> getChunk(float size, const osg::Vec2f& chunkCenter, unsigned char /*lod*/,
            unsigned int lodFlags, bool activeGrid, const osg::Vec3f& viewPoint, bool compile)
        {
            osg::Vec3f center = { chunkCenter.x(), chunkCenter.y(), 0 };
            auto chunkBorder = CellBorder::createBorderGeometry(center.x() - size / 2.f, center.y() - size / 2.f, size,
                mStorage, mSceneManager, mNodeMask, mWorldspace, 5.f, { 1, 0, 0, 0 });
            osg::ref_ptr<SceneUtil::PositionAttitudeTransform> pat = new SceneUtil::PositionAttitudeTransform;
            pat->setPosition(-center * static_cast<float>(ESM::getCellSize(mWorldspace)));
            pat->addChild(chunkBorder);
            return pat;
        }
        unsigned int getNodeMask() { return mNodeMask; }

    private:
        Resource::SceneManager* mSceneManager;
        Storage* mStorage;
        unsigned int mNodeMask;
    };

    QuadTreeWorld::QuadTreeWorld(osg::Group* parent, osg::Group* compileRoot, Resource::ResourceSystem* resourceSystem,
        Storage* storage, unsigned int nodeMask, unsigned int preCompileMask, unsigned int borderMask,
        int compMapResolution, float compMapLevel, float lodFactor, int vertexLodMod, float maxCompGeometrySize,
        bool debugChunks, ESM::RefId worldspace, double expiryDelay)
        : TerrainGrid(
            parent, compileRoot, resourceSystem, storage, nodeMask, worldspace, expiryDelay, preCompileMask, borderMask)
        , mViewDataMap(new ViewDataMap)
        , mQuadTreeBuilt(false)
        , mLodFactor(lodFactor)
        , mVertexLodMod(vertexLodMod)
        , mViewDistance(std::numeric_limits<float>::max())
        , mMinSize(ESM::isEsm4Ext(worldspace) ? 1 / 2.f : 1 / 8.f)
        , mDebugTerrainChunks(debugChunks)
    {
        mChunkManager->setCompositeMapSize(compMapResolution);
        mChunkManager->setCompositeMapLevel(
            ESM::isEsm4Ext(worldspace) ? compMapLevel * 2 /*because cells are twice smaller*/ : compMapLevel);
        mChunkManager->setMaxCompositeGeometrySize(maxCompGeometrySize);
        mChunkManagers.push_back(mChunkManager.get());

        if (mDebugTerrainChunks)
        {
            mDebugChunkManager = std::make_unique<DebugChunkManager>(
                mResourceSystem->getSceneManager(), mStorage, borderMask, mWorldspace);
            addChunkManager(mDebugChunkManager.get());
        }
    }

    QuadTreeWorld::~QuadTreeWorld() {}

    /// get the level of vertex detail to render this node at, expressed relative to the native resolution of the vertex
    /// data set, NOT relative to mMinSize as is the case with node LODs.
    unsigned int getVertexLod(QuadTreeNode* node, int vertexLodMod)
    {
        unsigned int vertexLod = DefaultLodCallback::getNativeLodLevel(node, 1);
        if (vertexLodMod > 0)
        {
            vertexLod = static_cast<unsigned int>(std::max(0, static_cast<int>(vertexLod) - vertexLodMod));
        }
        else if (vertexLodMod < 0)
        {
            float size = node->getSize();
            // Stop to simplify at this level since with size = 1 the node already covers the whole cell and has
            // getCellVertices() vertices.
            while (size < 1)
            {
                size *= 2;
                vertexLodMod = std::min(0, vertexLodMod + 1);
            }
            vertexLod += std::abs(vertexLodMod);
        }
        return vertexLod;
    }

    /// get the flags to use for stitching in the index buffer so that chunks of different LOD connect seamlessly
    unsigned int getLodFlags(QuadTreeNode* node, unsigned int ourVertexLod, int vertexLodMod, const ViewData* vd)
    {
        unsigned int lodFlags = 0;
        for (unsigned int i = 0; i < 4; ++i)
        {
            QuadTreeNode* neighbour = node->getNeighbour(static_cast<Direction>(i));

            // If the neighbour isn't currently rendering itself,
            // go up until we find one. NOTE: We don't need to go down,
            // because in that case neighbour's detail would be higher than
            // our detail and the neighbour would handle stitching by itself.
            while (neighbour && !vd->contains(neighbour))
                neighbour = neighbour->getParent();
            unsigned int lod = 0;
            if (neighbour)
                lod = getVertexLod(neighbour, vertexLodMod);

            if (lod <= ourVertexLod) // We only need to worry about neighbours less detailed than we are -
                lod = 0; // neighbours with more detail will do the stitching themselves
            // Use 4 bits for each LOD delta
            if (lod > 0)
            {
                lodFlags |= (lod - ourVertexLod) << (4 * i);
            }
        }
        // Use the remaining bits for our vertex LOD
        lodFlags |= (ourVertexLod << (4 * 4));
        return lodFlags;
    }

    void QuadTreeWorld::loadRenderingNode(
        ViewDataEntry& entry, ViewData* vd, float cellWorldSize, const osg::Vec4i& gridbounds, bool compile)
    {
        if (!vd->hasChanged() && entry.mRenderingNode)
            return;

        if (vd->hasChanged())
        {
            vd->buildNodeIndex();

            unsigned int ourVertexLod = getVertexLod(entry.mNode, mVertexLodMod);
            // have to recompute the lodFlags in case a neighbour has changed LOD.
            unsigned int lodFlags = getLodFlags(entry.mNode, ourVertexLod, mVertexLodMod, vd);
            if (lodFlags != entry.mLodFlags)
            {
                entry.mRenderingNode = nullptr;
                entry.mLodFlags = lodFlags;
            }
        }

        if (!entry.mRenderingNode)
        {
#ifdef __EMSCRIPTEN__
            const auto buildStart = std::chrono::steady_clock::now();
#endif
            osg::ref_ptr<SceneUtil::PositionAttitudeTransform> pat = new SceneUtil::PositionAttitudeTransform;
            pat->setPosition(osg::Vec3f(
                entry.mNode->getCenter().x() * cellWorldSize, entry.mNode->getCenter().y() * cellWorldSize, 0.f));

            const osg::Vec2f& center = entry.mNode->getCenter();
            bool activeGrid = (center.x() > gridbounds.x() && center.y() > gridbounds.y() && center.x() < gridbounds.z()
                && center.y() < gridbounds.w());

            for (QuadTreeWorld::ChunkManager* m : mChunkManagers)
            {
                osg::ref_ptr<osg::Node> n = m->getChunk(entry.mNode->getSize(), entry.mNode->getCenter(),
                    static_cast<unsigned char>(DefaultLodCallback::getNativeLodLevel(entry.mNode, mMinSize)),
                    entry.mLodFlags, activeGrid, vd->getViewPoint(), compile);
                if (n)
                    pat->addChild(n);
            }
            entry.mRenderingNode = pat;
#ifdef __EMSCRIPTEN__
            sWebTerrainStats.mBuilds += 1;
            sWebTerrainStats.mBuildMs
                += std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - buildStart).count();
#endif
        }
    }

    namespace
    {
        osg::ref_ptr<osg::StateSet> makeStateSet()
        {
            osg::ref_ptr<osg::StateSet> stateSet = new osg::StateSet;
            stateSet->setMode(GL_CULL_FACE, osg::StateAttribute::OFF);
            stateSet->setMode(GL_DEPTH_TEST, osg::StateAttribute::OFF);
            stateSet->setAttributeAndModes(
                new osg::PolygonMode(osg::PolygonMode::FRONT_AND_BACK, osg::PolygonMode::LINE),
                osg::StateAttribute::ON);
            osg::ref_ptr<osg::Material> material = new osg::Material;
            material->setEmission(osg::Material::FRONT_AND_BACK, osg::Vec4f(0, 0, 1, 1));
            material->setDiffuse(osg::Material::FRONT_AND_BACK, osg::Vec4f(0, 0, 0, 1));
            material->setAmbient(osg::Material::FRONT_AND_BACK, osg::Vec4f(0, 0, 0, 1));
            stateSet->setAttributeAndModes(material, osg::StateAttribute::ON);
            stateSet->setRenderBinDetails(100, "RenderBin");
            return stateSet;
        }

        void updateWaterCullingView(
            HeightCullCallback* callback, ViewData* vd, osgUtil::CullVisitor* cv, float cellworldsize, bool outofworld,
            const std::function<bool(const osg::Polytope::PlaneList&, float)>& waterWithoutLand)
        {
            if (!(cv->getTraversalMask() & callback->getCullMask()))
                return;
            const unsigned int frame = cv->getFrameStamp()->getFrameNumber();
            float lowZ = std::numeric_limits<float>::max();
            float highZ = callback->getHighZ();
            if (cv->getEyePoint().z() <= highZ || outofworld)
            {
                callback->setLowZ(-std::numeric_limits<float>::max());
                callback->getSight().say(frame, true);
                return;
            }
            cv->pushCurrentMask();
            static bool debug = getenv("OPENMW_WATER_CULLING_DEBUG") != nullptr;
            const osg::Polytope::PlaneList& planes = cv->getCurrentCullingSet().getFrustum().getPlaneList();
            bool seen = highZ > -1.f; // the boxes are made for the level -1 (ChunkManager): higher water reaches further
            for (unsigned int i = 0; i < vd->getNumEntries(); ++i)
            {
                ViewDataEntry& entry = vd->getEntry(i);
                osg::BoundingBox bb = static_cast<TerrainDrawable*>(entry.mRenderingNode->asGroup()->getChild(0))
                                          ->getWaterBoundingBox();
                if (!bb.valid())
                    continue;
                osg::Vec3f ofs(
                    entry.mNode->getCenter().x() * cellworldsize, entry.mNode->getCenter().y() * cellworldsize, 0.f);
                bb._min += ofs;
                bb._max += ofs;
                bb._min.z() = highZ;
                bb._max.z() = highZ;
                // before the loose test, or the slack of this one would be lost
                seen = seen || WaterCull::rectangleInView(planes, bb.xMin(), bb.yMin(), bb.xMax(), bb.yMax(), highZ);
                if (cv->isCulled(bb))
                    continue;
                lowZ = bb._min.z();

                if (!debug)
                {
                    if (seen)
                        break;
                    continue;
                }
                osg::Box* b = new osg::Box;
                b->set(bb.center(), bb._max - bb.center());
                osg::ShapeDrawable* drw = new osg::ShapeDrawable(b);
                static const osg::ref_ptr<osg::StateSet> stateset = makeStateSet();
                drw->setStateSet(stateset);
                drw->accept(*cv);
            }
            callback->setLowZ(lowZ);
            callback->getSight().say(frame, seen || waterWithoutLand(planes, highZ));
            cv->popCurrentMask();
        }
    }

    void QuadTreeWorld::accept(osg::NodeVisitor& nv)
    {
        bool isCullVisitor = nv.getVisitorType() == osg::NodeVisitor::CULL_VISITOR;
        if (!isCullVisitor && nv.getVisitorType() != osg::NodeVisitor::INTERSECTION_VISITOR)
            return;

        osg::Object* viewer = isCullVisitor ? static_cast<osgUtil::CullVisitor*>(&nv)->getCurrentCamera() : nullptr;
        bool needsUpdate = true;
        osg::Vec3f viewPoint = viewer ? nv.getViewPoint() : nv.getEyePoint();
        ViewData* vd = mViewDataMap->getViewData(viewer, viewPoint, mActiveGrid, needsUpdate);
        if (needsUpdate)
        {
            vd->reset();
            DefaultLodCallback lodCallback(
                mLodFactor, mMinSize, mViewDistance, mActiveGrid, ESM::getCellSize(mWorldspace));
            mRootNode->getTree().getRoot().traverseNodes(vd, viewPoint, &lodCallback);
        }

        const float cellWorldSize = static_cast<float>(ESM::getCellSize(mWorldspace));

        if (auto* wgen = SceneUtil::WGen::hooks(); wgen && isCullVisitor)
        {
            auto& cv = static_cast<osgUtil::CullVisitor&>(nv);
            if (const bool sun = wgen->sunWalks(); sun || cv.getCurrentCamera()->getName() == Constants::SceneCamera)
            {
                static std::vector<osg::Node*> chunks; // the cull runs on the main thread
                static std::vector<osg::Group*> grounds;
                chunks.clear();
                grounds.clear();
                for (unsigned int i = 0; i < vd->getNumEntries(); ++i)
                {
                    ViewDataEntry& entry = vd->getEntry(i);
                    loadRenderingNode(entry, vd, cellWorldSize, mActiveGrid, false);
                    osg::Group* place = entry.mRenderingNode->asGroup();
                    grounds.push_back(place);
                    for (unsigned int k = 1; k < place->getNumChildren(); ++k) // the first is the ground
                        chunks.push_back(place->getChild(k));
                }
                sun ? wgen->sunChunks(chunks) : wgen->groundInView(cv, grounds); // OT3-2576: one of the main view's shadow maps
                if (!sun)
                    wgen->chunksInView(cv, chunks);
            }
        }

        for (unsigned int i = 0; i < vd->getNumEntries(); ++i)
        {
            ViewDataEntry& entry = vd->getEntry(i);
            loadRenderingNode(entry, vd, cellWorldSize, mActiveGrid, false);
            entry.mRenderingNode->accept(nv);
        }

#ifdef __EMSCRIPTEN__
        if (needsUpdate && isCullVisitor)
        {
            sWebTerrainStats.mRebuilds += 1;
            EM_ASM(
                {
                    var s = {};
                    s.rebuilds = $0;
                    s.builds = $1;
                    s.buildMs = Math.round($2);
                    s.viewDistance = Math.round($3);
                    s.entries = $4;
                    s.at = Math.round(performance.now());
                    globalThis.__omwTerrainStats = s;
                },
                sWebTerrainStats.mRebuilds, sWebTerrainStats.mBuilds, sWebTerrainStats.mBuildMs,
                static_cast<double>(std::min(mViewDistance, 1e9f)), static_cast<double>(vd->getNumEntries()));
        }
#endif

        if (mHeightCullCallback && isCullVisitor)
            updateWaterCullingView(mHeightCullCallback, vd, static_cast<osgUtil::CullVisitor*>(&nv),
                mStorage->getCellWorldSize(mWorldspace), !isGridEmpty(),
                [&](const osg::Polytope::PlaneList& planes, float height) {
                    return waterWithoutLandInView(planes, nv.getEyePoint(), height);
                });

        vd->resetChanged();

        double referenceTime = nv.getFrameStamp() ? nv.getFrameStamp()->getReferenceTime() : 0.0;
        if (referenceTime != 0.0)
        {
            vd->setLastUsageTimeStamp(referenceTime);
            mViewDataMap->clearUnusedViews(referenceTime);
        }
    }

    bool QuadTreeWorld::waterWithoutLandInView(
        const std::vector<osg::Plane>& planes, const osg::Vec3f& eye, float height)
    {
        // The sea goes on where no land is drawn: past the edge of the world and in cells without any.
        const float cellSize = mStorage->getCellWorldSize(mWorldspace);
        const float cellX = std::floor(eye.x() / cellSize);
        const float cellY = std::floor(eye.y() / cellSize);
        const float reach = std::ceil(mViewDistance / cellSize) + 1.f;
        if (!(reach <= 16.f) || !(std::abs(cellX) < 1e6f) || !(std::abs(cellY) < 1e6f))
            return true; // too many to ask, or not a number: draw
        const osg::Vec3i around(static_cast<int>(cellX), static_cast<int>(cellY), static_cast<int>(reach));
        if (!mCellsWithoutLandKnown || around != mCellsWithoutLandAround)
        {
            mCellsWithoutLand.clear();
            for (int x = around.x() - around.z(); x <= around.x() + around.z(); ++x)
                for (int y = around.y() - around.z(); y <= around.y() + around.z(); ++y)
                    if (!mStorage->hasData(ESM::ExteriorCellLocation(x, y, mWorldspace)))
                        mCellsWithoutLand.emplace_back(x, y);
            mCellsWithoutLandAround = around;
            mCellsWithoutLandKnown = true;
        }
        for (const osg::Vec2i& cell : mCellsWithoutLand)
            if (WaterCull::rectangleInView(planes, cell.x() * cellSize, cell.y() * cellSize, (cell.x() + 1) * cellSize,
                    (cell.y() + 1) * cellSize, height))
                return true;
        return false;
    }

    void QuadTreeWorld::ensureQuadTreeBuilt()
    {
        std::lock_guard<std::mutex> lock(mQuadTreeMutex);
        if (mQuadTreeBuilt)
            return;

        const auto start = std::chrono::steady_clock::now();
        QuadTree::Land land;
        mStorage->getBounds(land.mMinX, land.mMaxX, land.mMinY, land.mMaxY, mWorldspace);
        land.mMinSize = mMinSize;
        land.mCellWorldSize = mStorage->getCellWorldSize(mWorldspace);
        land.mHasData
            = [&](int x, int y) { return mStorage->hasData(ESM::ExteriorCellLocation(x, y, mWorldspace)); };

        const int origSizeX = static_cast<int>(land.mMaxX - land.mMinX);
        const int origSizeY = static_cast<int>(land.mMaxY - land.mMinY);

        // Dividing a quad tree only works well for powers of two, so round up to the nearest one
        const int size = Misc::nextPowerOfTwo(std::max(origSizeX, origSizeY));

        const osg::Vec2f center((land.mMinX + land.mMaxX) / 2.f + (size - origSizeX) / 2.f,
            (land.mMinY + land.mMaxY) / 2.f + (size - origSizeY) / 2.f);

        mRootNode = new RootNode(*this, static_cast<float>(size), center, land);
        mRootNode->setInitialBound(osg::BoundingSphere(
            osg::BoundingBox(osg::Vec3(land.mMinX * land.mCellWorldSize, land.mMinY * land.mCellWorldSize, 0),
                osg::Vec3(land.mMaxX * land.mCellWorldSize, land.mMaxY * land.mCellWorldSize, 0))));

        const std::size_t nodes = mRootNode->getTree().getNumNodes();
        Log(Debug::Info) << "[terrain] detail tree: " << nodes << " places, " << nodes * sizeof(QuadTreeNode) / 1024
                         << " KB, "
                         << std::chrono::duration_cast<std::chrono::microseconds>(
                                std::chrono::steady_clock::now() - start)
                                .count()
                / 1000.0
                         << " ms";
        mQuadTreeBuilt = true;
    }

    void QuadTreeWorld::enable(bool enabled)
    {
        if (enabled)
        {
            ensureQuadTreeBuilt();

            if (!mRootNode->getNumParents())
                mTerrainRoot->addChild(mRootNode);
        }
        else if (mRootNode)
            mTerrainRoot->removeChild(mRootNode);
    }

    View* QuadTreeWorld::createView()
    {
        return mViewDataMap->createIndependentView();
    }

    void QuadTreeWorld::preload(View* view, const osg::Vec3f& viewPoint, const osg::Vec4i& grid,
        std::atomic<bool>& abort, Loading::Reporter& reporter)
    {
        if (!Misc::usable3(viewPoint)) // finding 1398, see ViewDataMap::getViewData
            return;

        ensureQuadTreeBuilt();
        const float cellWorldSize = mStorage->getCellWorldSize(mWorldspace);

        ViewData* vd = static_cast<ViewData*>(view);
        vd->setViewPoint(viewPoint);
        vd->setActiveGrid(grid);

        DefaultLodCallback lodCallback(mLodFactor, mMinSize, mViewDistance, grid, static_cast<int>(cellWorldSize));
        mRootNode->getTree().getRoot().traverseNodes(vd, viewPoint, &lodCallback);

        reporter.addTotal(vd->getNumEntries());

        for (unsigned int i = 0, n = vd->getNumEntries(); i < n && !abort; ++i)
        {
            ViewDataEntry& entry = vd->getEntry(i);
            loadRenderingNode(entry, vd, cellWorldSize, grid, true);
            reporter.addProgress(1);
        }
    }

    bool QuadTreeWorld::preloadSome(View* view, const osg::Vec3f& viewPoint, const osg::Vec4i& grid,
        PreloadSteps& steps, double ms, Loading::Reporter& reporter)
    {
        if (!Misc::usable3(viewPoint)) // finding 1398, as above
            return true;

        ensureQuadTreeBuilt();
        const float cellWorldSize = mStorage->getCellWorldSize(mWorldspace);

        ViewData* vd = static_cast<ViewData*>(view);
        if (!steps.begun())
        {
            vd->setViewPoint(viewPoint);
            vd->setActiveGrid(grid);
            DefaultLodCallback lodCallback(mLodFactor, mMinSize, mViewDistance, grid, static_cast<int>(cellWorldSize));
            mRootNode->getTree().getRoot().traverseNodes(vd, viewPoint, &lodCallback);
            reporter.addTotal(vd->getNumEntries());
        }

        return steps.run(vd->getNumEntries(), ms, [&](std::size_t i) {
            loadRenderingNode(vd->getEntry(static_cast<unsigned int>(i)), vd, cellWorldSize, grid, true);
            reporter.addProgress(1);
        });
    }

    void QuadTreeWorld::reportStats(unsigned int frameNumber, osg::Stats* stats)
    {
        if (mCompositeMapRenderer)
            stats->setAttribute(
                frameNumber, "Composite", static_cast<double>(mCompositeMapRenderer->getCompileSetSize()));
    }

    void QuadTreeWorld::loadCell(int x, int y)
    {
        // fallback behavior only for undefined cells (every other is already handled in quadtree)
        float dummy;
        if (mChunkManager && !mStorage->getMinMaxHeights(1, osg::Vec2f(x + 0.5f, y + 0.5f), mWorldspace, dummy, dummy))
            TerrainGrid::loadCell(x, y);
        else
            World::loadCell(x, y);
    }

    void QuadTreeWorld::unloadCell(int x, int y)
    {
        // fallback behavior only for undefined cells (every other is already handled in quadtree)
        float dummy;
        if (mChunkManager && !mStorage->getMinMaxHeights(1, osg::Vec2f(x + 0.5f, y + 0.5f), mWorldspace, dummy, dummy))
            TerrainGrid::unloadCell(x, y);
        else
            World::unloadCell(x, y);
    }

    void QuadTreeWorld::addChunkManager(QuadTreeWorld::ChunkManager* m)
    {
        mChunkManagers.push_back(m);
        mTerrainRoot->setNodeMask(mTerrainRoot->getNodeMask() | m->getNodeMask());
        if (m->getViewDistance())
            m->setMaxLodLevel(
                DefaultLodCallback::convertDistanceToLodLevel(m->getViewDistance() + mViewDataMap->getReuseDistance(),
                    mMinSize, mLodFactor, ESM::getCellSize(mWorldspace)));
    }

    void QuadTreeWorld::rebuildViews()
    {
        mViewDataMap->rebuildViews();
    }

    void QuadTreeWorld::setViewDistance(float viewDistance)
    {
        if (mViewDistance == viewDistance)
            return;
        mViewDistance = viewDistance;
        mViewDataMap->rebuildViews();
    }

}
