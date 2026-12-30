#ifndef GAME_MWWORLD_SCENE_H
#define GAME_MWWORLD_SCENE_H

#include <osg/Object>
#include <osg/Vec2i>
#include <osg/Vec4i>
#include <osg/ref_ptr>

#include "arrivalbehindmenu.hpp"
#include "gridarrival.hpp"
#include "loginarrival.hpp"
#include "positioncellgrid.hpp"
#include "simanchorgrid.hpp"
#include "roomentry.hpp"
#include "simanchorqueue.hpp"
#include "ptr.hpp"

#include <memory>
#include <optional>
#include <set>
#include <string>
#include <variant>
#include <vector>

#include <components/esm/exteriorcelllocation.hpp>
#include <components/esm/refid.hpp>
#include <components/misc/constants.hpp>

#include "../mwmp/areaprefetch.hpp"
#include "../mwmp/bodyahead.hpp"
#include "../mwmp/walkahead.hpp"
#include "../mwmp/kithold.hpp"

namespace osg
{
    class Vec3f;
    class Stats;
}

namespace ESM
{
    struct Position;
}

namespace Files
{
    class Collections;
}

namespace Loading
{
    class Listener;
}

namespace DetourNavigator
{
    struct Navigator;
    class UpdateGuard;
}

namespace MWRender
{
    class SkyManager;
    class RenderingManager;
}

namespace MWPhysics
{
    class PhysicsSystem;
}

namespace SceneUtil
{
    class WorkItem;
}

namespace MWWorld
{
    class Player;
    class CellStore;
    class CellPreloader;
    class World;

    enum class RotationOrder
    {
        direct,
        inverse
    };

    class Scene
    {
    public:
        using CellStoreCollection = std::set<CellStore*, std::less<>>;

#ifdef __EMSCRIPTEN__
        // OT3-1697: see MWBase::World::prefetchDestination.
        void prefetchDestination(const ESM::RefId& cellId, const osg::Vec3f& pos, bool whole);
        void prefetchArrival(const ESM::RefId& cellId, const osg::Vec3f& pos);
        void prefetchBodies(
            const std::vector<ESM::RefId>& records, const std::vector<ESM::RefId>& worn, const std::string& key);
        bool bodyMade(const std::string& key); // see MWBase::World
        /// The player waits in MWMP::kBootRoom, until the next cell load: nothing around it is worth fetching.
        void setBootRoom() { mBootRoom = true; }
        void prefetchShown(const std::vector<ESM::RefId>& items); // see MWBase::World
        bool playerKitHere();
#endif

    private:
        /// Finding 2788: a login, and the script on \a ref would lock or hide something for good if it heard of an arrival.
        bool loginCosts(const Ptr& ref) const;

        struct ChangeCellGridRequest
        {
            osg::Vec3f mPosition;
            ESM::ExteriorCellLocation mCellIndex;
            bool mChangeEvent;
        };

        CellStore* mCurrentCell; // the cell the player is in
        CellStoreCollection mActiveCells;
        bool mCellChanged;
        LoginArrival mLoginArrival; // a multiplayer page only
        RoomEntry<ESM::RefId, ESM::RefNum> mRoomEntry; // sim peer only
        bool mCellLoaded = false;
        MWWorld::World& mWorld;
        MWPhysics::PhysicsSystem* mPhysics;
        MWRender::RenderingManager& mRendering;
        DetourNavigator::Navigator& mNavigator;
        std::unique_ptr<CellPreloader> mPreloader;
        float mCellLoadingThreshold;
        float mPreloadDistance;
        float mSelfStateAge = 0.f; // seconds since updateSelfStates
        bool mPreloadEnabled;

        bool mPreloadExteriorGrid;
        bool mPreloadDoors;
        bool mPreloadFastTravel;
        float mPredictionTime;
        float mLowestPoint;

        int mHalfGridSize = Constants::CellGridRadius;

        osg::Vec3f mLastPlayerPos;

        std::vector<ESM::RefNum> mPagedRefs;

        std::vector<osg::ref_ptr<SceneUtil::WorkItem>> mWorkItems;

        std::optional<ChangeCellGridRequest> mChangeCellGridRequest;
        GridArrival<CellStore> mArrival; // empty unless ?gridsteps=1
        void endArrival(bool whole = false);
        ArrivalBehindMenu<ESM::RefNum> mArrivalBehindMenu; // finding 2664, a multiplayer page only

        void insertCell(CellStore& cell, Loading::Listener* loadingListener,
            const DetourNavigator::UpdateGuard* navigatorUpdateGuard);

