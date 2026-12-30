// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "localmap.hpp"

#include <components/misc/strings/lower.hpp>
#include <sstream>
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <vector>

#include <osg/ComputeBoundsVisitor>
#include <osg/GL>
#include <osg/Fog>
#include <osg/Group>
#include <osg/LightSource>
#include <osg/PolygonMode>
#include <osg/Texture2D>

#include <osgDB/ReadFile>

#include <components/debug/debuglog.hpp>
#include <components/esm3/fogstate.hpp>
#include <components/esm3/loadcell.hpp>
#include <components/files/memorystream.hpp>
#include <components/misc/constants.hpp>
#include <components/misc/hiddendraw.hpp>
#include <components/misc/notanumber.hpp>
#include <components/resource/resourcesystem.hpp>
#include <components/resource/scenemanager.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/sceneutil/lightmanager.hpp>
#include <components/sceneutil/nodecallback.hpp>
#include <components/sceneutil/rtt.hpp>
#include <components/sceneutil/shadow.hpp>
#include <components/sceneutil/visitor.hpp>
#include <components/settings/values.hpp>
#include <components/stereo/multiview.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/windowmanager.hpp"

#include "../mwworld/cellstore.hpp"

#include "untildrawn.hpp"
#include "util.hpp"
#include "vismask.hpp"

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

#ifdef OMW_WEBGPU
// OT3-982: the opt-in WebGPU engine (wasm-build/webgpu/osg/osg_wgpu_bridge.cpp defines this). True
// while the page has started WebGPU and the device is not up yet: the frames a local map camera
// draws then reach only the hidden GL context, never the WebGPU texture the minimap samples.
namespace MWRender::WebGpu
{
    bool holdOneShotRtt();
    // OT3-2084: the camera's newest WebGPU picture lacks a draw whose pipeline is still compiling.
    bool rttIncomplete(const osg::Camera* camera);
    // OT3-2084: the picture in this texture has not been drawn yet, or lacks such a draw.
    bool rttTextureWaiting(const osg::Texture* texture);
}
#endif

namespace
{
    float square(float val)
    {
        return val * val;
    }

    std::pair<int, int> divideIntoSegments(const osg::BoundingBox& bounds, int mapSize)
    {
        osg::Vec2f min(bounds.xMin(), bounds.yMin());
        osg::Vec2f max(bounds.xMax(), bounds.yMax());
        osg::Vec2f length = max - min;
        const int segsX = static_cast<int>(std::ceil(length.x() / mapSize));
        const int segsY = static_cast<int>(std::ceil(length.y() / mapSize));
        return { segsX, segsY };
    }
}

namespace MWRender
{
#ifdef __EMSCRIPTEN__
    namespace
    {
        // OT3-1526: EACH PIECE OF THE MAP IS DRAWN ONCE. Three frames in a row drew it, the whole cell from above every
        // time, for the three to eight pieces of a border at once and in the frames in which the new cells are loaded.
        // The camera now goes off as soon as its picture is there: its draws were made, and under WebGPU nothing is
        // missing in the texture. A picture that is not made at once (a loading screen, no device yet, a pipeline still
        // compiling) is waited for, which a number of frames never did. ?mapdraw=4: the frames, as before.
        bool drawnOnce()
        {
            static const bool on = EM_ASM_INT({
                return new RegExp('[?&]mapdraw=4(?:&|#|$)').test(location.search) ? 0 : 1;
            }) != 0;
            return on;
        }

        // OT3-1526: with antialiasing on, a second target of several samples and a resolve for each picture, of which 256
        // pixels a cell show nothing. ?mapmsaa=1: as before. (WebGPU draws the map with one sample in any case.)
        bool multisampled()
        {
            static const bool on
                = EM_ASM_INT({ return new RegExp('[?&]mapmsaa=1(?:&|#|$)').test(location.search) ? 1 : 0; }) != 0;
            return on && shouldAddMSAAIntermediateTarget();
        }

#ifdef OMW_TEST_HOOKS
        int sSegments = 0; // window.__omwLocalMap, for s992: pieces of the map asked for, and pictures drawn of them
        int sDraws = 0;
#endif

        // The camera's final draw callback. Held by the camera and by the node: whoever goes first, it is still there.
        class MapDrawn : public osg::Camera::DrawCallback
        {
        public:
            void operator()(osg::RenderInfo& /*renderInfo*/) const override
            {
                mUntil.onDraw();
#ifdef OMW_TEST_HOOKS
                ++sDraws;
                EM_ASM(
                    {
                        var s = {};
                        s.segments = $0;
                        s.draws = $1;
                        globalThis.__omwLocalMap = s;
                    },
                    sSegments, sDraws);
#endif
            }

            mutable UntilDrawn mUntil;
        };
    }
#else
    namespace
    {
        bool multisampled()
        {
            return shouldAddMSAAIntermediateTarget();
        }
    }
#endif

    class LocalMapRenderToTexture : public SceneUtil::RTTNode
    {
    public:
        LocalMapRenderToTexture(osg::Node* sceneRoot, int res, int mapWorldSize, float x, float y,
            const osg::Vec3d& upVector, float zmin, float zmax);

        void setDefaults(osg::Camera* camera) override;

        osg::Node* mSceneRoot;
        osg::Matrix mProjectionMatrix;
        osg::Matrix mViewMatrix;
        bool mActive;
        // HOW MANY FRAMES THIS CAMERA STILL GETS. It used to be exactly one: the update
        // callback masked the node off on its second visit, so the map had a single frame in
        // which to be drawn. That is fine when the first draw definitely happens -- and under
        // WebGL it may not, because the texture and its framebuffer are created lazily and the
        // first traversal can be a no-op. The camera is then switched off forever and the map
        // stays exactly as it was cleared, which is the reported "solid colour" minimap.
        //
        // A few frames instead of one. The cost is a handful of extra render-to-texture draws
        // per cell visited, once; the alternative is a map that never appears at all.
        int mFramesLeft;
#ifdef OMW_WEBGPU
        // OT3-982: update traversals this camera was held for (see CameraLocalUpdateCallback).
        int mFramesHeld = 0;
#endif
#ifdef __EMSCRIPTEN__
        osg::ref_ptr<MapDrawn> mMapDrawn = new MapDrawn;
#endif
    };

    class CameraLocalUpdateCallback
        : public SceneUtil::NodeCallback<CameraLocalUpdateCallback, LocalMapRenderToTexture*>
    {
    public:
        void operator()(LocalMapRenderToTexture* node, osg::NodeVisitor* nv);
    };

    LocalMap::LocalMap(osg::Group* root)
        : mRoot(root)
        , mMapResolution(static_cast<int>(
              Settings::map().mLocalMapResolution * MWBase::Environment::get().getWindowManager()->getScalingFactor()))
        , mMapWorldSize(Constants::CellSizeInUnits)
        , mCellDistance(Constants::CellGridRadius)
        , mAngle(0.f)
        , mInterior(false)
    {
        SceneUtil::FindByNameVisitor find("Scene Root");
        mRoot->accept(find);
        mSceneRoot = find.mFoundNode;
        if (!mSceneRoot)
            throw std::runtime_error("no scene root found");
    }

    LocalMap::~LocalMap()
    {
        for (auto& rtt : mLocalMapRTTs)
            mRoot->removeChild(rtt);
    }

    const osg::Vec2f LocalMap::rotatePoint(const osg::Vec2f& point, const osg::Vec2f& center, const float angle) const
    {
        return osg::Vec2f(
            std::cos(angle) * (point.x() - center.x()) - std::sin(angle) * (point.y() - center.y()) + center.x(),
            std::sin(angle) * (point.x() - center.x()) + std::cos(angle) * (point.y() - center.y()) + center.y());
    }

    void LocalMap::clear()
    {
        mExteriorSegments.clear();
        mInteriorSegments.clear();
    }

    void LocalMap::saveFogOfWar(MWWorld::CellStore* cell) const
    {
        if (!mInterior)
        {
            const auto it
                = mExteriorSegments.find(std::make_pair(cell->getCell()->getGridX(), cell->getCell()->getGridY()));
            if (it == mExteriorSegments.end())
                return;
            const MapSegment& segment = it->second;

            if (segment.mFogOfWarImage && segment.mHasFogState)
            {
                auto fog = std::make_unique<ESM::FogState>();
                fog->mFogTextures.emplace_back();

                segment.saveFogOfWar(fog->mFogTextures.back());

                cell->setFog(std::move(fog));
            }
        }
        else
        {
            auto segments = divideIntoSegments(mBounds, mMapWorldSize);

            auto fog = std::make_unique<ESM::FogState>();

            fog->mBounds.mMinX = mBounds.xMin();
            fog->mBounds.mMaxX = mBounds.xMax();
            fog->mBounds.mMinY = mBounds.yMin();
            fog->mBounds.mMaxY = mBounds.yMax();
            fog->mNorthMarkerAngle = mAngle;
            fog->mCenterX = mCenter.x();
            fog->mCenterY = mCenter.y();

            fog->mFogTextures.reserve(segments.first * segments.second);

            for (int x = 0; x < segments.first; ++x)
            {
                for (int y = 0; y < segments.second; ++y)
                {
                    const auto it = mInteriorSegments.find(std::make_pair(x, y));
                    if (it == mInteriorSegments.end())
                        continue;
                    const MapSegment& segment = it->second;
                    if (!segment.mHasFogState)
                        continue;
                    ESM::FogTexture& texture = fog->mFogTextures.emplace_back();
                    segment.saveFogOfWar(texture);
                    texture.mX = x;
                    texture.mY = y;
                }
            }

            cell->setFog(std::move(fog));
        }
    }

    void LocalMap::setupRenderToTexture(
        int segmentX, int segmentY, float left, float top, const osg::Vec3d& upVector, float zmin, float zmax)
    {
        mLocalMapRTTs.emplace_back(
            new LocalMapRenderToTexture(mSceneRoot, mMapResolution, mMapWorldSize, left, top, upVector, zmin, zmax));

        mRoot->addChild(mLocalMapRTTs.back());
        // ...and was one ever created. If this logs and the callback above does not, the node
        // is in the graph and never visited, which is a cull/traversal fault rather than a
        // setup one.
        static bool loggedCreate = false;
        if (!loggedCreate)
        {
            loggedCreate = true;
            Log(Debug::Warning) << "Local map: RTT camera created and added to the scene";
        }

        MapSegment& segment = mInterior ? mInteriorSegments[std::make_pair(segmentX, segmentY)]
                                        : mExteriorSegments[std::make_pair(segmentX, segmentY)];
        segment.mMapTexture = static_cast<osg::Texture2D*>(mLocalMapRTTs.back()->getColorTexture(nullptr));

        // WHICH TEXTURE THE WIDGET WILL BE HANDED. Ten suspects have died on this bug and the
        // survivors all reduce to one unproven assumption: that the texture stored here is the
        // same object the camera later draws into. Everything else is now measured -- the camera
        // is created, traversed, culls 109 drawables, its draw executes, the framebuffer raises
        // no complaint -- and the panel is still the clear colour, which those facts together
        // cannot explain.
        //
        // Taken at SETUP, before the camera has ever been culled: getColorTexture(nullptr)
        // lazily creates the camera and its texture right here, and the cull later asks for the
        // same nullptr key. That SHOULD be the same object. Printing the pointer is how it stops
        // being a "should" -- compare it with the one logged from inside the draw.
        static bool loggedTexture = false;
        if (!loggedTexture)
        {
            loggedTexture = true;
            const osg::Texture2D* t = segment.mMapTexture.get();
            Log(Debug::Warning) << "Local map: segment texture at setup = "
                                << static_cast<const void*>(t)
                                // The format actually in force. If the fix above is redundant
                                // this reads 0x8058 (GL_RGBA8); anything else -- 0x1907 (GL_RGB)
                                // especially -- names the culprit outright instead of leaving
                                // the next person to infer it.
                                << " internalFormat=0x" << std::hex
                                << (t ? t->getInternalFormat() : 0) << std::dec
                                << " size=" << (t ? t->getTextureWidth() : 0) << "x"
                                << (t ? t->getTextureHeight() : 0);
        }
    }

    void LocalMap::requestMap(const MWWorld::CellStore* cell)
    {
        if (!cell->isExterior())
        {
            requestInteriorMap(cell);
            return;
        }

        int cellX = cell->getCell()->getGridX();
        int cellY = cell->getCell()->getGridY();

        MapSegment& segment = mExteriorSegments[std::make_pair(cellX, cellY)];
        const std::uint8_t neighbourFlags = getExteriorNeighbourFlags(cellX, cellY);
        if (segment.mLastRenderNeighbourFlags != 0
            && (segment.mLastRenderNeighbourFlags & neighbourFlags) == neighbourFlags)
            return;
        requestExteriorMap(cell, segment);
        segment.mLastRenderNeighbourFlags = neighbourFlags;
    }

    void LocalMap::addCell(MWWorld::CellStore* cell)
    {
        if (cell->isExterior())
            mExteriorSegments.emplace(
                std::make_pair(cell->getCell()->getGridX(), cell->getCell()->getGridY()), MapSegment{});
    }

    void LocalMap::removeExteriorCell(int x, int y)
    {
        mExteriorSegments.erase({ x, y });
    }