        osg::Vec2i mCurrentGridCenter;

        // MP SIMULATION ANCHORS. Vanilla keeps ONE grid of active cells, centred on the player,
        // and unloads everything else — so a headless sim peer could only ever simulate the one
        // place its avatar stood. Serving players spread across the world then meant one ~450 MB
        // peer process PER occupied cell, which does not scale past a handful of players.
        //
        // These are extra centres the server asks this process to keep active. Cells within
        // mHalfGridSize of ANY anchor stay loaded; actors near any anchor keep processing. The
        // marginal cost of an anchor is that region's cells (meshes, collision, navmesh) rather
        // than a whole second engine, because the ESM store and every subsystem are shared.
        // Empty of anchors — every normal client — this is exactly vanilla behaviour.
        //
        // TWO REPRESENTATIONS, ONE SOURCE. The server sends WORLD POSITIONS (each player's
        // live pose). mSimAnchorGrid keeps them raw for the mechanics range checks —
        // 7168 units around each player, exactly what a single-player client gets. The grid
        // coordinates derived from them drive cell LOADING (mSimAnchors), and only a change
        // in the DERIVED set re-runs the grid: positions move every tick, and rebuilding the
        // grid every resend for no reason is the one expensive mistake this split prevents.
        // The old cell-centre form covered the anchored cell but reached only ~3072 units
        // into any neighbour (centre-to-corner is 5793 against a 7168 range), leaving a ring
        // of loaded-but-frozen cells — the same bug class the anchors exist to fix.
        // OT3-288: the positions live in a cell-bucketed grid, so a range gate looks at the
        // anchors near an actor instead of looping over every anchor for every actor.
        SimAnchorGrid mSimAnchorGrid;
        std::vector<osg::Vec2i> mSimAnchors;

        // IDLE anchors (OT3-288): exterior cells the server still holds after their last player
        // left (anchorIdleSec), sent flagged `idle`. Each keeps ONLY its own cell loaded: no 3x3
        // around it, no navmesh grid of its own, and no processing range (its position is not in
        // mSimAnchorGrid), so a held street costs one loaded cell and no per-frame work. The hold
        // still does its job -- a player stepping back out finds that cell loaded, its actors
        // where they were -- and becomes a full live anchor again the moment they do.
        std::vector<osg::Vec2i> mSimIdleCells;

        // OT3-500 RING COST: with OPENMW_MP_RING_MARGIN > 0, the exact cells the live anchors
        // load (SimAnchorGrid::ringCells: each anchor's cell plus the neighbours within the
        // margin), used in place of "the 3x3 around each of mSimAnchors". Empty = margin off.
        std::vector<osg::Vec2i> mSimRingCells;
        bool simRingCovers(int x, int y, int halfGridSize) const;

        // Interiors held for the server, by cell name. An interior has NO grid coordinate, so
        // it cannot be expressed in mSimAnchors — which is why a peer used to be able to
        // simulate an interior only by standing in it, and why Morrowind's opening (entirely
        // indoors) had no simulator at all unless the peer happened to be in that exact room.
        // These are kept loaded and their actors keep processing regardless of where this
        // process's own player stands, exactly like an exterior anchor.
        std::vector<ESM::RefId> mSimAnchorInteriors;

        // Cells the anchors want that are not loaded yet (OT3-123): drained a few per frame by
        // update() instead of all at once in setSimAnchors / changeCellGrid. Exteriors are in
        // mSimAnchorWorldspace (the worldspace of the grid change that queued them).
        SimAnchorLoadQueue<ESM::RefId> mSimAnchorQueue;
        ESM::RefId mSimAnchorWorldspace;
        void loadSimAnchorQueue();

        // Load and unload cells as necessary to create a cell grid with "X" and "Y" in the center
        void changeCellGrid(const osg::Vec3f& pos, ESM::ExteriorCellLocation playerCellIndex, bool changeEvent = true);

        void requestChangeCellGrid(const osg::Vec3f& position, const osg::Vec2i& cell, bool changeEvent = true);

        void preloadCells(float dt);
#ifdef __EMSCRIPTEN__
        /// OT3-3253: does this frame's part of a grid change on foot. False: nothing left to do in parts, change it now.
        bool arriveInParts(const ChangeCellGridRequest& request);
        // The browser build's preloader runs inline (no worker threads), so it is off. Instead the
        // page is told which model files the nearby door destinations and exterior cells will need,
        // and fetches their bytes in the background; the cell is still built when it is entered.
        std::set<ESM::RefId> mPrefetchedCells;
        void prefetchNearbyFiles(const osg::Vec3f& playerPos, const osg::Vec3f& predictedPos, float dt);
        MWMP::WalkAhead mWalkAhead; // finding 1662
        // urgent (OT3-482): the cell being loaded now; named again even if named before.
        void prefetchCellFiles(CellStore& cell, bool urgent = false);
        // OT3-762: every cell a grid load around `pos` reads (the grid, then the cells the distant
        // terrain takes, mwmp/gridloadcells.hpp); mode as postPrefetch in scene.cpp. Urgent (1): one
        // message to the page. Background: queued, a few cells a tick (prefetchQueuedCells).
        void prefetchGridArea(const osg::Vec3f& pos, const ESM::ExteriorCellLocation& centre, int halfGrid, int mode,
            const std::optional<ESM::RefId>& trip = {}, bool whole = true);
        // mCell of an entry: an exterior's location, or an interior's id (a trip into one).
        using AreaCell = std::variant<ESM::ExteriorCellLocation, ESM::RefId>;
        MWMP::AreaPrefetch<AreaCell, ESM::RefId> mAreaPrefetch;
        // WHAT THE PLAYER MAY DO ANY MOMENT, looked at every few seconds: a login's restore, a spell learnt, an amulet
        // bought, a mark set are all seen in time. Each thing is named once a session.
        void prefetchPlayer();
        float mPlayerTimer = 5.f; // not in the arrival's own frames
        // Their magic takes them somewhere: Recall to the mark (OT3-1697), an Intervention to the nearest shrine or
        // fort (finding 930). False: the nearest one is not found yet.
        bool prefetchMagicTrips(const std::set<ESM::RefId>& effects);
        // Findings 928, 929, 931, 932: gear, spell effects, summoned creatures, the werewolf, whom this cell's scripts and
        // casters bring. In idle time (postPrefetch mode 6).
        void prefetchIdle(const std::set<ESM::RefId>& effects);
        void addSummoned(const ESM::RefId& effect, std::vector<std::string_view>& models);
        void addBrought(CellStore& cell, std::vector<std::string_view>& models);
        std::set<ESM::RefId> mIdleNamed; // items, effects, records
        MWMP::BodyAhead<osg::ref_ptr<const osg::Object>> mBodyAhead; // OT3-3712
        // Made once: getModelInstance keeps the skeletons it has used. If the body was not shown after all, the next pays.
        std::set<std::string, std::less<>> mBodySkeletons;
        std::set<const CellStore*> mIdleCells; // the active cells addBrought has looked through
        int mIdleRound = 0;
        MWMP::KitHold<ESM::RefId> mKitHold;
        bool mBootRoom = false;
        void prefetchQueuedCells();
        void collectAreaCell(
            const AreaCell& location, bool ring, bool remember, std::set<std::string>& seen, std::string& out);
        // Appends the files a cell's load reads to `out`, one per line, each once (`seen`).
        void collectCellFiles(CellStore& cell, bool pagedOnly, std::set<std::string>& seen, std::string& out);
        // Finding 1766: these go to the page, and after them the gear their people may have rolled, each file once.
        void postCellFiles(const std::string& files, int mode);
        std::vector<std::string_view> mGearModels;
        std::set<std::string> mGearNamed;
#endif
        void preloadTeleportDoorDestinations(const osg::Vec3f& playerPos, const osg::Vec3f& predictedPos);
        void preloadExteriorGrid(const osg::Vec3f& playerPos, const osg::Vec3f& predictedPos);
        void preloadFastTravelDestinations(
            const osg::Vec3f& playerPos, std::vector<PositionCellGrid>& exteriorPositions);
        void preloadCellWithSurroundings(MWWorld::CellStore& cell);
        void preloadCell(MWWorld::CellStore& cell);
        void preloadTerrain(const osg::Vec3f& pos, ESM::RefId worldspace, bool sync = false);

        osg::Vec4i gridCenterToBounds(const osg::Vec2i& centerCell) const;
        osg::Vec2i getNewGridCenter(const osg::Vec3f& pos, const osg::Vec2i* currentGridCenter = nullptr) const;

        void unloadCell(CellStore* cell, const DetourNavigator::UpdateGuard* navigatorUpdateGuard);
        void loadCell(CellStore& cell, Loading::Listener* loadingListener, bool respawn, const osg::Vec3f& position,
            const DetourNavigator::UpdateGuard* navigatorUpdateGuard);