    void LocalMap::removeCell(MWWorld::CellStore* cell)
    {
        saveFogOfWar(cell);

        if (!cell->isExterior())
        {
            if (std::string walked = packWalked(); !walked.empty())
                mLeftRooms[mRoomKey] = std::move(walked); // finding 2820
            mInteriorSegments.clear();
        }
    }

    osg::ref_ptr<osg::Texture2D> LocalMap::getMapTexture(int x, int y)
    {
        auto& segments(mInterior ? mInteriorSegments : mExteriorSegments);
        SegmentMap::iterator found = segments.find(std::make_pair(x, y));
        if (found == segments.end())
            return osg::ref_ptr<osg::Texture2D>();
        else
            return found->second.mMapTexture;
    }

    osg::ref_ptr<osg::Texture2D> LocalMap::getFogOfWarTexture(int x, int y)
    {
        auto& segments(mInterior ? mInteriorSegments : mExteriorSegments);
        SegmentMap::iterator found = segments.find(std::make_pair(x, y));
        if (found == segments.end())
            return osg::ref_ptr<osg::Texture2D>();
        else
            return found->second.mFogOfWarTexture;
    }

    void LocalMap::cleanupCameras()
    {
        auto it = mLocalMapRTTs.begin();
        while (it != mLocalMapRTTs.end())
        {
            if (!(*it)->mActive)
            {
                mRoot->removeChild(*it);
                it = mLocalMapRTTs.erase(it);
            }
            else
                it++;
        }
    }

    void LocalMap::requestExteriorMap(const MWWorld::CellStore* cell, MapSegment& segment)
    {
        mInterior = false;

        const int x = cell->getCell()->getGridX();
        const int y = cell->getCell()->getGridY();

        osg::BoundingSphere bound = mSceneRoot->getBound();
        float zmin = bound.center().z() - bound.radius();
        float zmax = bound.center().z() + bound.radius();

        setupRenderToTexture(x, y, x * mMapWorldSize + mMapWorldSize / 2.f, y * mMapWorldSize + mMapWorldSize / 2.f,
            osg::Vec3d(0, 1, 0), zmin, zmax);

        if (segment.mFogOfWarImage != nullptr)
            return;

        if (cell->getFog() && !cell->getFog()->mFogTextures.empty())
            segment.loadFogOfWar(cell->getFog()->mFogTextures.back());
        else
            segment.initFogOfWar(isRevealed(cell));
    }

    bool LocalMap::isRevealed(const MWWorld::CellStore* cell) const
    {
        if (mRevealedCells.empty())
            return false;
        const MWWorld::Cell* c = cell->getCell();
        std::string key;
        if (c->isExterior())
            key = std::to_string(c->getGridX()) + "," + std::to_string(c->getGridY());
        else
            key = Misc::StringUtils::lowerCase(c->getNameId());
        return mRevealedCells.count(key) > 0;
    }

    void LocalMap::revealCell(const std::string& cellKey)
    {
        mRevealedCells.insert(cellKey);
        // A segment already built this session (the cell around us at join) still has the
        // black fog it was given; clear it now. Interiors rebuild on their next request.
        int x = 0, y = 0;
        char comma = 0;
        std::istringstream in(cellKey);
        if (in >> x >> comma >> y && comma == ',')
        {
            auto it = mExteriorSegments.find({ x, y });
            if (it != mExteriorSegments.end() && it->second.mFogOfWarImage && !it->second.mHasFogState)
                it->second.initFogOfWar(true);
        }
    }

    // Finding 2820. A place's own map is a few pieces of 32 x 32 points; what is kept of a point is how dark it is, in four steps.
    namespace
    {
        constexpr std::size_t sFrameBytes = 7 * sizeof(float);
        constexpr std::size_t sPieceBytes = 2 + 32 * 32 / 4;
        constexpr std::size_t sMaxPieces = 64; // a wider room is not kept: its map stands open at the next login, as before
    }

    std::string LocalMap::packWalked() const
    {
        static_assert(sFogOfWarResolution == 32);
        if (!mInterior || mRoomKey.empty())
            return {};
        std::string pieces;
        for (const auto& [at, segment] : mInteriorSegments)
        {
            if (!segment.mHasFogState || !segment.mFogOfWarImage || at.first < 0 || at.first > 127 || at.second < 0
                || at.second > 127)
                continue;
            pieces.push_back(static_cast<char>(at.first));
            pieces.push_back(static_cast<char>(at.second));
            const auto* points = reinterpret_cast<const std::uint32_t*>(segment.mFogOfWarImage->data());
            for (int i = 0; i < 32 * 32; i += 4)
            {
                unsigned four = 0;
                for (int k = 0; k < 4; ++k)
                    four |= (points[i + k] >> 30) << (2 * k);
                pieces.push_back(static_cast<char>(four));
            }
        }
        if (pieces.empty() || pieces.size() > sMaxPieces * sPieceBytes)
            return {};
        const float frame[7] = { static_cast<float>(mBounds.xMin()), static_cast<float>(mBounds.yMin()),
            static_cast<float>(mBounds.xMax()), static_cast<float>(mBounds.yMax()), mAngle, mCenter.x(), mCenter.y() };
        std::string out(sFrameBytes, '\0');
        std::memcpy(out.data(), frame, sFrameBytes);
        return out + pieces;
    }

    std::map<std::string, std::string> LocalMap::takeWalked()
    {
        std::map<std::string, std::string> out = std::move(mLeftRooms);
        mLeftRooms.clear();
        if (std::string walked = packWalked(); !walked.empty())
            out[mRoomKey] = std::move(walked);
        return out;
    }

    void LocalMap::setWalked(const std::string& cellKey, const std::string& data)
    {
        if (cellKey.empty() || data.size() < sFrameBytes + sPieceBytes
            || (data.size() - sFrameBytes) % sPieceBytes != 0
            || data.size() > sFrameBytes + sMaxPieces * sPieceBytes)
            return;
        float frame[7];
        std::memcpy(frame, data.data(), sFrameBytes);
        for (const float f : frame)
            if (!Misc::usable(f) || std::abs(f) > 1e7f)
                return;
        // The frame may widen the map (requestInteriorMap): never beyond what one room can have.
        if (frame[0] > frame[2] || frame[1] > frame[3]
            || (frame[2] - frame[0]) * (frame[3] - frame[1]) > 256.f * mMapWorldSize * mMapWorldSize)
            return;
        Walked walked;
        walked.mFrame.mBounds = { frame[0], frame[1], frame[2], frame[3] };
        walked.mFrame.mNorthMarkerAngle = frame[4];
        walked.mFrame.mCenterX = frame[5];
        walked.mFrame.mCenterY = frame[6];
        for (std::size_t at = sFrameBytes; at < data.size(); at += sPieceBytes)
            walked.mPieces[{ static_cast<unsigned char>(data[at]), static_cast<unsigned char>(data[at + 1]) }]
                = data.substr(at + 2, sPieceBytes - 2);

        // The room around the player was built before this came, and stands open (revealCell). What was walked since the login
        // is walked again: updatePlayer clears around the player in every frame. Another frame: it stays open until the next time.
        if (mInterior && cellKey == mRoomKey && std::abs(mBounds.xMin() - frame[0]) < 1.f
            && std::abs(mBounds.yMin() - frame[1]) < 1.f && std::abs(mAngle - frame[4]) < 0.01f)
        {
            for (auto& [at, segment] : mInteriorSegments)
            {
                if (!segment.mFogOfWarImage)
                    continue;
                const auto piece = walked.mPieces.find(at);
                segment.setWalked(piece == walked.mPieces.end() ? std::string() : piece->second);
            }
        }
        mWalked[cellKey] = std::move(walked);
    }