    public:
        /// Extra simulation anchors to keep active, in addition to the player's own grid.
        /// Server-driven (the sim peer's world server sends the list); empty for a real
        /// client. Exteriors are WORLD POSITIONS (players' live poses); `interiors` are held
        /// by name — an interior has no grid coordinate to anchor on.
        /// `idle` (OT3-288) are exterior positions held only for the idle hold: their own cell
        /// stays loaded, nothing around it, and they do not count for the processing range.
        void setSimAnchors(const std::vector<osg::Vec3f>& anchors, const std::vector<ESM::RefId>& interiors = {},
            const std::vector<osg::Vec3f>& idle = {});

        /// True when `cell` is an interior this process is holding for the server. Actors there
        /// must keep processing however far the local player is, because "distance" is
        /// meaningless across a door.
        bool isAnchoredInterior(const MWWorld::CellStore* cell) const;

        /// OT3-912 (sim peer only): set the one physics water plane from the held cells
        /// (waterplane.hpp): the exterior level while any exterior is held, else `deciding`'s own
        /// water (nullptr: the current cell). Vanilla sets it from each cell it loads.
        /// OT3-913: and one plane per held interior with water, in that interior's own room.
        void syncSimPeerWater(const CellStore* deciding = nullptr);

        /// True when `cell` is within the active grid of the player or any simulation anchor.
        bool isWithinActiveGrids(int x, int y) const;

        /// World-space positions of the simulation anchors, for range checks in mechanics.
        std::vector<osg::Vec3f> getSimAnchorPositions() const;

        /// The same positions bucketed by cell, for per-actor range checks (OT3-288).
        const SimAnchorGrid& getSimAnchorGrid() const { return mSimAnchorGrid; }

        Scene(MWWorld::World& world, MWRender::RenderingManager& rendering, MWPhysics::PhysicsSystem* physics,
            DetourNavigator::Navigator& navigator);

        ~Scene();

        void reloadTerrain();

        /// OT3-2064: asks the scripts of buildings far away which stage is this player's (MWRender::PagedStates).
        void updateSelfStates();

        void playerMoved(const osg::Vec3f& pos);

        /// The cell in the middle of the active grid (outdoors).
        const osg::Vec2i& getCurrentGridCenter() const { return mCurrentGridCenter; }

        void changePlayerCell(CellStore& newCell, const ESM::Position& position, bool adjustPlayerPos);

        CellStore* getCurrentCell();

        const CellStoreCollection& getActiveCells() const;

        bool hasCellChanged() const;
        ///< Has the set of active cells changed, since the last frame?

        /// MWScript's CellChanged for a script on something in \a cell (nullptr: a global script).
        /// On the sim peer a room answers for itself (roomentry.hpp); everything else is hasCellChanged.
        bool hasCellChangedFor(const CellStore* cell) const;

        /// Finding 2788: the page takes a returning character home at the end of this frame (loginarrival.hpp).
        void announceLoginArrival() { mLoginArrival.announced(); }

        /// Finding 2664: the script on \a ref asks MenuMode and is told \a open.
        void scriptAskedMenuMode(const Ptr& ref, bool open);
        /// MWScript's CellChanged for the script on \a ref (empty: a global script).
        bool scriptAskedCellChanged(const Ptr& ref, bool menuOpen);

        bool hasCellLoaded() const { return mCellLoaded; }

        void resetCellLoaded() { mCellLoaded = false; }

        void changeToInteriorCell(
            std::string_view cellName, const ESM::Position& position, bool adjustPlayerPos, bool changeEvent = true);
        ///< Move to interior cell.
        /// @param changeEvent Set cellChanged flag?

        void changeToExteriorCell(
            const ESM::RefId& extCellId, const ESM::Position& position, bool adjustPlayerPos, bool changeEvent = true);
        ///< Move to exterior cell.
        /// @param changeEvent Set cellChanged flag?

        void clear();
        ///< Change into a void

        void markCellAsUnchanged();

        void update(float duration);

        void addObjectToScene(const Ptr& ptr);
        ///< Add an object that already exists in the world model to the scene.

        void removeObjectFromScene(const Ptr& ptr, bool keepActive = false);
        ///< Remove an object from the scene, but not from the world model.

        void addPostponedPhysicsObjects();

        void removeFromPagedRefs(const Ptr& ptr);

        bool isPagedRef(const Ptr& ptr) const;

        void updateObjectRotation(const Ptr& ptr, RotationOrder order);
        void updateObjectScale(const Ptr& ptr);

        bool isCellActive(const CellStore& cell);

        void preload(const std::string& mesh, bool useAnim = false);

        void testExteriorCells();
        void testInteriorCells();

        void reportStats(unsigned int frameNumber, osg::Stats& stats) const;
    };
}

#endif