    void LocalMap::MapSegment::setWalked(const std::string& piece)
    {
        if (!mFogOfWarImage)
            initFogOfWar();
        auto* points = reinterpret_cast<std::uint32_t*>(mFogOfWarImage->data());
        for (int i = 0; i < sFogOfWarResolution * sFogOfWarResolution; ++i)
        {
            const std::uint32_t dark
                = piece.empty() ? 3 : (static_cast<unsigned char>(piece[i / 4]) >> (2 * (i % 4))) & 3;
            // Walked on this page already (the line dropped inside the answer, and it comes again): the lighter one.
            const std::uint32_t kept = (dark * 85) << 24;
            points[i] = mHasFogState ? std::min(points[i], kept) : kept;
        }
        mHasFogState = mHasFogState || !piece.empty();
        mFogOfWarImage->dirty();
    }

    static osg::Vec2f getNorthVector(const MWWorld::CellStore* cell)
    {
        MWWorld::ConstPtr northmarker = cell->searchConst(ESM::RefId::stringRefId("northmarker"));

        if (northmarker.isEmpty())
            return osg::Vec2f(0, 1);

        osg::Quat orient(-northmarker.getRefData().getPosition().rot[2], osg::Vec3f(0, 0, 1));
        osg::Vec3f dir = orient * osg::Vec3f(0, 1, 0);
        osg::Vec2f d(dir.x(), dir.y());
        return d;
    }

    void LocalMap::requestInteriorMap(const MWWorld::CellStore* cell)
    {
        osg::ComputeBoundsVisitor computeBoundsVisitor;
        computeBoundsVisitor.setTraversalMask(
            Mask_Scene | Mask_Terrain | Mask_Object | Mask_Static | Mask_Claimed);
        mSceneRoot->accept(computeBoundsVisitor);

        osg::BoundingBox bounds = computeBoundsVisitor.getBoundingBox();

        // If we're in an empty cell, bail out
        // The operations in this function are only valid for finite bounds
        if (!bounds.valid() || bounds.radius2() == 0.0)
            return;

        // Finding 1513: one thing far outside the room, and the map is thousands of pictures, all made at once. The
        // widest room of the game is a few of them.
        if (!Misc::usable3(bounds._min) || !Misc::usable3(bounds._max)
            || (bounds.xMax() - bounds.xMin()) * (bounds.yMax() - bounds.yMin())
                > 256.f * mMapWorldSize * mMapWorldSize)
        {
            Log(Debug::Error) << "No map of " << cell->getCell()->getDescription() << ": it would reach from ("
                              << bounds.xMin() << " " << bounds.yMin() << ") to (" << bounds.xMax() << " "
                              << bounds.yMax() << ")";
            return;
        }

        mInterior = true;
        mExteriorSegments.clear();

        // Finding 2820: the page has been here in an earlier session, and not yet in this one.
        mRoomKey = Misc::StringUtils::lowerCase(cell->getCell()->getNameId());
        const auto kept = mWalked.find(mRoomKey);
        const bool seen = cell->getFog() != nullptr && !cell->getFog()->mFogTextures.empty();
        const Walked* walked = !seen && kept != mWalked.end() ? &kept->second : nullptr;

        mBounds = bounds;

        // Get the cell's NorthMarker rotation. This is used to rotate the entire map.
        osg::Vec2f north = getNorthVector(cell);

        mAngle = std::atan2(north.x(), north.y());

        // Rotate the cell and merge the rotated corners to the bounding box
        osg::Vec2f origCenter(bounds.center().x(), bounds.center().y());
        osg::Vec3f origCorners[8];
        for (int i = 0; i < 8; ++i)
            origCorners[i] = mBounds.corner(i);

        for (int i = 0; i < 8; ++i)
        {
            osg::Vec3f corner = origCorners[i];
            osg::Vec2f corner2d(corner.x(), corner.y());
            corner2d = rotatePoint(corner2d, origCenter, mAngle);
            mBounds.expandBy(osg::Vec3f(corner2d.x(), corner2d.y(), 0));
        }

        // Do NOT change padding! This will break older savegames.
        // If the padding really needs to be changed, then it must be saved in the ESM::FogState and
        // assume the old (500) value as default for older savegames.
        const float padding = 500.0f;

        // Apply a little padding
        mBounds.set(mBounds._min - osg::Vec3f(padding, padding, 0.f), mBounds._max + osg::Vec3f(padding, padding, 0.f));

        float zMin = mBounds.zMin();
        float zMax = mBounds.zMax();
        mCenter = osg::Vec2f(mBounds.center().x(), mBounds.center().y());

        // If there is fog state in the CellStore (e.g. when it came from a savegame) we need to do some checks
        // to see if this state is still valid.
        // Both the cell bounds and the NorthMarker rotation could be changed by the content files or exchanged models.
        // If they changed by too much then parts of the interior might not be covered by the map anymore.
        // The following code detects this, and discards the CellStore's fog state if it needs to.
        int xOffset = 0;
        int yOffset = 0;
        if (const ESM::FogState* fog = walked != nullptr ? &walked->mFrame : cell->getFog())
        {
            if (std::abs(mAngle - fog->mNorthMarkerAngle) < osg::DegreesToRadians(5.f))
            {
                // Expand mBounds so the saved textures fit the same grid
                if (fog->mBounds.mMinX < mBounds.xMin())
                {
                    mBounds.xMin() = fog->mBounds.mMinX;
                }
                else if (fog->mBounds.mMinX > mBounds.xMin())
                {
                    float diff = fog->mBounds.mMinX - mBounds.xMin();
                    xOffset = static_cast<int>(std::ceil(diff / mMapWorldSize));
                    mBounds.xMin() = fog->mBounds.mMinX - xOffset * mMapWorldSize;
                }
                if (fog->mBounds.mMinY < mBounds.yMin())
                {
                    mBounds.yMin() = fog->mBounds.mMinY;
                }
                else if (fog->mBounds.mMinY > mBounds.yMin())
                {
                    float diff = fog->mBounds.mMinY - mBounds.yMin();
                    yOffset = static_cast<int>(std::ceil(diff / mMapWorldSize));
                    mBounds.yMin() = fog->mBounds.mMinY - yOffset * mMapWorldSize;
                }
                if (fog->mBounds.mMaxX > mBounds.xMax())
                    mBounds.xMax() = fog->mBounds.mMaxX;
                if (fog->mBounds.mMaxY > mBounds.yMax())
                    mBounds.yMax() = fog->mBounds.mMaxY;

                if (xOffset != 0 || yOffset != 0)
                    Log(Debug::Warning) << "Warning: expanding fog by " << xOffset << ", " << yOffset;

                mAngle = fog->mNorthMarkerAngle;
                mCenter.x() = fog->mCenterX;
                mCenter.y() = fog->mCenterY;
            }
        }

        osg::Vec2f min(mBounds.xMin(), mBounds.yMin());

        osg::Quat cameraOrient(mAngle, osg::Vec3d(0, 0, -1));

        auto segments = divideIntoSegments(mBounds, mMapWorldSize);
        for (int x = 0; x < segments.first; ++x)
        {
            for (int y = 0; y < segments.second; ++y)
            {
                osg::Vec2f start
                    = min + osg::Vec2f(static_cast<float>(mMapWorldSize * x), static_cast<float>(mMapWorldSize * y));
                osg::Vec2f newcenter = start + osg::Vec2f(mMapWorldSize / 2.f, mMapWorldSize / 2.f);

                osg::Vec2f a = newcenter - mCenter;
                osg::Vec3f rotatedCenter = cameraOrient * (osg::Vec3f(a.x(), a.y(), 0));

                osg::Vec2f pos = osg::Vec2f(rotatedCenter.x(), rotatedCenter.y()) + mCenter;

                setupRenderToTexture(x, y, pos.x(), pos.y(), osg::Vec3f(north.x(), north.y(), 0.f), zMin, zMax);

                auto coords = std::make_pair(x, y);
                MapSegment& segment = mInteriorSegments[coords];
                if (!segment.mFogOfWarImage)
                {
                    bool loaded = false;
                    if (const ESM::FogState* fog = cell->getFog())
                    {
                        auto match = std::find_if(
                            fog->mFogTextures.begin(), fog->mFogTextures.end(), [&](const ESM::FogTexture& texture) {
                                return texture.mX == x - xOffset && texture.mY == y - yOffset;
                            });
                        if (match != fog->mFogTextures.end())
                        {
                            segment.loadFogOfWar(*match);
                            loaded = true;
                        }
                    }
                    if (walked != nullptr)
                    {
                        const auto piece = walked->mPieces.find({ x - xOffset, y - yOffset });
                        segment.setWalked(piece == walked->mPieces.end() ? std::string() : piece->second);
                    }
                    else if (!loaded)
                        segment.initFogOfWar(isRevealed(cell) && !seen); // seen: the rest of a room walked in this session
                }
            }
        }
    }

    void LocalMap::worldToInteriorMapPosition(osg::Vec2f pos, float& nX, float& nY, int& x, int& y) const
    {
        pos = rotatePoint(pos, mCenter, mAngle);

        osg::Vec2f min(mBounds.xMin(), mBounds.yMin());

        x = static_cast<int>(std::ceil((pos.x() - min.x()) / mMapWorldSize) - 1);
        y = static_cast<int>(std::ceil((pos.y() - min.y()) / mMapWorldSize) - 1);

        nX = (pos.x() - min.x() - mMapWorldSize * x) / mMapWorldSize;
        nY = 1.0f - (pos.y() - min.y() - mMapWorldSize * y) / mMapWorldSize;
    }

    osg::Vec2f LocalMap::interiorMapToWorldPosition(float nX, float nY, int x, int y) const
    {
        osg::Vec2f min(mBounds.xMin(), mBounds.yMin());
        osg::Vec2f pos(mMapWorldSize * (nX + x) + min.x(), mMapWorldSize * (1.0f - nY + y) + min.y());

        pos = rotatePoint(pos, mCenter, -mAngle);
        return pos;
    }

    bool LocalMap::isPositionExplored(float nX, float nY, int x, int y)
    {
        auto& segments(mInterior ? mInteriorSegments : mExteriorSegments);
        const MapSegment& segment = segments[std::make_pair(x, y)];
        if (!segment.mFogOfWarImage)
            return false;

        nX = std::clamp(nX, 0.f, 1.f);
        nY = std::clamp(nY, 0.f, 1.f);

        int texU = static_cast<int>((sFogOfWarResolution - 1) * nX);
        int texV = static_cast<int>((sFogOfWarResolution - 1) * nY);

        const std::uint32_t clr
            = reinterpret_cast<const uint32_t*>(segment.mFogOfWarImage->data())[texV * sFogOfWarResolution + texU];
        uint8_t alpha = (clr >> 24);
        return alpha < 200;
    }

    osg::Group* LocalMap::getRoot()
    {
        return mRoot;
    }

    void LocalMap::updatePlayer(const osg::Vec3f& position, const osg::Quat& orientation, float& u, float& v, int& x,
        int& y, osg::Vec3f& direction)
    {
        // retrieve the x,y grid coordinates the player is in
        osg::Vec2f pos(position.x(), position.y());

        if (mInterior)
        {
            worldToInteriorMapPosition(pos, u, v, x, y);

            osg::Quat cameraOrient(mAngle, osg::Vec3(0, 0, -1));
            direction = orientation * cameraOrient.inverse() * osg::Vec3f(0, 1, 0);
        }
        else
        {
            direction = orientation * osg::Vec3f(0, 1, 0);

            x = static_cast<int>(std::ceil(pos.x() / mMapWorldSize) - 1);
            y = static_cast<int>(std::ceil(pos.y() / mMapWorldSize) - 1);

            // convert from world coordinates to texture UV coordinates
            u = std::abs((pos.x() - (mMapWorldSize * x)) / mMapWorldSize);
            v = 1.0f - std::abs((pos.y() - (mMapWorldSize * y)) / mMapWorldSize);
        }

        // explore radius (squared)
        const float exploreRadius = 0.17f * (sFogOfWarResolution - 1); // explore radius from 0 to sFogOfWarResolution-1
        const float sqrExploreRadius = square(exploreRadius);
        const float exploreRadiusUV = exploreRadius / sFogOfWarResolution; // explore radius from 0 to 1 (UV space)

        // change the affected fog of war textures (in a 3x3 grid around the player)
        for (int mx = -mCellDistance; mx <= mCellDistance; ++mx)
        {
            for (int my = -mCellDistance; my <= mCellDistance; ++my)
            {
                // is this texture affected at all?
                bool affected = false;
                if (mx == 0 && my == 0) // the player is always in the center of the 3x3 grid
                    affected = true;
                else
                {
                    bool affectsX = (mx > 0) ? (u + exploreRadiusUV > 1) : (u - exploreRadiusUV < 0);
                    bool affectsY = (my > 0) ? (v + exploreRadiusUV > 1) : (v - exploreRadiusUV < 0);
                    affected = (affectsX && (my == 0)) || (affectsY && mx == 0) || (affectsX && affectsY);
                }

                if (!affected)
                    continue;

                int texX = x + mx;
                int texY = y + my * -1;

                auto& segments(mInterior ? mInteriorSegments : mExteriorSegments);
                MapSegment& segment = segments[std::make_pair(texX, texY)];

                if (!segment.mFogOfWarImage || !segment.mMapTexture)
                    continue;

                std::uint32_t* data = reinterpret_cast<std::uint32_t*>(segment.mFogOfWarImage->data());
                bool changed = false;
                for (int texV = 0; texV < sFogOfWarResolution; ++texV)
                {
                    for (int texU = 0; texU < sFogOfWarResolution; ++texU)
                    {
                        float sqrDist = square((texU + mx * (sFogOfWarResolution - 1)) - u * (sFogOfWarResolution - 1))
                            + square((texV + my * (sFogOfWarResolution - 1)) - v * (sFogOfWarResolution - 1));

                        const std::uint8_t alpha = std::min<std::uint8_t>(*data >> 24,
                            static_cast<std::uint8_t>(std::clamp(sqrDist / sqrExploreRadius, 0.f, 1.f) * 255));
                        std::uint32_t val = static_cast<std::uint32_t>(alpha << 24);
                        if (*data != val)
                        {
                            *data = val;
                            changed = true;
                        }

                        ++data;
                    }
                }

                if (changed)
                {
                    segment.mHasFogState = true;
                    segment.mFogOfWarImage->dirty();
                }
            }
        }
    }

    std::uint8_t LocalMap::getExteriorNeighbourFlags(int cellX, int cellY) const
    {
        constexpr std::tuple<NeighbourCellFlag, int, int> flags[] = {
            { NeighbourCellTopLeft, -1, -1 },
            { NeighbourCellTopCenter, 0, -1 },
            { NeighbourCellTopRight, 1, -1 },
            { NeighbourCellMiddleLeft, -1, 0 },
            { NeighbourCellMiddleRight, 1, 0 },
            { NeighbourCellBottomLeft, -1, 1 },
            { NeighbourCellBottomCenter, 0, 1 },
            { NeighbourCellBottomRight, 1, 1 },
        };
        std::uint8_t result = 0;
        for (const auto& [flag, dx, dy] : flags)
        {
            auto it = mExteriorSegments.find(std::pair(cellX + dx, cellY + dy));
            if (it != mExteriorSegments.end() && it->second.mMapTexture)
                result |= flag;
        }
        return result;
    }

    MyGUI::IntRect LocalMap::getInteriorGrid() const
    {
        auto segments = divideIntoSegments(mBounds, mMapWorldSize);
        return { -1, -1, segments.first, segments.second };
    }

    void LocalMap::MapSegment::createFogOfWarTexture()
    {
        if (mFogOfWarTexture)
            return;
        mFogOfWarTexture = new osg::Texture2D;
        // TODO: synchronize access? for now, the worst that could happen is the draw thread jumping a frame ahead.
        // mFogOfWarTexture->setDataVariance(osg::Object::DYNAMIC);
        mFogOfWarTexture->setFilter(osg::Texture::MIN_FILTER, osg::Texture::LINEAR);
        mFogOfWarTexture->setFilter(osg::Texture::MAG_FILTER, osg::Texture::LINEAR);
        mFogOfWarTexture->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
        mFogOfWarTexture->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);
        mFogOfWarTexture->setUnRefImageDataAfterApply(false);
        mFogOfWarTexture->setImage(mFogOfWarImage);
    }

    void LocalMap::MapSegment::initFogOfWar(bool revealed)
    {
        mFogOfWarImage = new osg::Image;
        // Assign a PixelBufferObject for asynchronous transfer of data to the GPU
        mFogOfWarImage->setPixelBufferObject(new osg::PixelBufferObject);
        mFogOfWarImage->allocateImage(sFogOfWarResolution, sFogOfWarResolution, 1, GL_RGBA, GL_UNSIGNED_BYTE);
        assert(mFogOfWarImage->isDataContiguous());
        std::vector<uint32_t> data;
        // alpha 0 = explored (the same value updatePlayer writes as the player walks)
        data.resize(sFogOfWarResolution * sFogOfWarResolution, revealed ? 0x00000000 : 0xff000000);

        memcpy(mFogOfWarImage->data(), data.data(), data.size() * 4);

        createFogOfWarTexture();
    }

    void LocalMap::MapSegment::loadFogOfWar(const ESM::FogTexture& esm)
    {
        const std::vector<char>& data = esm.mImageData;
        if (data.empty())
        {
            initFogOfWar();
            return;
        }

        osgDB::ReaderWriter* readerwriter = osgDB::Registry::instance()->getReaderWriterForExtension("png");
        if (!readerwriter)
        {
            Log(Debug::Error) << "Error: Unable to load fog, can't find a png ReaderWriter";
            return;
        }

        Files::IMemStream in(data.data(), data.size());

        osgDB::ReaderWriter::ReadResult result = readerwriter->readImage(in);
        if (!result.success())
        {
            Log(Debug::Error) << "Error: Failed to read fog: " << result.message() << " code " << result.status();
            return;
        }

        mFogOfWarImage = result.getImage();
        mFogOfWarImage->flipVertical();
        mFogOfWarImage->dirty();

        createFogOfWarTexture();
        mHasFogState = true;
    }

    void LocalMap::MapSegment::saveFogOfWar(ESM::FogTexture& fog) const
    {
        if (!mFogOfWarImage)
            return;

        std::ostringstream ostream;

        osgDB::ReaderWriter* readerwriter = osgDB::Registry::instance()->getReaderWriterForExtension("png");
        if (!readerwriter)
        {
            Log(Debug::Error) << "Error: Unable to write fog, can't find a png ReaderWriter";
            return;
        }

        // extra flips are unfortunate, but required for compatibility with older versions
        mFogOfWarImage->flipVertical();
        osgDB::ReaderWriter::WriteResult result = readerwriter->writeImage(*mFogOfWarImage, ostream);
        if (!result.success())
        {
            Log(Debug::Error) << "Error: Unable to write fog: " << result.message() << " code " << result.status();
            return;
        }
        mFogOfWarImage->flipVertical();

        std::string data = ostream.str();
        fog.mImageData = std::vector<char>(data.begin(), data.end());
    }

    LocalMapRenderToTexture::LocalMapRenderToTexture(osg::Node* sceneRoot, int res, int mapWorldSize, float x, float y,
        const osg::Vec3d& upVector, float zmin, float zmax)
        : RTTNode(res, res, 0, false, 0, StereoAwareness::Unaware_MultiViewShaders, multisampled())
        , mSceneRoot(sceneRoot)
        , mActive(true)
        // 3: enough to survive a first traversal that draws nothing, small enough that the
        // extra cost is invisible. See mFramesLeft.
        , mFramesLeft(3)
    {
        setNodeMask(Mask_RenderToTexture);
#if defined(__EMSCRIPTEN__) && defined(OMW_TEST_HOOKS)
        ++sSegments;
#endif

        if (SceneUtil::AutoDepth::isReversed())
            mProjectionMatrix = SceneUtil::getReversedZProjectionMatrixAsOrtho(
                -mapWorldSize / 2, mapWorldSize / 2, -mapWorldSize / 2, mapWorldSize / 2, 5, (zmax - zmin) + 10);
        else
            mProjectionMatrix.makeOrtho(
                -mapWorldSize / 2, mapWorldSize / 2, -mapWorldSize / 2, mapWorldSize / 2, 5, (zmax - zmin) + 10);

        mViewMatrix.makeLookAt(osg::Vec3d(x, y, zmax + 5), osg::Vec3d(x, y, zmin), upVector);

        setUpdateCallback(new CameraLocalUpdateCallback);
        // A SIZED COLOUR FORMAT, EXPLICITLY. This is the one difference between this camera and
        // the character PORTRAIT, which is also an RTTNode drawn into a MyGUI widget and which
        // renders perfectly two panels away: characterpreview.cpp sets GL_RGBA8 here and says
        // why -- "sized format required for a renderable WebGL2 color attachment" -- and this
        // camera did not, relying on the global default instead.
        //
        // An unsized format is not colour-renderable under WebGL2, so the attach fails at GL
        // level, BELOW where OSG reports anything. That fits every measurement taken on this
        // bug: the camera is created, traversed, culls 109 drawables and its draw callback
        // fires; the texture pointer stored for the widget is identical to the one in the
        // camera's attachment map; OSG raises no complaint -- and the panel shows BLACK while
        // this camera clears to BLUE. A clear that does not land is an unattached framebuffer,
        // and nothing else on the list explains that.
        //
        // There IS a global fix (Color::SelectColorFormatOperation forces RGBA8 on Emscripten),
        // which is presumably why this was never set here. But the portrait needed the explicit
        // call anyway, and being right twice costs one line.
        setColorBufferInternalFormat(GL_RGBA8);
        setDepthBufferInternalFormat(GL_DEPTH24_STENCIL8);
    }

    void LocalMapRenderToTexture::setDefaults(osg::Camera* camera)
    {
        camera->setName("LocalMap");
#ifdef __EMSCRIPTEN__
        camera->setFinalDrawCallback(mMapDrawn);
#endif
        // Disable small feature culling, it's not going to be reliable for this camera
        osg::Camera::CullingMode cullingMode
            = (osg::Camera::DEFAULT_CULLING | osg::Camera::FAR_PLANE_CULLING) & ~(osg::Camera::SMALL_FEATURE_CULLING);
        camera->setCullingMode(cullingMode);

        SceneUtil::setCameraClearDepth(camera);
        camera->setComputeNearFarMode(osg::Camera::DO_NOT_COMPUTE_NEAR_FAR);
        camera->setReferenceFrame(osg::Camera::ABSOLUTE_RF_INHERIT_VIEWPOINT);
        // FALLBACK RESTORED. This was changed to FRAME_BUFFER_OBJECT alone on the ARGUMENT that a
        // pbuffer cannot exist under WebGL, so naming it as a fallback was dead code. The commit
        // doing it said outright that it "has not been reproduced, so it is not proven to be the
        // cause" -- and it was reported afterwards that the map had been working in earlier
        // builds. Changing rendering behaviour on reasoning rather than measurement is exactly
        // what this file has spent fourteen suspects paying for.
        //
        // The original symptom was "solid white/blue/black": white and blue mean SOMETHING was
        // being drawn. Restoring the two-argument form puts that back, and if the map returns
        // the removal was the regression.
        camera->setRenderTargetImplementation(osg::Camera::FRAME_BUFFER_OBJECT, osg::Camera::PIXEL_BUFFER_RTT);
        // Upstream black. (A diagnostic blue clear was used while the map bug was open; it was
        // named in 1.7.13 -- the target was full of fog colour, see osg_Fog_* below -- and the
        // colour was reverted. The centre-pixel readback that confirmed it is gone too: it stalled
        // the GPU at every cell crossing.)
        camera->setClearColor(osg::Vec4(0.f, 0.f, 0.f, 1.f));
        camera->setClearMask(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT | GL_STENCIL_BUFFER_BIT);
        camera->setRenderOrder(osg::Camera::PRE_RENDER);

        // Mask_Lighting IS PART OF THIS, and its absence is why the map rendered black.
        //
        // "Scene Root" IS the SceneUtil::LightManager (renderingmanager.cpp sets the name on it
        // and calls setLightingMask(Mask_Lighting)). Its cull callback opens with:
        //
        //     if (!(cv->getTraversalMask() & node->getLightingMask())) { traverse(node, cv); return; }
        //
        // So a camera whose cull mask omits Mask_Lighting still TRAVERSES the whole scene -- it
        // just binds no lighting state. Every drawable is collected and then shaded by nothing,
        // which produces an entirely black target and not one error from anywhere.
        //
        // That is precisely why this bug survived twelve eliminated suspects: the camera is
        // created, is traversed, culls 109 drawables, executes its draw, holds a valid RGBA8
        // texture the widget really does display (the map WINDOW draws the player arrow and the
        // fog overlay over it correctly), and the GL layer raises nothing. Every one of those
        // observations is compatible with "drawn, unlit".
        //
        // water.cpp is the other camera that renders the world into a texture, and it includes
        // Mask_Lighting in both of its cull masks. This was the only one that did not.
        const auto mapCullMask = Mask_Scene | Mask_SimpleWater | Mask_Terrain | Mask_Object
            | Mask_Static | Mask_Claimed | Mask_Lighting;
        camera->setCullMask(mapCullMask);
        camera->setCullMaskLeft(mapCullMask);
        camera->setCullMaskRight(mapCullMask);
        camera->setNodeMask(Mask_RenderToTexture);
        camera->setProjectionMatrix(mProjectionMatrix);
        camera->setViewMatrix(mViewMatrix);

        auto* stateset = camera->getOrCreateStateSet();

        stateset->setAttribute(new osg::PolygonMode(osg::PolygonMode::FRONT_AND_BACK, osg::PolygonMode::FILL),
            osg::StateAttribute::OVERRIDE);
        stateset->addUniform(new osg::Uniform("projectionMatrix", static_cast<osg::Matrixf>(mProjectionMatrix)),
            osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);

        if (Stereo::getMultiview())
            Stereo::setMultiviewMatrices(stateset, { mProjectionMatrix, mProjectionMatrix });

        // assign large value to effectively turn off fog
        // shaders don't respect glDisable(GL_FOG)
        osg::ref_ptr<osg::Fog> fog(new osg::Fog);
        fog->setStart(10000000);
        fog->setEnd(10000000);
        stateset->setAttributeAndModes(fog, osg::StateAttribute::OFF | osg::StateAttribute::OVERRIDE);
#ifdef __EMSCRIPTEN__
        // THE MAP WAS FOGGED SOLID. On GLES the osg::Fog above is inert: the shaders read flat
        // osg_Fog_* uniforms that StateUpdater feeds on the Scene Root from the MAIN view's fog
        // (stateupdater.cpp). This camera looks down from above the cell's highest point with
        // the whole 8192-unit cell in frame, so nearly every fragment lies past the view's fog
        // end and came out as the flat fog colour: grey or blue-grey by day, black at night --
        // exactly the "solid white/blue/black" minimap and the grey squares on the world map
        // (which are these textures copied into the explored overlay). Override the uniforms
        // the same way the attribute was meant to: start=end far away, scale 0 => fogValue 0
        // for both linear and exponential fog.
        stateset->addUniform(new osg::Uniform("osg_Fog_start", 10000000.f), osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);
        stateset->addUniform(new osg::Uniform("osg_Fog_end", 10000000.f), osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);
        stateset->addUniform(new osg::Uniform("osg_Fog_scale", 0.f), osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);
        stateset->addUniform(new osg::Uniform("osg_Fog_density", 0.f), osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE); // OT3-1209
#endif

        // OT3-2521: the root's other values of the hour and the weather, meant for the player's view (mapcamera.test.ts
        // lists them all). The aerial haze is solid from this high up and painted the map in the fog's colour; under a
        // hidden sun the map's own light lost its direction; rain darkened what faces up.
        stateset->addUniform(new osg::Uniform("aerialHaze", osg::Vec4f(0.f, 0.f, 1800.f, 0.f)), osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);
        stateset->addUniform(new osg::Uniform("sunDirectness", 1.f), osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);
        stateset->addUniform(new osg::Uniform("pbrState", osg::Vec4f()), osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE);
        stateset->addUniform(new osg::Uniform("windowGlow", osg::Vec3f()), osg::StateAttribute::ON | osg::StateAttribute::OVERRIDE); // OT3-1245

        // turn of sky blending
        stateset->addUniform(new osg::Uniform("far", 10000000.0f));
        stateset->addUniform(new osg::Uniform("skyBlendingStart", 8000000.0f));
        stateset->addUniform(new osg::Uniform("screenRes", osg::Vec2f{ 1, 1 }));
        bindNoSky(*stateset, MWBase::Environment::get().getResourceSystem()->getSceneManager()->getShaderManager());

        osg::ref_ptr<osg::Light> light = new osg::Light;
        light->setPosition(osg::Vec4(-0.3f, -0.3f, 0.7f, 0.f));
        light->setDiffuse(osg::Vec4(0.7f, 0.7f, 0.7f, 1.f));
        light->setAmbient(osg::Vec4(0.3f, 0.3f, 0.3f, 1.f));
        light->setSpecular(osg::Vec4(0, 0, 0, 0));
        light->setLightNum(0);
        light->setConstantAttenuation(1.f);
        light->setLinearAttenuation(0.f);
        light->setQuadraticAttenuation(0.f);

        SceneUtil::ShadowManager::instance().disableShadowsForStateSet(*stateset);

        // override sun for local map
        SceneUtil::configureStateSetSunOverride(light, stateset);

        camera->addChild(mSceneRoot);
    }

    void CameraLocalUpdateCallback::operator()(LocalMapRenderToTexture* node, osg::NodeVisitor* nv)
    {
        if (!Misc::hiddenDraw().drawn())
            return; // finding 828: nothing is drawn this frame, so it does not count
        // DOES THIS EVER RUN. The map camera is created, its texture is real and attached, and
        // nothing is drawn into it -- so the open question is whether the node is traversed at
        // all. Four other theories died on the way here (fog, the pbuffer fallback, the
        // one-frame window, a null texture), each because it was TESTED rather than argued, and
        // this is the cheapest way to test the one that is left. Once per session.
        static bool loggedTraversal = false;
        if (!loggedTraversal)
        {
            loggedTraversal = true;
            Log(Debug::Warning) << "Local map: RTT update callback ran (node IS traversed)";
        }
#ifdef __EMSCRIPTEN__
        if (drawnOnce())
        {
#ifdef OMW_WEBGPU
            const bool lacks = MWRender::WebGpu::rttTextureWaiting(node->getColorTexture(nullptr));
#else
            constexpr bool lacks = false;
#endif
            if (node->mMapDrawn->mUntil.done(lacks))
            {
                node->setNodeMask(0);
                node->mActive = false;
            }
            traverse(node, nv);
            return;
        }
#endif
#ifdef OMW_WEBGPU
        // OT3-982: the maps of the cells around the start are requested at the end of the first
        // cell load, before the WebGPU device is up (s992 on 79e64d78: "Local map: RTT camera
        // created" at 19:39.6, "[gpu] device ready" after 19:42): their frames went to the hidden GL
        // context and the minimap of those cells stayed black for the session (requestMap does not
        // render a segment twice for the same neighbours). Keep the frames until WebGPU records them;
        // bounded, so a device that never comes cannot keep the camera drawing for ever.
        // OT3-2084: and until the tile is whole: a pipeline that nobody needed before compiles off the main
        // thread (OT3-1789) and its draws are skipped meanwhile, often for longer than the three frames.
        constexpr int kMaxFramesHeld = 1200;
        if ((MWRender::WebGpu::holdOneShotRtt() || MWRender::WebGpu::rttIncomplete(node->getCamera(nullptr)))
            && node->mFramesHeld < kMaxFramesHeld)
        {
            ++node->mFramesHeld;
            traverse(node, nv);
            return;
        }
#endif
        // Counted DOWN rather than flipped off after one visit, so a first traversal that did
        // not actually draw (a lazily created FBO under WebGL) does not cost the map its only
        // chance. mActive is kept because the cleanup pass in cleanupCameras() keys off it.
        if (node->mFramesLeft > 0)
            node->mFramesLeft--;
        else
        {
            node->setNodeMask(0);
            node->mActive = false;
        }

        // Rtt-nodes do not forward update traversal to their cameras so we can traverse safely.
        // Traverse in case there are nested callbacks.
        traverse(node, nv);
    }

}
