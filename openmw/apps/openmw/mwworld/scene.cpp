// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#include "scene.hpp"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <limits>

#include <BulletCollision/CollisionDispatch/btCollisionObject.h>

#include <components/debug/debuglog.hpp>
#include <components/detournavigator/agentbounds.hpp>
#include <components/detournavigator/debug.hpp>
#include <components/detournavigator/heightfieldshape.hpp>
#include <components/detournavigator/navigator.hpp>
#include <components/detournavigator/updateguard.hpp>
#include <components/esm/esmterrain.hpp>
#include <components/esm/records.hpp>
#include <components/esm3/loadcell.hpp>
#include <components/esm3/loadligh.hpp>
#include <components/esm3/loadscpt.hpp>
#include <components/loadinglistener/loadinglistener.hpp>
#include <components/misc/convert.hpp>
#include <components/misc/crosstiming.hpp>
#include <components/misc/notanumber.hpp>
#include <components/misc/pathhelpers.hpp>
#include <components/misc/resourcehelpers.hpp>
#include <components/vfs/manager.hpp>
#include <components/resource/keyframemanager.hpp>
#include <components/resource/resourcesystem.hpp>
#include <components/resource/scenemanager.hpp>
#include <components/sceneutil/keyframe.hpp>
#include <components/sceneutil/positionattitudetransform.hpp>
#include <components/settings/values.hpp>
#include <components/terrain/terraingrid.hpp>
#include <components/vfs/pathutil.hpp>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#include <set>
#endif

#include "../mwbase/environment.hpp"
#include "../mwbase/luamanager.hpp"
#include "../mwbase/mechanicsmanager.hpp"
#include "../mwbase/scriptmanager.hpp"
#include "../mwbase/soundmanager.hpp"
#include "../mwbase/windowmanager.hpp"
#include "../mwbase/world.hpp"

#include "../mwmechanics/npcstats.hpp"
#include "../mwmechanics/spelleffects.hpp"
#include "../mwmechanics/summoning.hpp"

#include "../mwrender/actorutil.hpp"
#include "../mwrender/landmanager.hpp"
#include "../mwrender/npcanimation.hpp"
#include "../mwrender/postprocessor.hpp"
#include "../mwrender/renderingmanager.hpp"

#include "../mwmp/clientnavmesh.hpp"
#include "../mwmp/gridloadcells.hpp"
#include "../mwmp/levelledprefetch.hpp"
#include "../mwmp/navrooms.hpp"
#include "../mwmp/phases.hpp"
#include "../mwmp/puppets.hpp"
#include "../mwmp/scriptplaces.hpp"
#include "../mwphysics/actor.hpp"
#include "../mwphysics/heightfield.hpp"
#include "../mwphysics/object.hpp"
#include "../mwphysics/physicssystem.hpp"

#include "../mwworld/actionteleport.hpp"

#include "cellpreloader.hpp"
#include "cellstore.hpp"
#include "cellvisitors.hpp"
#include "class.hpp"
#include "containerstore.hpp"
#include "esmstore.hpp"
#include "inventorystore.hpp"
#include "localscripts.hpp"
#include "manualref.hpp"
#include "player.hpp"
#include "waterplane.hpp"
#include "worldimp.hpp"

namespace
{
    // OT3-500: OPENMW_MP_RING_MARGIN (world units) from the sim peer supervisor; 0/absent = the
    // full 3x3 around each anchor. Read once: the server sets it at spawn and never changes it.
    float simRingMargin()
    {
        static const float margin = [] {
            const char* v = std::getenv("OPENMW_MP_RING_MARGIN");
            if (v == nullptr)
                return 0.f;
            const float m = std::strtof(v, nullptr);
            return std::isfinite(m) && m > 0.f ? m : 0.f;
        }();
        return margin;
    }

    using MWWorld::RotationOrder;

    osg::Quat makeActorOsgQuat(const ESM::Position& position)
    {
        return osg::Quat(position.rot[2], osg::Vec3(0, 0, -1));
    }

    osg::Quat makeInversedOrderObjectOsgQuat(const ESM::Position& position)
    {
        const float xr = position.rot[0];
        const float yr = position.rot[1];
        const float zr = position.rot[2];

        return osg::Quat(xr, osg::Vec3(-1, 0, 0)) * osg::Quat(yr, osg::Vec3(0, -1, 0))
            * osg::Quat(zr, osg::Vec3(0, 0, -1));
    }

    osg::Quat makeInverseNodeRotation(const MWWorld::Ptr& ptr)
    {
        const auto& pos = ptr.getRefData().getPosition();
        return ptr.getClass().isActor() ? makeActorOsgQuat(pos) : makeInversedOrderObjectOsgQuat(pos);
    }

    osg::Quat makeDirectNodeRotation(const MWWorld::Ptr& ptr)
    {
        const auto& pos = ptr.getRefData().getPosition();
        return ptr.getClass().isActor() ? makeActorOsgQuat(pos) : Misc::Convert::makeOsgQuat(pos);
    }

    osg::Quat makeNodeRotation(const MWWorld::Ptr& ptr, RotationOrder order)
    {
        if (order == RotationOrder::inverse)
            return makeInverseNodeRotation(ptr);
        return makeDirectNodeRotation(ptr);
    }

    void setNodeRotation(const MWWorld::Ptr& ptr, MWRender::RenderingManager& rendering, const osg::Quat& rotation)
    {
        if (ptr.getRefData().getBaseNode())
            rendering.rotateObject(ptr, rotation);
    }

    VFS::Path::Normalized getModel(const MWWorld::Ptr& ptr)
    {
        if (Misc::ResourceHelpers::isHiddenMarker(ptr.getCellRef().getRefId()))
            return {};
        return ptr.getClass().getCorrectedModel(ptr);
    }

    // OT3-1676: ONE CELL CROSSING, TIMED (changeCellGrid / changeToInteriorCell). Wall ms, the
    // StreamFS stall the crossing waited (the page's StreamFS.stats().stallMs, read twice per
    // crossing), and the exclusive ms of NIF template misses, image misses and physics/navmesh
    // inserts (Misc::CrossTiming). Published to globalThis.__omwCross as running totals; the page
    // turns their 5 s deltas into crossMs= crossSfs= crossNif= crossTex= crossPhys= and OT3-2405's. A nested
    // change (changeToExteriorCell -> changeCellGrid) is part of the outer crossing.
    double crossSfsStallMs()
    {
#ifdef __EMSCRIPTEN__
        return EM_ASM_DOUBLE({
            var S = globalThis.StreamFS;
            if (!S || typeof S.stats !== 'function')
                return 0;
            return +(S.stats().stallMs) || 0;
        });
#else
        return 0.0;
#endif
    }

    class CrossingTimer
    {
    public:
        /// \a part: one of the frames before the change (OT3-3253). Its time counts, the crossing is counted at the change.
        explicit CrossingTimer(std::string to, bool part = false)
            : mOwn(Misc::CrossTiming::begin())
            , mPart(part)
            , mTo(std::move(to))
        {
            if (!mOwn)
                return;
            mStart = Misc::CrossTiming::Clock::now();
            mSfs0 = crossSfsStallMs();
        }
        ~CrossingTimer()
        {
            if (!mOwn)
                return;
            Misc::CrossTiming::end();
            const double ms
                = std::chrono::duration<double, std::milli>(Misc::CrossTiming::Clock::now() - mStart).count();
            const double sfs = std::max(0.0, crossSfsStallMs() - mSfs0);
            const double* phase = Misc::CrossTiming::state().mMs;
            // OT3-1697: one line a load, so a door or a trip can be read from the log. The telemetry has only sums.
            Log(Debug::Info) << "[cell] load to=" << mTo << " ms=" << static_cast<int>(ms)
                             << " sfsStallMs=" << static_cast<int>(sfs)
                             << " nifMs=" << static_cast<int>(phase[Misc::CrossTiming::Nif])
                             << " texMs=" << static_cast<int>(phase[Misc::CrossTiming::Tex])
                             << " physMs=" << static_cast<int>(phase[Misc::CrossTiming::Phys])
                             << " landMs=" << static_cast<int>(phase[Misc::CrossTiming::Land])
                             << " pageMs=" << static_cast<int>(phase[Misc::CrossTiming::Page])
                             << " objMs=" << static_cast<int>(phase[Misc::CrossTiming::Obj])
                             << " actMs=" << static_cast<int>(phase[Misc::CrossTiming::Act])
                             << " outMs=" << static_cast<int>(phase[Misc::CrossTiming::Out])
                             << " scrMs=" << static_cast<int>(phase[Misc::CrossTiming::Screen])
                             << " nameMs=" << static_cast<int>(phase[Misc::CrossTiming::Names])
                             << " refMs=" << static_cast<int>(phase[Misc::CrossTiming::Refs])
                             << " navMs=" << static_cast<int>(phase[Misc::CrossTiming::Nav])
                             << " mapMs=" << static_cast<int>(phase[Misc::CrossTiming::Map]);
#ifdef __EMSCRIPTEN__
            EM_ASM(
                {
                    var c = globalThis.__omwCross || (globalThis.__omwCross = {});
                    if ($11)
                        c.parts = (c.parts || 0) + 1;
                    else
                        c.n = (c.n || 0) + 1;
                    c.ms = (c.ms || 0) + $0;
                    c.sfs = (c.sfs || 0) + $1;
                    c.nif = (c.nif || 0) + $2;
                    c.tex = (c.tex || 0) + $3;
                    c.phys = (c.phys || 0) + $4;
                    c.land = (c.land || 0) + $5;
                    c.page = (c.page || 0) + $6;
                    c.obj = (c.obj || 0) + $7;
                    c.act = (c.act || 0) + $8;
                    c.out = (c.out || 0) + $9;
                    c.scr = (c.scr || 0) + $10;
                    c.t = performance.now();
                },
                ms, sfs, phase[Misc::CrossTiming::Nif], phase[Misc::CrossTiming::Tex],
                phase[Misc::CrossTiming::Phys], phase[Misc::CrossTiming::Land], phase[Misc::CrossTiming::Page],
                phase[Misc::CrossTiming::Obj], phase[Misc::CrossTiming::Act], phase[Misc::CrossTiming::Out],
                phase[Misc::CrossTiming::Screen], mPart ? 1 : 0);
#else
            (void)ms;
            (void)sfs;
            (void)phase;
#endif
        }
        CrossingTimer(const CrossingTimer&) = delete;
        CrossingTimer& operator=(const CrossingTimer&) = delete;

    private:
        bool mOwn;
        bool mPart;
        Misc::CrossTiming::Clock::time_point mStart;
        double mSfs0 = 0.0;
        std::string mTo;
    };

    // Null node meant to distinguish objects that aren't in the scene from paged objects
    // TODO: find a more clever way to make paging exclusion more reliable?
    static osg::ref_ptr<SceneUtil::PositionAttitudeTransform> pagedNode = new SceneUtil::PositionAttitudeTransform;

    void addObject(const MWWorld::Ptr& ptr, const MWWorld::World& world, const std::vector<ESM::RefNum>& pagedRefs,
        MWPhysics::PhysicsSystem& physics, MWRender::RenderingManager& rendering)
    {
        if (ptr.getRefData().getBaseNode() || physics.getActor(ptr))
        {
            Log(Debug::Warning) << "Warning: Tried to add " << ptr.getCellRef().getRefId() << " to the scene twice";
            return;
        }

        // Finding 1513: whatever is put into the scene comes through here. One thing with a place or a size that is
        // not a number makes the whole scene infinite (findings 1398, 1511). Both callers say it and go on without it.
        if (!Misc::usable3(ptr.getRefData().getPosition().asVec3())
            || !Misc::usable3(ptr.getRefData().getPosition().asRotationVec3())
            || !Misc::usable(ptr.getCellRef().getScale()))
            throw std::runtime_error("Refused, not a number: its place, its turn or its size");

        const Misc::CrossTiming::Scope crossBody(
            ptr.getClass().isActor() ? Misc::CrossTiming::Act : Misc::CrossTiming::Obj); // OT3-2405
        const VFS::Path::Normalized model = getModel(ptr);
        const auto rotation = makeDirectNodeRotation(ptr);

        ESM::RefNum refnum = ptr.getCellRef().getRefNum();
        const bool paged
            = refnum.hasContentFile() && std::binary_search(pagedRefs.begin(), pagedRefs.end(), refnum);
        if (!paged)
            ptr.getClass().insertObjectRendering(ptr, model, rendering);
        else
            ptr.getRefData().setBaseNode(pagedNode);
        setNodeRotation(ptr, rendering, rotation);

        if (ptr.getClass().useAnim())
            MWBase::Environment::get().getMechanicsManager()->add(ptr);

        if (ptr.getClass().isActor())
            rendering.addWaterRippleEmitter(ptr);
        else
            rendering.addWaterfall(ptr, model.value()); // OT3-1257: a paged one as well

        // Restore effect particles
        world.applyLoopingParticles(ptr);

        if (!model.empty())
        {
            Misc::CrossTiming::Scope crossPhys(Misc::CrossTiming::Phys); // OT3-1676
            ptr.getClass().insertObject(ptr, model, rotation, physics);
        }

        MWBase::Environment::get().getLuaManager()->objectAddedToScene(ptr);
    }

    void addObject(const MWWorld::Ptr& ptr, MWWorld::World& world, const MWPhysics::PhysicsSystem& physics,
        float& lowestPoint, bool isInterior, DetourNavigator::Navigator& navigator,
        const DetourNavigator::UpdateGuard* navigatorUpdateGuard = nullptr)
    {
        const MWWorld::CellStore* const cell = ptr.getCell();
        const bool inNavmesh = MWMP::inNavmesh(MWMP::isSimPeer(), cell->getCell()->isExterior(), cell); // finding 1751
        if (const auto object = physics.getObject(ptr))
        {
            // Find the lowest point of this collision object in world space from its AABB if interior
            // this point is used to determine the infinite fall cutoff from lowest point in the cell
            if (isInterior)
            {
                btVector3 aabbMin;
                btVector3 aabbMax;
                const auto transform = object->getTransform();
                object->getShapeInstance()->mCollisionShape->getAabb(transform, aabbMin, aabbMax);
                lowestPoint = std::min(lowestPoint, static_cast<float>(aabbMin.z()));
            }

            const DetourNavigator::ObjectTransform objectTransform{ ptr.getRefData().getPosition(),
                ptr.getCellRef().getScale() };

            if (!inNavmesh)
                return;

            if (ptr.getClass().isDoor() && !ptr.getCellRef().getTeleport())
            {
                btVector3 aabbMin;
                btVector3 aabbMax;
                object->getShapeInstance()->mCollisionShape->getAabb(btTransform::getIdentity(), aabbMin, aabbMax);

                const auto center = (aabbMax + aabbMin) * 0.5f;

                const auto distanceFromDoor = world.getMaxActivationDistance() * 0.5f;
                const auto toPoint = aabbMax.x() - aabbMin.x() < aabbMax.y() - aabbMin.y()
                    ? btVector3(distanceFromDoor, 0, 0)
                    : btVector3(0, distanceFromDoor, 0);

                const auto transform = object->getTransform();
                const btTransform closedDoorTransform(
                    Misc::Convert::makeBulletQuaternion(ptr.getCellRef().getPosition()), transform.getOrigin());

                const auto start = Misc::Convert::makeOsgVec3f(closedDoorTransform(center + toPoint));
                const auto startPoint = physics.castRay(start, start - osg::Vec3f(0, 0, 1000), { ptr }, {},
                    MWPhysics::CollisionType_World | MWPhysics::CollisionType_HeightMap
                        | MWPhysics::CollisionType_Water);
                const auto connectionStart = startPoint.mHit ? startPoint.mHitPos : start;

                const auto end = Misc::Convert::makeOsgVec3f(closedDoorTransform(center - toPoint));
                const auto endPoint = physics.castRay(end, end - osg::Vec3f(0, 0, 1000), { ptr }, {},
                    MWPhysics::CollisionType_World | MWPhysics::CollisionType_HeightMap
                        | MWPhysics::CollisionType_Water);
                const auto connectionEnd = endPoint.mHit ? endPoint.mHitPos : end;

                navigator.addObject(DetourNavigator::ObjectId(object),
                    DetourNavigator::DoorShapes(
                        object->getShapeInstance(), objectTransform, connectionStart, connectionEnd),
                    transform, navigatorUpdateGuard);
            }
            // OT3-208: the navmesh is shared by every phase, so a phase-only object stays out
            // of it: other phases path straight through, and its own phase walks around it by
            // collision (World::phaseTagChanged keeps this in step on a retag).
            else if (object->getShapeInstance()->mVisualCollisionType == Resource::VisualCollisionType::None
                && !MWMP::phaseMaskOf(ptr.getCellRef().getRefNum()).any())
            {
                navigator.addObject(DetourNavigator::ObjectId(object),
                    DetourNavigator::ObjectShapes(object->getShapeInstance(), objectTransform), object->getTransform(),
                    navigatorUpdateGuard);
            }
        }
        else if (physics.getActor(ptr))
            world.updateNavigatorAgent(ptr);
    }

    struct InsertVisitor
    {
        MWWorld::CellStore& mCell;
        Loading::Listener* mLoadingListener;

        std::vector<MWWorld::Ptr> mToInsert;

        InsertVisitor(MWWorld::CellStore& cell, Loading::Listener* loadingListener);

        bool operator()(const MWWorld::Ptr& ptr);

        template <class AddObject>
        void insert(AddObject&& addObject);
    };

    InsertVisitor::InsertVisitor(MWWorld::CellStore& cell, Loading::Listener* loadingListener)
        : mCell(cell)
        , mLoadingListener(loadingListener)
    {
    }

    bool InsertVisitor::operator()(const MWWorld::Ptr& ptr)
    {
        // do not insert directly as we can't modify the cell from within the visitation
        // CreatureLevList::insertObjectRendering may spawn a new creature
        mToInsert.push_back(ptr);
        return true;
    }

    template <class AddObject>
    void InsertVisitor::insert(AddObject&& addObject)
    {
        for (MWWorld::Ptr& ptr : mToInsert)
        {
            if (!ptr.mRef->isDeleted() && ptr.getRefData().isEnabled())
            {
                try
                {
                    addObject(ptr);
                }
                catch (const std::exception& e)
                {
                    Log(Debug::Error) << "failed to render '" << ptr.getCellRef().getRefId() << "': " << e.what();
                }
            }

            if (mLoadingListener != nullptr)
                mLoadingListener->increaseProgress(1);
        }
    }

    int getCellPositionDistanceToOrigin(const std::pair<int, int>& cellPosition)
    {
        return std::abs(cellPosition.first) + std::abs(cellPosition.second);
    }

    bool isCellInCollection(ESM::ExteriorCellLocation cellIndex, MWWorld::Scene::CellStoreCollection& collection)
    {
        for (auto* cell : collection)
        {
            assert(cell->getCell()->isExterior());
            if (cellIndex == cell->getCell()->getExteriorCellLocation())
                return true;
        }
        return false;
    }

#ifdef __EMSCRIPTEN__
    constexpr double kAreaPrefetchBudgetMs = 3.0; // Scene::prefetchQueuedCells, per call

    // OT3-3253: ?gridsteps=1. Off until s2227 has measured it on foot.
    bool gridInSteps()
    {
        static const bool on
            = EM_ASM_INT({ return new RegExp('[?&]gridsteps=1(?:&|#|$)').test(location.search) ? 1 : 0; }) != 0;
        return on;
    }

    // To the page (index.html __omwPrefetch -> StreamFS.prefetchPaths). mode 0: background (a
    // cell the player may enter); 1: urgent (the load that is starting now, OT3-482); 2:
    // background, the surroundings of a nearby door's exterior destination (OT3-762; the page
    // drops these under ?pfarea=0, for an A/B on one bake); 3: background, where a trip or a Recall
    // may take the player (OT3-1697; ?pftravel=0 drops these); 4: urgent, the place a returning
    // character is about to be put in (OT3-2220; Module.__omwArrived says when all of it is here); 5: urgent, a
    // body about to be shown (Scene::prefetchBodies; Module.__omwBodyHere); 6: idle, after everything else and one
    // file at a time, what the player may need any moment; 7: idle too, but first: it lies in an open window
    // (OT3-2369; ?idleahead=0 drops both); 8: background, what a levelled list may give to those who stand in a cell
    // named before it (Scene::postCellFiles; ?gearahead=0 drops these).
    void postPrefetch(const std::string& files, int mode)
    {
        if (!files.empty())
            EM_ASM({ if (Module.__omwPrefetch) Module.__omwPrefetch(UTF8ToString($0), $1); }, files.c_str(), mode);
    }

    // What a piece of clothing or armour, a weapon or a torch adds to the body that wears it.
    // `arms`: the parts seen in first person too.
    void addWornModels(const MWWorld::ESMStore& store, const ESM::RefId& item, bool female,
        std::vector<std::string_view>& models, bool arms = false)
    {
        const auto addParts = [&](const std::vector<ESM::PartReference>& parts) {
            for (const ESM::PartReference& partRef : parts)
            {
                const bool useFemale = (female && !partRef.mFemale.empty()) || (!female && partRef.mMale.empty());
                const ESM::RefId& name = useFemale ? partRef.mFemale : partRef.mMale;
                if (const ESM::BodyPart* part = store.get<ESM::BodyPart>().search(name))
                    models.push_back(part->mModel.getOriginal());
                if (!arms || name.empty())
                    continue;
                if (const ESM::BodyPart* part
                    = store.get<ESM::BodyPart>().search(ESM::RefId::stringRefId(name.getRefIdString() + ".1st")))
                    models.push_back(part->mModel.getOriginal());
            }
        };
        if (const ESM::Clothing* c = store.get<ESM::Clothing>().search(item))
            addParts(c->mParts.mParts);
        else if (const ESM::Armor* a = store.get<ESM::Armor>().search(item))
            addParts(a->mParts.mParts);
        else if (const ESM::Weapon* w = store.get<ESM::Weapon>().search(item))
            models.push_back(w->mModel.getOriginal());
        else if (const ESM::Light* l = store.get<ESM::Light>().search(item))
            models.push_back(l->mModel.getOriginal());
    }

    // The models one reference loads when it is put into the scene.
    void collectRefModels(
        const MWWorld::ESMStore& store, const MWWorld::ConstPtr& ptr, std::vector<std::string_view>& models)
    {
        ptr.getClass().getModelsToPreload(ptr, models);
        // OT3-1089: A LEVELLED CREATURE REF HAS NO MODEL until the cell loads and the roll picks
        // one (on the sim peer, then on every client as its puppet), so the creatures of the
        // 132 levelled refs around Seyda Neen were blocking misses on arrival, never named.
        // Every creature the list can roll is named (mwmp/levelledprefetch.hpp).
        if (ptr.getType() == ESM::CreatureLevList::sRecordId)
        {
            const auto& lists = store.get<ESM::CreatureLevList>();
            const auto& creatures = store.get<ESM::Creature>();
            MWMP::forEachLevelledLeaf(
                ptr.getCellRef().getRefId(),
                [&](const ESM::RefId& id, const auto& visit) {
                    const ESM::CreatureLevList* list = lists.search(id);
                    if (list == nullptr)
                        return false;
                    for (const auto& item : list->mList)
                        visit(item.mId);
                    return true;
                },
                [&](const ESM::RefId& id) {
                    if (const ESM::Creature* creature = creatures.search(id))
                        models.push_back(creature->mModel.getOriginal());
                });
        }
        // OT3-1697: getModelsToPreload names the skeleton of a man for every race that is not a beast, and never
        // the swimming animation every Argonian loads (npcanimation.cpp).
        if (ptr.getType() == ESM::NPC::sRecordId)
        {
            const ESM::NPC* npc = ptr.get<ESM::NPC>()->mBase;
            const ESM::Race* race = store.get<ESM::Race>().search(npc->mRace);
            const bool beast = race != nullptr && (race->mData.mFlags & ESM::Race::Beast);
            // The settings carry the folder, the records' models do not.
            if (!beast && (npc->mFlags & ESM::NPC::Female))
                models.push_back(
                    Misc::ResourceHelpers::meshPathForESM3(Settings::models().mBaseanimfemale.get().value()));
            else if (beast && npc->mRace.contains("argonian"))
                models.push_back(
                    Misc::ResourceHelpers::meshPathForESM3(Settings::models().mXargonianswimkna.get().value()));
        }
        // AN NPC IN A CELL NEVER VISITED HAS NO INVENTORY YET, so getModelsToPreload names no
        // worn parts. Its base inventory's clothing, armour and weapons are what it will wear.
        if (ptr.getType() == ESM::NPC::sRecordId && !ptr.getRefData().getCustomData())
        {
            const ESM::NPC* npc = ptr.get<ESM::NPC>()->mBase;
            const bool female = npc->mFlags & ESM::NPC::Female;
            for (const ESM::ContItem& item : npc->mInventory.mList)
                addWornModels(store, item.mItem, female, models);
        }
    }

    // Finding 1766: WHAT A LEVELLED LIST MAY PUT ON THEM, and the weapon and shield of a creature. addWornModels passes a
    // list over, and what was rolled was read by the frame that showed it. Every leaf: the roll is the simulator's.
    void collectRolledGear(
        const MWWorld::ESMStore& store, const MWWorld::ConstPtr& ptr, std::vector<std::string_view>& models)
    {
        if (ptr.getRefData().getCustomData())
            return; // rolled already: getModelsToPreload has named what it was
        const auto& lists = store.get<ESM::ItemLevList>();
        const auto items = [&](const ESM::RefId& id, const auto& visit) {
            const ESM::ItemLevList* list = lists.search(id);
            if (list == nullptr)
                return false;
            for (const auto& item : list->mList)
                visit(item.mId);
            return true;
        };
        const auto addCreature = [&](const ESM::Creature* creature) {
            if (creature == nullptr || !(creature->mFlags & ESM::Creature::Weapon))
                return;
            const auto add = [&](const ESM::RefId& id) {
                const ESM::Armor* armor = store.get<ESM::Armor>().search(id);
                if (armor != nullptr ? armor->mData.mType == ESM::Armor::Shield
                                     : store.get<ESM::Weapon>().search(id) != nullptr)
                    addWornModels(store, id, false, models);
            };
            for (const ESM::ContItem& item : creature->mInventory.mList)
            {
                add(item.mItem);
                MWMP::forEachLevelledLeaf(item.mItem, items, add);
            }
        };
        if (ptr.getType() == ESM::NPC::sRecordId)
        {
            const ESM::NPC* npc = ptr.get<ESM::NPC>()->mBase;
            const bool female = npc->mFlags & ESM::NPC::Female;
            for (const ESM::ContItem& item : npc->mInventory.mList)
                MWMP::forEachLevelledLeaf(
                    item.mItem, items, [&](const ESM::RefId& id) { addWornModels(store, id, female, models); });
        }
        else if (ptr.getType() == ESM::Creature::sRecordId)
            addCreature(ptr.get<ESM::Creature>()->mBase);
        else if (ptr.getType() == ESM::CreatureLevList::sRecordId)
            MWMP::forEachLevelledLeaf(
                ptr.getCellRef().getRefId(),
                [&](const ESM::RefId& id, const auto& visit) {
                    const ESM::CreatureLevList* list = store.get<ESM::CreatureLevList>().search(id);
                    if (list == nullptr)
                        return false;
                    for (const auto& item : list->mList)
                        visit(item.mId);
                    return true;
                },
                [&](const ESM::RefId& id) { addCreature(store.get<ESM::Creature>().search(id)); });
    }

    // Their files, one a line, for the page; an actor's animation beside its model. `paged`: of a cell past the grid.
    // Object paging draws those from the model itself (objectpaging.cpp, !activeGrid), never from the moving one beside
    // it: r/xsiltstrider.nif was named, r/siltstrider.nif was read with the game stopped (OT3-2405, s2495: 1.8 to 5.3 s,
    // and its pictures after it; the banners and flags of Pelagiad and Vivec the same way).
    void nameModels(const std::vector<std::string_view>& models, std::set<std::string>& seen, std::string& out,
        bool paged = false)
    {
        const VFS::Manager* vfs = MWBase::Environment::get().getResourceSystem()->getVFS();
        for (std::string_view model : models)
        {
            if (model.empty())
                continue;
            VFS::Path::Normalized mesh = Misc::ResourceHelpers::correctMeshPath(VFS::Path::Normalized(model));
            if (!paged)
                mesh = Misc::ResourceHelpers::correctActorModelPath(mesh, vfs);
            if (!seen.insert(mesh.value()).second)
                continue;
            out += mesh.value();
            out += '\n';
            // OT3-1089: an actor's animated model (r/xrust rat.nif) loads its keyframes beside it
            // (r/xrust rat.kf), often from another chunk; no mesh scan names a .kf.
            const std::string_view value = mesh.value();
            if (value.size() > 4 && value.ends_with(".nif"))
            {
                std::string kf(value.substr(0, value.size() - 4));
                kf += ".kf";
                if (vfs->exists(VFS::Path::Normalized(kf)) && seen.insert(kf).second)
                {
                    out += kf;
                    out += '\n';
                }
            }
        }
    }
#endif

    bool removeFromSorted(ESM::RefNum refNum, std::vector<ESM::RefNum>& pagedRefs)
    {
        const auto it = std::lower_bound(pagedRefs.begin(), pagedRefs.end(), refNum);
        if (it == pagedRefs.end() || *it != refNum)
            return false;
        pagedRefs.erase(it);
        return true;
    }

    template <class Function>
    void iterateOverCellsAround(int cellX, int cellY, int range, Function&& f)
    {
        for (int x = cellX - range, lastX = cellX + range; x <= lastX; ++x)
            for (int y = cellY - range, lastY = cellY + range; y <= lastY; ++y)
                f(x, y);
    }

    void sortCellsToLoad(int centerX, int centerY, std::vector<std::pair<int, int>>& cells)
    {
        const auto getDistanceToPlayerCell = [&](const std::pair<int, int>& cellPosition) {
            return std::abs(cellPosition.first - centerX) + std::abs(cellPosition.second - centerY);
        };

        const auto getCellPositionPriority = [&](const std::pair<int, int>& cellPosition) {
            return std::make_pair(getDistanceToPlayerCell(cellPosition), getCellPositionDistanceToOrigin(cellPosition));
        };

        std::sort(cells.begin(), cells.end(), [&](const std::pair<int, int>& lhs, const std::pair<int, int>& rhs) {
            return getCellPositionPriority(lhs) < getCellPositionPriority(rhs);
        });
    }
}

namespace MWWorld
{
    void Scene::removeFromPagedRefs(const Ptr& ptr)
    {
        ESM::RefNum refnum = ptr.getCellRef().getRefNum();
        if (refnum.hasContentFile() && removeFromSorted(refnum, mPagedRefs))
        {
            if (!ptr.getRefData().getBaseNode())
                return;
            ptr.getClass().insertObjectRendering(ptr, getModel(ptr), mRendering);
            setNodeRotation(ptr, mRendering, makeNodeRotation(ptr, RotationOrder::direct));
            reloadTerrain();
        }
    }

    bool Scene::isPagedRef(const Ptr& ptr) const
    {
        return ptr.getRefData().getBaseNode() == pagedNode.get();
    }

    void Scene::updateObjectRotation(const Ptr& ptr, RotationOrder order)
    {
        const auto rot = makeNodeRotation(ptr, order);
        setNodeRotation(ptr, mRendering, rot);
        mPhysics->updateRotation(ptr, rot);
    }

    void Scene::updateObjectScale(const Ptr& ptr)
    {
        float scale = ptr.getCellRef().getScale();
        osg::Vec3f scaleVec(scale, scale, scale);
        ptr.getClass().adjustScale(ptr, scaleVec, true);
        mRendering.scaleObject(ptr, scaleVec);
        mPhysics->updateScale(ptr);
    }

    void Scene::update(float duration)
    {
        if (mChangeCellGridRequest.has_value())
        {
            const ChangeCellGridRequest request = *mChangeCellGridRequest;
#ifdef __EMSCRIPTEN__
            if (!arriveInParts(request)) // else it is asked again in the next frame, whether the player moves or not
#endif
            {
                changeCellGrid(request.mPosition, request.mCellIndex, request.mChangeEvent);
                mChangeCellGridRequest.reset();
            }
        }

#ifdef __EMSCRIPTEN__
        mBodyAhead.frame(mRendering.getReferenceTime());
#endif

        // OT3-2064: a stage reached far from its buildings (a journal entry, a house's days) shows within a second.
        mSelfStateAge += duration;
        if (mSelfStateAge > 1.f)
            updateSelfStates();

        loadSimAnchorQueue();

        mPreloader->updateCache(mRendering.getReferenceTime());
        preloadCells(duration);
    }

    void Scene::loadSimAnchorQueue()
    {
        if (mSimAnchorQueue.empty())
            return;
        // The peer steps at 1/20 s; leave most of the frame to the simulation itself. A single
        // cell can still run past this (the queue always loads at least one per frame).
        constexpr std::chrono::milliseconds budget(20);
        auto navigatorUpdateGuard = mNavigator.makeUpdateGuard();
        const std::size_t loaded = mSimAnchorQueue.drain(budget, [&](const auto& item) -> bool {
            if (const auto* ext = std::get_if<std::pair<int, int>>(&item))
            {
                // Re-checked at load time: an anchor that has moved on since the cell was queued
                // has already pruned it (setExteriors), and one the player's own grid loaded in
                // the meantime is in mActiveCells.
                const ESM::ExteriorCellLocation loc(ext->first, ext->second, mSimAnchorWorldspace);
                if (isCellInCollection(loc, mActiveCells))
                    return false;
                // respawn=true: same reason as the interior load in setSimAnchors.
                loadCell(mWorld.getWorldModel().getExterior(loc), nullptr, true, mLastPlayerPos,
                    navigatorUpdateGuard.get());
                return true;
            }
            const ESM::RefId& id = std::get<ESM::RefId>(item);
            // GUARDED: these names originate in a client-reported cellKey and arrive over the
            // network. WorldModel::getCell THROWS on an id no content file defines -- one renamed
            // or mistyped cell must not kill the sim peer. Skip the bad name and keep going.
            CellStore* cell = nullptr;
            try
            {
                cell = &mWorld.getWorldModel().getCell(id);
            }
            catch (const std::exception& e)
            {
                Log(Debug::Warning) << "Sim anchor names no such cell, ignoring: " << id << " (" << e.what() << ")";
                return false;
            }
            if (std::find(mActiveCells.begin(), mActiveCells.end(), cell) != mActiveCells.end())
                return false;
            // respawn=true: this is the ONLY load path the sim peer takes for a room it does not
            // stand in, and with false nothing in a multiplayer world ever ran CellStore::respawn
            // (backlog 149).
            loadCell(*cell, nullptr, true, osg::Vec3f(0.f, 0.f, 0.f), navigatorUpdateGuard.get());
            return true;
        });
        if (loaded > 0)
            mNavigator.update(mLastPlayerPos, navigatorUpdateGuard.get());
        navigatorUpdateGuard.reset();
        if (loaded > 0)
            Log(Debug::Verbose) << "Sim anchors: loaded " << loaded << " cell(s), " << mSimAnchorQueue.size()
                                << " still queued";
    }

    void Scene::unloadCell(CellStore* cell, const DetourNavigator::UpdateGuard* navigatorUpdateGuard)
    {
        if (mActiveCells.find(cell) == mActiveCells.end())
            return;
        const Misc::CrossTiming::Scope crossOut(Misc::CrossTiming::Out); // OT3-2405
        Log(Debug::Info) << "Unloading cell " << cell->getCell()->getDescription();
#ifdef __EMSCRIPTEN__
        // Named again on a later approach (prefetchCellFiles): the page skips chunks it already holds.
        mPrefetchedCells.erase(cell->getCell()->getId());
#endif

        ListAndResetObjectsVisitor visitor;

        cell->forEach(visitor, true); // Include objects being teleported by Lua
        for (const auto& ptr : visitor.mObjects)
        {
            if (const auto object = mPhysics->getObject(ptr))
            {
                if (object->getShapeInstance()->mVisualCollisionType == Resource::VisualCollisionType::None)
                    mNavigator.removeObject(DetourNavigator::ObjectId(object), navigatorUpdateGuard);
                mPhysics->remove(ptr);
            }
            else if (mPhysics->getActor(ptr))
            {
                mWorld.removeNavigatorAgent(ptr);
                mRendering.removeActorPath(ptr);
                mPhysics->remove(ptr);
            }
            else
                ptr.mRef->mData.mPhysicsPostponed = false;
            MWBase::Environment::get().getLuaManager()->objectRemovedFromScene(ptr);
        }

        const auto cellX = cell->getCell()->getGridX();
        const auto cellY = cell->getCell()->getGridY();

        if (cell->getCell()->isExterior())
        {
            mNavigator.removeHeightfield(osg::Vec2i(cellX, cellY), navigatorUpdateGuard);
            mPhysics->removeHeightField(cellX, cellY);
        }

        // Finding 1751: what is not in the navmesh is not taken out of it: every room without a place on the map
        // has the water of cell 0,0 for its own.
        const bool inNavmesh = MWMP::inNavmesh(MWMP::isSimPeer(), cell->getCell()->isExterior(), cell);
        if (cell->getCell()->hasWater() && inNavmesh)
            mNavigator.removeWater(osg::Vec2i(cellX, cellY), navigatorUpdateGuard);

        ESM::visit(ESM::VisitOverload{
                       [&](const ESM::Cell& c) {
                           if (const auto pathgrid = mWorld.getStore().get<ESM::Pathgrid>().search(c))
                               mNavigator.removePathgrid(*pathgrid);
                       },
                       [&](const ESM4::Cell& /*c*/) {},
                   },
            *cell->getCell());

        MWBase::Environment::get().getMechanicsManager()->drop(cell);

        if (mRendering.pagingCellLeft(*cell))
            reloadTerrain();
        mRendering.removeCell(cell);
        MWBase::Environment::get().getWindowManager()->removeCell(cell);
        mArrival.unloaded(cell);

        mWorld.getLocalScripts().clearCell(cell);
        MWMP::peerCellUnloaded(*cell); // finding 1412

        MWBase::Environment::get().getSoundManager()->stopSound(cell);
        mActiveCells.erase(cell);
        // Clean up any effects that may have been spawned while unloading all cells
        if (mActiveCells.empty())
            mRendering.notifyWorldSpaceChanged();
        // OT3-912: the last held exterior gone hands the plane to the peer's current cell.
        // Vanilla leaves it to the next load.
        if (MWMP::isSimPeer())
            syncSimPeerWater(nullptr);
    }

    void Scene::syncSimPeerWater(const CellStore* deciding)
    {
        if (deciding == nullptr)
            deciding = mCurrentCell;
        if (deciding != nullptr && mActiveCells.find(const_cast<CellStore*>(deciding)) == mActiveCells.end())
            deciding = nullptr;
        std::optional<float> heldExteriorLevel;
        for (const CellStore* held : mActiveCells)
        {
            if (held->getCell()->isExterior())
            {
                heldExteriorLevel = held->getWaterLevel();
                break;
            }
        }
        // OT3-913: every held interior with water gets a plane in its own room, at its own level
        // (waterplane.hpp simPeerRoomWaterLevel). Re-read on every load, unload and SetWaterLevel,
        // so SetWaterLevel in one interior moves only that room's plane.
        std::vector<std::pair<const CellStore*, float>> wetRooms;
        for (const CellStore* held : mActiveCells)
        {
            const std::optional<float> level = simPeerRoomWaterLevel(WaterCellInfo{
                held->getCell()->isExterior(), held->getCell()->hasWater(), held->getWaterLevel() });
            if (level.has_value())
                wetRooms.emplace_back(held, *level);
        }
        mPhysics->setRoomWater(wetRooms);

        WaterCellInfo info;
        if (deciding != nullptr)
            info = WaterCellInfo{ deciding->getCell()->isExterior(), deciding->getCell()->hasWater(),
                deciding->getWaterLevel() };
        const std::optional<WaterPlane> plane
            = simPeerWaterPlane(heldExteriorLevel, deciding != nullptr ? &info : nullptr);

        // OT3-912/913: say what was decided whenever it changes (waterplane.hpp describeSimPeerWater;
        // s912 reads the line). The key leaves the levels out: a water crank's SetWaterLevel runs
        // every frame.
        {
            std::vector<std::pair<std::string, float>> rooms;
            for (const auto& [held, level] : wetRooms)
                rooms.emplace_back(std::string(held->getCell()->getDescription()), level);
            std::vector<std::string> dry;
            for (const CellStore* held : mActiveCells)
                if (!held->getCell()->isExterior() && !held->getCell()->hasWater())
                    dry.emplace_back(held->getCell()->getDescription());
            const bool fromExterior = heldExteriorLevel.has_value();
            static std::string saidKey;
            std::string key = describeSimPeerWater(plane, fromExterior, rooms, dry, false);
            if (key != saidKey)
            {
                saidKey = std::move(key);
                Log(Debug::Info) << "[mp] " << describeSimPeerWater(plane, fromExterior, rooms, dry, true);
            }
        }

        if (!plane.has_value())
            return;
        if (plane->mEnabled)
            mPhysics->enableWater(plane->mHeight);
        else
            mPhysics->disableWater();
    }

    void Scene::loadCell(CellStore& cell, Loading::Listener* loadingListener, bool respawn, const osg::Vec3f& position,
        const DetourNavigator::UpdateGuard* navigatorUpdateGuard)
    {
        using DetourNavigator::HeightfieldShape;

        assert(mActiveCells.find(&cell) == mActiveCells.end());
        mActiveCells.insert(&cell);
        MWMP::peerCellLoaded(cell); // finding 1412: its scripts wait for the world's record of it

        // OT3-912: on the sim peer the one physics water plane belongs to the held exteriors
        // (waterplane.hpp), and it is set before insertCell so the door rays in addObject
        // (CollisionType_Water) already see it. OT3-913: so is this cell's own room plane when it
        // is an interior with water. A client and single player set it from this cell
        // further down, as vanilla does.
        const bool simPeerWater = MWMP::isSimPeer();
        if (simPeerWater)
            syncSimPeerWater(&cell);

        Log(Debug::Info) << "Loading cell " << cell.getCell()->getDescription();

        const int cellX = cell.getCell()->getGridX();
        const int cellY = cell.getCell()->getGridY();
        const MWWorld::Cell& cellVariant = *cell.getCell();
        ESM::RefId worldspace = cellVariant.getWorldSpace();
        ESM::ExteriorCellLocation cellIndex(cellX, cellY, worldspace);

        if (cellVariant.isExterior())
        {
            osg::ref_ptr<const ESMTerrain::LandObject> land = mRendering.getLandManager()->getLand(cellIndex);
            Misc::CrossTiming::Scope crossPhys(Misc::CrossTiming::Phys); // OT3-1676: heightfield + navmesh
            const ESM::LandData* data = land ? land->getData(ESM::Land::DATA_VHGT) : nullptr;
            const int verts = ESM::getLandSize(worldspace);
            const int worldsize = ESM::getCellSize(worldspace);

            if (data)
            {
                mPhysics->addHeightField(data->getHeights().data(), cellX, cellY, worldsize, verts,
                    data->getMinHeight(), data->getMaxHeight(), land.get());
            }
            else if (!ESM::isEsm4Ext(worldspace))
            {
                static const std::vector<float> defaultHeight(verts * verts, ESM::Land::DEFAULT_HEIGHT);
                mPhysics->addHeightField(defaultHeight.data(), cellX, cellY, worldsize, verts,
                    ESM::Land::DEFAULT_HEIGHT, ESM::Land::DEFAULT_HEIGHT, land.get());
            }
            if (mPhysics->getHeightField(cellX, cellY))
            {
                const osg::Vec2i cellPosition(cellX, cellY);
                const HeightfieldShape shape = [&]() -> HeightfieldShape {
                    if (data == nullptr)
                    {
                        return DetourNavigator::HeightfieldPlane{ static_cast<float>(ESM::Land::DEFAULT_HEIGHT) };
                    }
                    else
                    {
                        DetourNavigator::HeightfieldSurface heights;
                        heights.mHeights = data->getHeights().data();
                        heights.mSize = static_cast<std::size_t>(data->getLandSize());
                        heights.mMinHeight = data->getMinHeight();
                        heights.mMaxHeight = data->getMaxHeight();
                        return heights;
                    }
                }();
                mNavigator.addHeightfield(cellPosition, worldsize, shape, navigatorUpdateGuard);
            }
        }

        const bool inNavmesh = MWMP::inNavmesh(MWMP::isSimPeer(), cellVariant.isExterior(), &cell); // finding 1751
        ESM::visit(ESM::VisitOverload{
                       [&](const ESM::Cell& c) {
                           if (!inNavmesh)
                               return;
                           if (const auto pathgrid = mWorld.getStore().get<ESM::Pathgrid>().search(c))
                               mNavigator.addPathgrid(c, *pathgrid);
                       },
                       [&](const ESM4::Cell& /*c*/) {},
                   },
            *cell.getCell());

        // register local scripts
        // do this before insertCell, to make sure we don't add scripts from levelled creature spawning twice
        mWorld.getLocalScripts().addCell(&cell);

        if (respawn)
            cell.respawn();

        insertCell(cell, loadingListener, navigatorUpdateGuard);

        mRendering.addCell(&cell);

        MWBase::Environment::get().getWindowManager()->addCell(&cell);
        bool waterEnabled = cellVariant.hasWater() || cell.isExterior();
        float waterLevel = cell.getWaterLevel();
        mRendering.setWaterEnabled(waterEnabled);
        if (waterEnabled)
        {
            if (!simPeerWater)
                mPhysics->enableWater(waterLevel);
            mRendering.setWaterHeight(waterLevel);

            if (cellVariant.isExterior())
            {
                if (mPhysics->getHeightField(cellX, cellY))
                    mNavigator.addWater(
                        osg::Vec2i(cellX, cellY), ESM::Land::REAL_SIZE, waterLevel, navigatorUpdateGuard);
            }
            else if (inNavmesh)
            {
                mNavigator.addWater(
                    osg::Vec2i(cellX, cellY), std::numeric_limits<int>::max(), waterLevel, navigatorUpdateGuard);
            }
        }
        else if (!simPeerWater)
            mPhysics->disableWater();

        if (!cell.isExterior() && !cellVariant.isQuasiExterior())
            mRendering.configureAmbient(cellVariant);

        mPreloader->notifyLoaded(&cell);
    }

    void Scene::clear()
    {
        endArrival();
        auto navigatorUpdateGuard = mNavigator.makeUpdateGuard();
        for (auto iter = mActiveCells.begin(); iter != mActiveCells.end();)
        {
            auto* cell = *iter++;
            unloadCell(cell, navigatorUpdateGuard.get());
        }
        navigatorUpdateGuard.reset();
        assert(mActiveCells.empty());
        mCurrentCell = nullptr;
        mLowestPoint = std::numeric_limits<float>::max();

        mPreloader->clear();
    }

    osg::Vec4i Scene::gridCenterToBounds(const osg::Vec2i& centerCell) const
    {
        return osg::Vec4i(centerCell.x() - mHalfGridSize, centerCell.y() - mHalfGridSize,
            centerCell.x() + mHalfGridSize + 1, centerCell.y() + mHalfGridSize + 1);
    }

    osg::Vec2i Scene::getNewGridCenter(const osg::Vec3f& pos, const osg::Vec2i* currentGridCenter) const
    {
        ESM::RefId worldspace
            = mCurrentCell ? mCurrentCell->getCell()->getWorldSpace() : ESM::Cell::sDefaultWorldspaceId;
        if (currentGridCenter)
        {
            const osg::Vec2f center = ESM::indexToPosition(
                ESM::ExteriorCellLocation(currentGridCenter->x(), currentGridCenter->y(), worldspace), true);
            float distance = std::max(std::abs(center.x() - pos.x()), std::abs(center.y() - pos.y()));
            int cellSize = ESM::getCellSize(worldspace);
            const float maxDistance = cellSize / 2 + mCellLoadingThreshold; // 1/2 cell size + threshold
            if (distance <= maxDistance)
                return *currentGridCenter;
        }
        ESM::ExteriorCellLocation cellPos = ESM::positionToExteriorCellLocation(pos.x(), pos.y(), worldspace);
        return { cellPos.mX, cellPos.mY };
    }

    void Scene::playerMoved(const osg::Vec3f& pos)
    {
        if (!mCurrentCell)
            return;

        // The player is reset when z is 90 units below the lowest reference bound z.
        constexpr float lowestPointAdjustment = -90.0f;
        if (mCurrentCell->isExterior())
        {
            osg::Vec2i newCell = getNewGridCenter(pos, &mCurrentGridCenter);
            if (newCell != mCurrentGridCenter)
                requestChangeCellGrid(pos, newCell);
        }
        else if (pos.z() < mLowestPoint + lowestPointAdjustment)
        {
            // Player has fallen into the void, reset to interior marker/coc (#1415)
            const std::string_view cellNameId = mCurrentCell->getCell()->getNameId();
            MWBase::World* world = MWBase::Environment::get().getWorld();
            MWWorld::Ptr playerPtr = world->getPlayerPtr();

            // Check that collision is enabled, which is opposite to Vanilla
            // this change was decided in MR #4100 as the behaviour is preferable
            if (world->isActorCollisionEnabled(playerPtr))
            {
                ESM::Position newPos;
                const ESM::RefId refId = world->findInteriorPosition(cellNameId, newPos);

                // Only teleport if that teleport point is > the lowest point, rare edge case
                if (!refId.empty() && newPos.pos[2] >= mLowestPoint - lowestPointAdjustment)
                {
                    MWWorld::ActionTeleport(refId, newPos, false).execute(playerPtr);
                    Log(Debug::Warning) << "Player position has been reset due to falling into the void";
                }
            }
        }
    }

    void Scene::requestChangeCellGrid(const osg::Vec3f& position, const osg::Vec2i& cell, bool changeEvent)
    {
        mChangeCellGridRequest = ChangeCellGridRequest{ position,
            ESM::ExteriorCellLocation(cell.x(), cell.y(), mCurrentCell->getCell()->getWorldSpace()), changeEvent };
    }


    // ------------------------------------------------ MP simulation anchors

    void Scene::setSimAnchors(const std::vector<osg::Vec3f>& anchors, const std::vector<ESM::RefId>& interiors,
        const std::vector<osg::Vec3f>& idle)
    {
        // Positions update UNCONDITIONALLY — they are only read by the mechanics range
        // checks, and a stale anchor position is the one thing that reintroduces frozen NPCs.
        // Idle anchors are deliberately NOT here (OT3-288): nobody is near them to see a tick.
        mSimAnchorGrid.assign(anchors);
        // Finding 1750: the navmesh goes with the players too. Outdoors only: in a room of its own the peer's
        // body has the mesh to itself (changeToInteriorCell).
        if (mCurrentCell != nullptr && mCurrentCell->getCell()->isExterior())
            mNavigator.setSimPlayers(anchors);

        // Grid work is gated on the DERIVED cell-coordinate set: positions change every
        // resend (players move), and rebuilding the cell grid every 5 s for no reason is
        // exactly what the old raw-value early-return was protecting against.
        const ESM::RefId worldspace
            = mCurrentCell ? mCurrentCell->getCell()->getWorldSpace() : ESM::Cell::sDefaultWorldspaceId;
        std::vector<osg::Vec2i> derived;
        derived.reserve(anchors.size());
        for (const osg::Vec3f& a : anchors)
        {
            const ESM::ExteriorCellLocation loc
                = ESM::positionToExteriorCellLocation(a.x(), a.y(), worldspace);
            const osg::Vec2i coord(loc.mX, loc.mY);
            if (std::find(derived.begin(), derived.end(), coord) == derived.end())
                derived.push_back(coord);
        }

        // Idle cells: their own cell only. One that is also a live anchor's cell is covered by
        // that anchor's grid already, so it is left out rather than listed twice.
        std::vector<osg::Vec2i> idleCells;
        idleCells.reserve(idle.size());
        for (const osg::Vec3f& a : idle)
        {
            const ESM::ExteriorCellLocation loc
                = ESM::positionToExteriorCellLocation(a.x(), a.y(), worldspace);
            const osg::Vec2i coord(loc.mX, loc.mY);
            if (std::find(derived.begin(), derived.end(), coord) == derived.end()
                && std::find(idleCells.begin(), idleCells.end(), coord) == idleCells.end())
                idleCells.push_back(coord);
        }

        // OT3-500: with a ring margin the loaded set depends on WHERE in its cell each anchor
        // stands, not only on the cell, so it is part of the change test. Morrowind's worldspace
        // only (the grid's cell size); anything else keeps the full 3x3.
        std::vector<osg::Vec2i> ring;
        if (simRingMargin() > 0.f && worldspace == ESM::Cell::sDefaultWorldspaceId)
            ring = SimAnchorGrid::ringCells(anchors, simRingMargin());

        const bool exteriorsChanged
            = mSimAnchors != derived || mSimIdleCells != idleCells || mSimRingCells != ring;
        const bool interiorsChanged = mSimAnchorInteriors != interiors;
        if (!exteriorsChanged && !interiorsChanged)
            return;
        mSimAnchors = std::move(derived);
        mSimIdleCells = std::move(idleCells);
        mSimRingCells = std::move(ring);

        if (interiorsChanged)
        {
            // Unload interiors that are no longer anchored — unless the local player is
            // standing in one, which is its own reason to stay.
            for (auto iter = mActiveCells.begin(); iter != mActiveCells.end();)
            {
                CellStore* cell = *iter++;
                if (cell->getCell()->isExterior() || cell == mCurrentCell)
                    continue;
                const ESM::RefId id = cell->getCell()->getId();
                const bool stillWanted
                    = std::find(interiors.begin(), interiors.end(), id) != interiors.end();
                const bool wasHeld = std::find(mSimAnchorInteriors.begin(), mSimAnchorInteriors.end(), id)
                    != mSimAnchorInteriors.end();
                if (wasHeld && !stillWanted)
                    unloadCell(cell, nullptr);
            }
            mSimAnchorInteriors = interiors;

            // Load interiors newly anchored -- QUEUED (OT3-123), loaded a few per frame by
            // loadSimAnchorQueue. Loading one does NOT make it current: the local player stays
            // where they are, and this process simply also ticks that room. That is the whole
            // point -- a peer can hold a hundred rooms it is not standing in.
            mSimAnchorQueue.setInteriors(mSimAnchorInteriors);
        }

        // Re-run the grid so newly anchored regions load and dropped ones unload. Cheap when
        // nothing changed, which is the common case (the server resends the same list).
        // changeEvent=true is what changeCellGrid passes to loadCell as `respawn` (same reason
        // as the interior load above); its other effect, one frame of mCellChanged, only
        // makes MWScript `CellChanged` read 1 on the peer for that frame, outdoors (finding 729).
        if (exteriorsChanged && mCurrentCell != nullptr && mCurrentCell->getCell()->isExterior())
            requestChangeCellGrid(mLastPlayerPos, mCurrentGridCenter, true);
    }

    bool Scene::isAnchoredInterior(const MWWorld::CellStore* cell) const
    {
        if (cell == nullptr || cell->getCell()->isExterior())
            return false;
        return std::find(mSimAnchorInteriors.begin(), mSimAnchorInteriors.end(), cell->getCell()->getId())
            != mSimAnchorInteriors.end();
    }

    bool Scene::isWithinActiveGrids(int x, int y) const
    {
        if (std::abs(mCurrentGridCenter.x() - x) <= mHalfGridSize
            && std::abs(mCurrentGridCenter.y() - y) <= mHalfGridSize)
            return true;
        if (simRingCovers(x, y, mHalfGridSize))
            return true;
        // An idle anchor's own cell is loaded too (OT3-288), just nothing around it.
        return std::find(mSimIdleCells.begin(), mSimIdleCells.end(), osg::Vec2i(x, y)) != mSimIdleCells.end();
    }

    bool Scene::simRingCovers(int x, int y, int halfGridSize) const
    {
        if (!mSimRingCells.empty())
            return std::binary_search(mSimRingCells.begin(), mSimRingCells.end(), osg::Vec2i(x, y));
        for (const osg::Vec2i& a : mSimAnchors)
            if (std::abs(a.x() - x) <= halfGridSize && std::abs(a.y() - y) <= halfGridSize)
                return true;
        return false;
    }

    std::vector<osg::Vec3f> Scene::getSimAnchorPositions() const
    {
        // The REAL positions, not cell centres: the range checks follow players exactly —
        // 7168 units around each of them, identical to what a single-player client gets —
        // with a vanilla 3x3 grid loaded around each (mSimAnchors, derived above).
        return mSimAnchorGrid.positions();
    }

    // A grid on its way is given up when the player is taken elsewhere: its request would be carried out there. What it
    // has loaded goes with the next grid load, like any cell outside the grid.
    void Scene::endArrival(bool whole)
    {
        if (mArrival.end(whole))
            mChangeCellGridRequest.reset();
    }

#ifdef __EMSCRIPTEN__
    // OT3-3253, off (gridInSteps): A BORDER CROSSED ON FOOT, IN PARTS. One frame names the files and makes the ground and the
    // merged statics ready, the next ones load a cell each, whole: its ground to stand on, its things, people and scripts. Until
    // the last is in, the old grid stands: no cell is let go of, and the far pieces go on showing the land that is coming
    // (for those frames together with its things that are not merged). Then changeCellGrid finds nothing left to load. Its
    // map pieces are asked for there, so none is drawn more often than today.
    bool Scene::arriveInParts(const ChangeCellGridRequest& request)
    {
        using Arrival = GridArrival<CellStore>;
        const ESM::ExteriorCellLocation& to = request.mCellIndex;
        const Arrival::Index grid(to.mX, to.mY);
        if (!gridInSteps() || MWMP::isSimPeer() || mCurrentCell == nullptr || !mCurrentCell->getCell()->isExterior()
            || mCurrentCell->getCell()->getWorldSpace() != to.mWorldspace || mHalfGridSize != Constants::CellGridRadius
            || isEsm4Ext(to.mWorldspace)
            || !Arrival::isBeside({ mCurrentGridCenter.x(), mCurrentGridCenter.y() }, grid))
            return false;

        const osg::Vec3f player = mWorld.getPlayerPtr().getRefData().getPosition().asVec3();
        if (getNewGridCenter(player, &mCurrentGridCenter) == mCurrentGridCenter)
        {
            endArrival(); // back in the old grid, on foot or put there: nothing changes
            mChangeCellGridRequest.reset();
            return true;
        }

        std::vector<Arrival::Index> missing;
        iterateOverCellsAround(to.mX, to.mY, mHalfGridSize, [&](int x, int y) {
            if (!isCellInCollection(ESM::ExteriorCellLocation(x, y, to.mWorldspace), mActiveCells))
                missing.emplace_back(x, y);
        });
        const ESM::ExteriorCellLocation stands
            = ESM::positionToExteriorCellLocation(player.x(), player.y(), to.mWorldspace);
        const Arrival::Index at(stands.mX, stands.mY);
        if (mArrival.isReady(grid) && at != grid && !Arrival::isBeside(at, grid))
        {
            endArrival(); // put down elsewhere in the old grid: the change would take the ground from under the player
            return true;
        }
        const std::optional<Arrival::Index> next
            = Arrival::next(missing, player.x(), player.y(), static_cast<float>(ESM::getCellSize(to.mWorldspace)));
        if (!next.has_value())
            return false;

        const std::string name = std::to_string(to.mX) + "," + std::to_string(to.mY) + ":";
        if (mArrival.begin(grid))
        {
            const CrossingTimer crossing(name + "ground", true);
            mAreaPrefetch.clear();
            mWalkAhead.reset();
            try
            {
                const Misc::CrossTiming::Scope crossNames(Misc::CrossTiming::Names);
                prefetchGridArea(request.mPosition, to, mHalfGridSize, 1);
            }
            catch (const std::exception&)
            {
            }
            {
                const Misc::CrossTiming::Scope crossRefs(Misc::CrossTiming::Refs);
                updateSelfStates();
            }
            const osg::Vec4i newGrid = gridCenterToBounds(osg::Vec2i(to.mX, to.mY));
            {
                const Misc::CrossTiming::Scope crossLand(Misc::CrossTiming::Land);
                if (!mPreloader->isTerrainLoaded(
                        PositionCellGrid{ request.mPosition, newGrid }, mRendering.getReferenceTime()))
                    preloadTerrain(request.mPosition, to.mWorldspace, true);
            }
            // Beside those of the old grid: what the new cells have merged is not put in a second time.
            const Misc::CrossTiming::Scope crossRefs(Misc::CrossTiming::Refs);
            mRendering.getPagedRefnums(newGrid, mPagedRefs);
            return true;
        }

        const CrossingTimer crossing(name + std::to_string(next->first) + "," + std::to_string(next->second), true);
        CellStore& cell
            = mWorld.getWorldModel().getExterior(ESM::ExteriorCellLocation(next->first, next->second, to.mWorldspace));
        const auto navigatorUpdateGuard = mNavigator.makeUpdateGuard();
        loadCell(cell, nullptr, request.mChangeEvent, request.mPosition, navigatorUpdateGuard.get());
        if (request.mChangeEvent)
            mArrival.loaded(&cell);
        return true;
    }
#endif

    void Scene::changeCellGrid(const osg::Vec3f& pos, ESM::ExteriorCellLocation playerCellIndex, bool changeEvent)
    {
        const CrossingTimer crossing(
            std::to_string(playerCellIndex.mX) + "," + std::to_string(playerCellIndex.mY)); // OT3-1676
        const int halfGridSize
            = isEsm4Ext(playerCellIndex.mWorldspace) ? Constants::ESM4CellGridRadius : Constants::CellGridRadius;
        auto navigatorUpdateGuard = mNavigator.makeUpdateGuard();
        const int playerCellX = playerCellIndex.mX;
        const int playerCellY = playerCellIndex.mY;
        const bool arriving = mArrival.isReady({ playerCellX, playerCellY }); // its files are named
        endArrival(arriving);

        for (auto iter = mActiveCells.begin(); iter != mActiveCells.end();)
        {
            auto* cell = *iter++;
            if (cell->getCell()->isExterior() && cell->getCell()->getWorldSpace() == playerCellIndex.mWorldspace)
            {
                // Keep a cell that any ANCHOR still covers, not just the player's own grid.
                // mHalfGridSize is updated below, so compare against the size we are moving to.
                const auto dx = std::abs(playerCellX - cell->getCell()->getGridX());
                const auto dy = std::abs(playerCellY - cell->getCell()->getGridY());
                bool keep = dx <= halfGridSize && dy <= halfGridSize;
                if (!keep)
                    keep = simRingCovers(cell->getCell()->getGridX(), cell->getCell()->getGridY(), halfGridSize);
                // An idle anchor keeps its own cell, and only that (OT3-288).
                if (!keep)
                    keep = std::find(mSimIdleCells.begin(), mSimIdleCells.end(),
                               osg::Vec2i(cell->getCell()->getGridX(), cell->getCell()->getGridY()))
                        != mSimIdleCells.end();
                if (!keep)
                    unloadCell(cell, navigatorUpdateGuard.get());
            }
            else if (!isAnchoredInterior(cell))
            {
                // An anchored interior is held for the server and must survive the player's
                // own grid moving. Without this exemption every exterior grid change silently
                // dropped every room the peer was holding, so an indoor player's NPCs froze the
                // moment anyone outdoors walked across a cell boundary.
                unloadCell(cell, navigatorUpdateGuard.get());
            }
        }

        const DetourNavigator::CellGridBounds cellGridBounds{
            .mCenter = osg::Vec2i(playerCellX, playerCellY),
            .mHalfSize = halfGridSize,
        };

        // The navmesh must cover every anchor's grid, not just the player's (backlog 479): the
        // cells around an anchor were loaded and their actors processed (nearestSimDistanceSqr),
        // but the navigator's bounds and its "too far from player" tile gate still measured from
        // the dummy alone, so an actor two cells out had no navmesh at all -- pathfinding failed
        // and s166's forager walked a straight line into terrain at a crawl (#114 422 -> 207 u
        // in 15 s, #115 426 -> 234 u in 30 s) instead of chasing. Empty with no anchors: the
        // browser client never has any and keeps vanilla behaviour byte for byte.
        std::vector<DetourNavigator::CellGridBounds> anchorGrids;
        anchorGrids.reserve(mSimAnchors.size());
        for (const osg::Vec2i& a : mSimAnchors)
        {
            // The player's own range covers it already.
            if (a == cellGridBounds.mCenter)
                continue;
            anchorGrids.push_back({ .mCenter = a, .mHalfSize = halfGridSize });
        }
        mNavigator.setSimAnchorGrids(std::move(anchorGrids));
        mNavigator.setSimPlayers(mSimAnchorGrid.positions());
        MWMP::navigatedRoom() = nullptr; // finding 1751, and as below: what was loaded is out by now
        mNavigator.setBuilding(MWMP::plansPaths(MWMP::isClient(), true, {})); // finding 1040

        {
            const Misc::CrossTiming::Scope crossNav(Misc::CrossTiming::Nav); // OT3-3249
            mNavigator.updateBounds(playerCellIndex.mWorldspace, cellGridBounds, pos, navigatorUpdateGuard.get());
        }

        mHalfGridSize = halfGridSize;
        mCurrentGridCenter = osg::Vec2i(playerCellX, playerCellY);
        osg::Vec4i newGrid = gridCenterToBounds(mCurrentGridCenter);

#ifdef __EMSCRIPTEN__
        // OT3-482: THE CELLS THIS LOADING SCREEN IS FOR, named to the page before anything below
        // reads them. Every model and texture is otherwise read one blocking miss at a time; the
        // page pulls the same chunks four at a time beside those reads (StreamFS.prefetchPaths
        // urgent). OT3-762: named BEFORE preloadTerrain, not after it: its synchronous terrain
        // load (object paging, terrain LOD over the viewing distance) reads the statics and ground
        // textures of the whole area first, and used to do it with nothing named; and the ring of
        // cells within the viewing distance is named too (the same load reads its statics). One
        // message, the grid first, so the nearest cells' chunks lead.
        if (!arriving)
        {
            mAreaPrefetch.clear(); // the area behind a door not taken, or this one, named in full now
            mWalkAhead.reset();
            try
            {
                const Misc::CrossTiming::Scope crossNames(Misc::CrossTiming::Names); // OT3-3249
                prefetchGridArea(pos, playerCellIndex, halfGridSize, 1);
            }
            catch (const std::exception&)
            {
            }
        }
        mBootRoom = false;
#endif

        {
            const Misc::CrossTiming::Scope crossRefs(Misc::CrossTiming::Refs); // OT3-3249
            updateSelfStates(); // before any distant chunk of this place is built
        }

        {
            const Misc::CrossTiming::Scope crossLand(Misc::CrossTiming::Land); // OT3-2405
            // NOTE: setActiveGrid must be after enableTerrain, otherwise we set the grid in the old exterior worldspace
            mRendering.enableTerrain(true, playerCellIndex.mWorldspace);
            mRendering.setActiveGrid(newGrid);

            mPreloader->setTerrain(mRendering.getTerrain());
            if (mRendering.pagingUnlockCache())
                mPreloader->abortTerrainPreloadExcept(nullptr);
            if (!mPreloader->isTerrainLoaded(PositionCellGrid{ pos, newGrid }, mRendering.getReferenceTime()))
                preloadTerrain(pos, playerCellIndex.mWorldspace, true);
        }
        {
            const Misc::CrossTiming::Scope crossRefs(Misc::CrossTiming::Refs); // OT3-3249
            mPagedRefs.clear();
            mRendering.getPagedRefnums(newGrid, mPagedRefs);

            addPostponedPhysicsObjects();
        }

        std::size_t refsToLoad = 0;
        std::vector<std::pair<int, int>> cellsPositionsToLoad;
        const auto wantCell = [&](int x, int y) {
            const ESM::ExteriorCellLocation location(x, y, playerCellIndex.mWorldspace);
            if (isCellInCollection(location, mActiveCells))
                return;
            if (std::find(cellsPositionsToLoad.begin(), cellsPositionsToLoad.end(), std::pair<int, int>(x, y))
                != cellsPositionsToLoad.end())
                return;
            refsToLoad += mWorld.getWorldModel().getExterior(location).count();
            cellsPositionsToLoad.emplace_back(x, y);
        };
        iterateOverCellsAround(playerCellX, playerCellY, mHalfGridSize, wantCell);
        // Each anchor gets the same grid the player does: this is the whole point — one engine
        // holding several populated regions instead of one process per region. Those cells are
        // QUEUED, not loaded here (OT3-123): loading every anchor's 3x3 in this one call took a
        // cold peer ~17 s and stalled the sim for every player. Nearest the player first.
        std::vector<std::pair<int, int>> anchorCells;
        const auto wantAnchorCell = [&](int x, int y) {
            const std::pair<int, int> c(x, y);
            if (std::abs(x - playerCellX) <= mHalfGridSize && std::abs(y - playerCellY) <= mHalfGridSize)
                return; // the player's own grid, loaded synchronously above
            if (std::find(anchorCells.begin(), anchorCells.end(), c) == anchorCells.end())
                anchorCells.push_back(c);
        };
        if (!mSimRingCells.empty())
            for (const osg::Vec2i& c : mSimRingCells)
                wantAnchorCell(c.x(), c.y()); // OT3-500: only the ring cells within the margin
        else
            for (const osg::Vec2i& a : mSimAnchors)
                iterateOverCellsAround(a.x(), a.y(), mHalfGridSize, wantAnchorCell);
        // Idle anchors (OT3-288): their own cell, normally still loaded from when it was live, so
        // this queues nothing. No navmesh grid is added for them above: nothing there processes.
        for (const osg::Vec2i& a : mSimIdleCells)
        {
            const std::pair<int, int> c(a.x(), a.y());
            if (std::abs(a.x() - playerCellX) <= mHalfGridSize && std::abs(a.y() - playerCellY) <= mHalfGridSize)
                continue;
            if (std::find(anchorCells.begin(), anchorCells.end(), c) == anchorCells.end())
                anchorCells.push_back(c);
        }
        sortCellsToLoad(playerCellX, playerCellY, anchorCells);
        if (mSimAnchorWorldspace != playerCellIndex.mWorldspace)
            mSimAnchorQueue.setExteriors({});
        mSimAnchorWorldspace = playerCellIndex.mWorldspace;
        mSimAnchorQueue.setExteriors(anchorCells);

        Loading::Listener* loadingListener = MWBase::Environment::get().getWindowManager()->getLoadingScreen();
        Loading::ScopedLoad load(loadingListener);
        loadingListener->setLabel("#{OMWEngine:LoadingExterior}");
        loadingListener->setProgressRange(refsToLoad);

        sortCellsToLoad(playerCellX, playerCellY, cellsPositionsToLoad);

        for (const auto& [x, y] : cellsPositionsToLoad)
        {
            ESM::ExteriorCellLocation indexToLoad = { x, y, playerCellIndex.mWorldspace };
            if (!isCellInCollection(indexToLoad, mActiveCells))
            {
                CellStore& cell = mWorld.getWorldModel().getExterior(indexToLoad);
                loadCell(cell, loadingListener, changeEvent, pos, navigatorUpdateGuard.get());
            }
        }

        {
            const Misc::CrossTiming::Scope crossNav(Misc::CrossTiming::Nav); // OT3-3249
            mNavigator.update(pos, navigatorUpdateGuard.get());

            navigatorUpdateGuard.reset();
        }

        CellStore& current = mWorld.getWorldModel().getExterior(playerCellIndex);
        {
            const Misc::CrossTiming::Scope crossMap(Misc::CrossTiming::Map); // OT3-3249
            MWBase::Environment::get().getWindowManager()->changeCell(&current);
        }

        if (changeEvent)
        {
            mCellChanged = true;
            mLoginArrival.arrived();
        }

        mCellLoaded = true;
    }

    void Scene::addPostponedPhysicsObjects()
    {
        for (const auto& cell : mActiveCells)
        {
            cell->forEach([&](const MWWorld::Ptr& ptr) {
                if (ptr.mRef->mData.mPhysicsPostponed)
                {
                    ptr.mRef->mData.mPhysicsPostponed = false;
                    if (ptr.mRef->mData.isEnabled() && ptr.mRef->mRef.getCount() > 0)
                    {
                        const VFS::Path::Normalized model = getModel(ptr);
                        if (!model.empty())
                        {
                            const auto rotation = makeNodeRotation(ptr, RotationOrder::direct);
                            ptr.getClass().insertObjectPhysics(ptr, model, rotation, *mPhysics);
                        }
                    }
                }
                return true;
            });
        }
    }

    void Scene::testExteriorCells()
    {
        // Note: temporary disable ICO to decrease memory usage
        mRendering.getResourceSystem()->getSceneManager()->setIncrementalCompileOperation(nullptr);

        mRendering.getResourceSystem()->setExpiryDelay(1.f);

        const MWWorld::Store<ESM::Cell>& cells = mWorld.getStore().get<ESM::Cell>();

        Loading::Listener* loadingListener = MWBase::Environment::get().getWindowManager()->getLoadingScreen();
        Loading::ScopedLoad load(loadingListener);
        loadingListener->setProgressRange(cells.getExtSize());

        MWWorld::Store<ESM::Cell>::iterator it = cells.extBegin();
        int i = 1;
        auto navigatorUpdateGuard = mNavigator.makeUpdateGuard();
        for (; it != cells.extEnd(); ++it)
        {
            loadingListener->setLabel("#{OMWEngine:TestingExteriorCells} (" + std::to_string(i) + "/"
                + std::to_string(cells.getExtSize()) + ")...");

            CellStore& cell = mWorld.getWorldModel().getExterior(
                ESM::ExteriorCellLocation(it->mData.mX, it->mData.mY, ESM::Cell::sDefaultWorldspaceId));
            const osg::Vec3f position
                = osg::Vec3f(it->mData.mX + 0.5f, it->mData.mY + 0.5f, 0) * Constants::CellSizeInUnits;
            const osg::Vec2i cellPosition(it->mData.mX, it->mData.mY);

            const DetourNavigator::CellGridBounds cellGridBounds{
                .mCenter = osg::Vec2i(it->mData.mX, it->mData.mY),
                .mHalfSize = Constants::CellGridRadius,
            };

            mNavigator.updateBounds(
                ESM::Cell::sDefaultWorldspaceId, cellGridBounds, position, navigatorUpdateGuard.get());

            loadCell(cell, nullptr, false, position, navigatorUpdateGuard.get());

            mNavigator.update(position, navigatorUpdateGuard.get());
            navigatorUpdateGuard.reset();
            mNavigator.wait(DetourNavigator::WaitConditionType::requiredTilesPresent, nullptr);
            navigatorUpdateGuard = mNavigator.makeUpdateGuard();

            auto iter = mActiveCells.begin();
            while (iter != mActiveCells.end())
            {
                if (it->isExterior() && it->mData.mX == (*iter)->getCell()->getGridX()
                    && it->mData.mY == (*iter)->getCell()->getGridY())
                {
                    unloadCell(*iter, navigatorUpdateGuard.get());
                    break;
                }

                ++iter;
            }

            mRendering.getResourceSystem()->updateCache(mRendering.getReferenceTime());

            loadingListener->increaseProgress(1);
            i++;
        }

        mRendering.getResourceSystem()->getSceneManager()->setIncrementalCompileOperation(
            mRendering.getIncrementalCompileOperation());
        mRendering.getResourceSystem()->setExpiryDelay(Settings::cells().mCacheExpiryDelay);
    }

    void Scene::testInteriorCells()
    {
        // Note: temporary disable ICO to decrease memory usage
        mRendering.getResourceSystem()->getSceneManager()->setIncrementalCompileOperation(nullptr);

        mRendering.getResourceSystem()->setExpiryDelay(1.f);

        const MWWorld::Store<ESM::Cell>& cells = mWorld.getStore().get<ESM::Cell>();

        Loading::Listener* loadingListener = MWBase::Environment::get().getWindowManager()->getLoadingScreen();
        Loading::ScopedLoad load(loadingListener);
        loadingListener->setProgressRange(cells.getIntSize());

        int i = 1;
        MWWorld::Store<ESM::Cell>::iterator it = cells.intBegin();
        auto navigatorUpdateGuard = mNavigator.makeUpdateGuard();
        for (; it != cells.intEnd(); ++it)
        {
            loadingListener->setLabel("#{OMWEngine:TestingInteriorCells} (" + std::to_string(i) + "/"
                + std::to_string(cells.getIntSize()) + ")...");

            CellStore& cell = mWorld.getWorldModel().getInterior(it->mName);
            ESM::Position position;
            mWorld.findInteriorPosition(it->mName, position);
            mNavigator.updateBounds(
                cell.getCell()->getWorldSpace(), std::nullopt, position.asVec3(), navigatorUpdateGuard.get());
            loadCell(cell, nullptr, false, position.asVec3(), navigatorUpdateGuard.get());

            mNavigator.update(position.asVec3(), navigatorUpdateGuard.get());
            navigatorUpdateGuard.reset();
            mNavigator.wait(DetourNavigator::WaitConditionType::requiredTilesPresent, nullptr);
            navigatorUpdateGuard = mNavigator.makeUpdateGuard();

            auto iter = mActiveCells.begin();
            while (iter != mActiveCells.end())
            {
                assert(!(*iter)->getCell()->isExterior());

                if (it->mName == (*iter)->getCell()->getNameId())
                {
                    unloadCell(*iter, navigatorUpdateGuard.get());
                    break;
                }

                ++iter;
            }

            mRendering.getResourceSystem()->updateCache(mRendering.getReferenceTime());

            loadingListener->increaseProgress(1);
            i++;
        }

        mRendering.getResourceSystem()->getSceneManager()->setIncrementalCompileOperation(
            mRendering.getIncrementalCompileOperation());
        mRendering.getResourceSystem()->setExpiryDelay(Settings::cells().mCacheExpiryDelay);
    }

    void Scene::changePlayerCell(CellStore& cell, const ESM::Position& pos, bool adjustPlayerPos)
    {
        mHalfGridSize = cell.getCell()->isEsm4() ? Constants::ESM4CellGridRadius : Constants::CellGridRadius;
        mCurrentCell = &cell;

        mRendering.enableTerrain(cell.isExterior(), cell.getCell()->getWorldSpace());

        MWWorld::Ptr old = mWorld.getPlayerPtr();
        mWorld.getPlayer().setCell(&cell);

        MWWorld::Ptr player = mWorld.getPlayerPtr();
        mRendering.updatePlayerPtr(player);

        // The player is loaded before the scene and by default it is grounded, with the scene fully loaded,
        // we validate and correct this. Only run once, during initial cell load.
        if (old.mCell == &cell)
            mPhysics->traceDown(player, player.getRefData().getPosition().asVec3(), 10.f);

        if (adjustPlayerPos)
        {
            mWorld.moveObject(player, pos.asVec3());
            mWorld.rotateObject(player, pos.asRotationVec3());

            player.getClass().adjustPosition(player, true);
        }

        MWBase::Environment::get().getMechanicsManager()->updateCell(old, player);
        MWBase::Environment::get().getWindowManager()->watchActor(player);

        mPhysics->updatePtr(old, player);
        mWorld.updateNavigatorAgent(player); // finding 2570, as for everybody else in World::moveObject

        mWorld.adjustSky();

        mLastPlayerPos = player.getRefData().getPosition().asVec3();
    }

    Scene::Scene(MWWorld::World& world, MWRender::RenderingManager& rendering, MWPhysics::PhysicsSystem* physics,
        DetourNavigator::Navigator& navigator)
        : mCurrentCell(nullptr)
        , mCellChanged(false)
        , mWorld(world)
        , mPhysics(physics)
        , mRendering(rendering)
        , mNavigator(navigator)
        , mCellLoadingThreshold(1024.f)
        , mPreloadDistance(Settings::cells().mPreloadDistance)
        , mPreloadEnabled(Settings::cells().mPreloadEnabled)
        , mPreloadExteriorGrid(Settings::cells().mPreloadExteriorGrid)
        , mPreloadDoors(Settings::cells().mPreloadDoors)
        , mPreloadFastTravel(Settings::cells().mPreloadFastTravel)
        , mPredictionTime(Settings::cells().mPredictionTime)
        , mLowestPoint(std::numeric_limits<float>::max())
    {
        mPreloader = std::make_unique<CellPreloader>(rendering.getResourceSystem(), physics->getShapeManager(),
            rendering.getTerrain(), rendering.getLandManager());
        mPreloader->setWorkQueue(mRendering.getWorkQueue());
        mPreloader->setExpiryDelay(Settings::cells().mPreloadCellExpiryDelay);
        mPreloader->setMinCacheSize(Settings::cells().mPreloadCellCacheMin);
#ifdef __EMSCRIPTEN__
        if (CellPreloader::modelsInSteps()) // a cell the player turned away from goes after some seconds, not when twelve are held
            mPreloader->setMinCacheSize(0);
#endif
        mPreloader->setMaxCacheSize(Settings::cells().mPreloadCellCacheMax);
        mPreloader->setPreloadInstances(Settings::cells().mPreloadInstances);
    }

    Scene::~Scene()
    {
        for (const osg::ref_ptr<SceneUtil::WorkItem>& v : mWorkItems)
            v->abort();

        for (const osg::ref_ptr<SceneUtil::WorkItem>& v : mWorkItems)
            v->waitTillDone();
    }

    bool Scene::hasCellChanged() const
    {
        return mCellChanged;
    }

    bool Scene::hasCellChangedFor(const CellStore* cell) const
    {
        // Outdoors the peer's own flag is near enough: it is 1 whenever the exteriors it holds change, which
        // is when somebody out there walks into another cell.
        if (const std::optional<bool> early = mArrival.changed(cell))
            return *early; // OT3-3253
        if (!MWMP::isSimPeer() || cell == nullptr || cell->getCell()->isExterior())
            return mCellChanged;
        return mRoomEntry.entered(cell->getCell()->getId());
    }

    bool Scene::loginCosts(const Ptr& ref) const
    {
        if (!mLoginArrival.here())
            return false;
        const ESM::RefId script = ref.getClass().getScript(ref);
        const ESM::Script* const record
            = script.empty() ? nullptr : mWorld.getStore().get<ESM::Script>().search(script);
        return record != nullptr && LoginArrival::costs(record->mScriptText, ref.getClass().isItem(ref));
    }

    void Scene::scriptAskedMenuMode(const Ptr& ref, bool open)
    {
        if (!MWMP::isClient() || ref.isEmpty() || !ref.isInCell() || !ref.getCellRef().getRefNum().isSet())
            return;
        mArrivalBehindMenu.askedMenu(
            ref.getCellRef().getRefNum(), open, hasCellChangedFor(ref.getCell()) && !loginCosts(ref));
    }

    bool Scene::scriptAskedCellChanged(const Ptr& ref, bool menuOpen)
    {
        const CellStore* const cell = !ref.isEmpty() && ref.isInCell() ? ref.getCell() : nullptr;
        const bool arrived = hasCellChangedFor(cell);
        if (!MWMP::isClient() || cell == nullptr || !ref.getCellRef().getRefNum().isSet())
            return arrived;
        return mArrivalBehindMenu.askedArrival(
            ref.getCellRef().getRefNum(), menuOpen, arrived && !loginCosts(ref));
    }

    const Scene::CellStoreCollection& Scene::getActiveCells() const
    {
        return mActiveCells;
    }

    void Scene::changeToInteriorCell(
        std::string_view cellName, const ESM::Position& position, bool adjustPlayerPos, bool changeEvent)
    {
        const CrossingTimer crossing(std::string{ cellName }); // OT3-1676
        CellStore& cell = mWorld.getWorldModel().getInterior(cellName);
        bool useFading = (mCurrentCell != nullptr);
        if (useFading)
            MWBase::Environment::get().getWindowManager()->fadeScreenOut(0.5);

        Loading::Listener* loadingListener = MWBase::Environment::get().getWindowManager()->getLoadingScreen();
        loadingListener->setLabel("#{OMWEngine:LoadingInterior}");
        Loading::ScopedLoad load(loadingListener);

        if (mCurrentCell == &cell)
        {
            mWorld.moveObject(mWorld.getPlayerPtr(), position.asVec3());
            mWorld.rotateObject(mWorld.getPlayerPtr(), position.asRotationVec3());

            if (adjustPlayerPos)
                mWorld.getPlayerPtr().getClass().adjustPosition(mWorld.getPlayerPtr(), true);
            MWBase::Environment::get().getWindowManager()->fadeScreenIn(0.5);
            return;
        }

        Log(Debug::Info) << "Changing to interior";
        endArrival();

        auto navigatorUpdateGuard = mNavigator.makeUpdateGuard();

        // unload
        for (auto iter = mActiveCells.begin(); iter != mActiveCells.end();)
        {
            auto* cellToUnload = *iter++;
            unloadCell(cellToUnload, navigatorUpdateGuard.get());
        }
        assert(mActiveCells.empty());

        loadingListener->setProgressRange(cell.count());

        // The anchor grids are exterior cells of the worldspace just left; carrying them into an
        // interior's navmesh would build tiles at exterior coordinates nobody stands on (479).
        mNavigator.setSimAnchorGrids({});
        mNavigator.setSimPlayers({});
        MWMP::navigatedRoom() = &cell; // finding 1751
        mNavigator.setBuilding(
            MWMP::plansPaths(MWMP::isClient(), cell.getCell()->isExterior(), cell.getCell()->getNameId())); // finding 1040
        mNavigator.updateBounds(
            cell.getCell()->getWorldSpace(), std::nullopt, position.asVec3(), navigatorUpdateGuard.get());

#ifdef __EMSCRIPTEN__
        // OT3-482: the room's files, named to the page before its blocking reads (see changeCellGrid).
        mBootRoom = false;
        try
        {
            prefetchCellFiles(cell, true);
        }
        catch (const std::exception&)
        {
        }
#endif

        // Load cell.
        mPagedRefs.clear();
        loadCell(cell, loadingListener, changeEvent, position.asVec3(), navigatorUpdateGuard.get());

        navigatorUpdateGuard.reset();

        changePlayerCell(cell, position, adjustPlayerPos);

        // adjust fog
        mRendering.configureFog(*mCurrentCell->getCell());

        // Sky system
        mWorld.adjustSky();

        if (changeEvent)
        {
            mCellChanged = true;
            mLoginArrival.arrived();
        }

        mCellLoaded = true;

        if (useFading)
            MWBase::Environment::get().getWindowManager()->fadeScreenIn(0.5);

        MWBase::Environment::get().getWindowManager()->changeCell(mCurrentCell);

        MWBase::Environment::get().getWorld()->getPostProcessor()->setExteriorFlag(cell.getCell()->isQuasiExterior());
    }

    void Scene::changeToExteriorCell(
        const ESM::RefId& extCellId, const ESM::Position& position, bool adjustPlayerPos, bool changeEvent)
    {

        if (changeEvent)
            MWBase::Environment::get().getWindowManager()->fadeScreenOut(0.5);
        CellStore& current = mWorld.getWorldModel().getCell(extCellId);

        const osg::Vec2i cellIndex(current.getCell()->getGridX(), current.getCell()->getGridY());

        changeCellGrid(position.asVec3(),
            ESM::ExteriorCellLocation(cellIndex.x(), cellIndex.y(), current.getCell()->getWorldSpace()), changeEvent);

        changePlayerCell(current, position, adjustPlayerPos);

        if (changeEvent)
            MWBase::Environment::get().getWindowManager()->fadeScreenIn(0.5);

        MWBase::Environment::get().getWorld()->getPostProcessor()->setExteriorFlag(true);
    }

    CellStore* Scene::getCurrentCell()
    {
        return mCurrentCell;
    }

    void Scene::markCellAsUnchanged()
    {
        mArrival.scriptsRan();
        mArrivalBehindMenu.scriptsRan();
        mLoginArrival.scriptsRan();
        mCellChanged = false;
        if (!MWMP::isSimPeer())
            return;
        // Finding 729. A body can be in a room that is not loaded yet, or whose scripts still wait for the
        // room's record (finding 1412): the visit begins when they run, or the frame would pass unseen.
        std::vector<RoomEntry<ESM::RefId, ESM::RefNum>::Stands> bodies;
        for (const ESM::RefNum& ref : MWMP::avatarRefs())
        {
            const Ptr body = mWorld.getWorldModel().getPtr(ref);
            if (body.isEmpty() || !body.isInCell())
                continue;
            CellStore* const cell = body.getCell();
            bodies.push_back({ ref, cell->getCell()->getId(),
                !cell->getCell()->isExterior() && mActiveCells.find(cell) != mActiveCells.end()
                    && !MWMP::awaitsRecord(cell) });
        }
        mRoomEntry.update(bodies);
    }

    void Scene::insertCell(
        CellStore& cell, Loading::Listener* loadingListener, const DetourNavigator::UpdateGuard* navigatorUpdateGuard)
    {
        const bool isInterior = !cell.isExterior();
        InsertVisitor insertVisitor(cell, loadingListener);
        cell.forEach(insertVisitor);
        insertVisitor.insert(
            [&](const MWWorld::Ptr& ptr) { addObject(ptr, mWorld, mPagedRefs, *mPhysics, mRendering); });
        Misc::CrossTiming::Scope crossPhys(Misc::CrossTiming::Phys); // OT3-1676: the navmesh inserts
        insertVisitor.insert([&](const MWWorld::Ptr& ptr) {
            addObject(ptr, mWorld, *mPhysics, mLowestPoint, isInterior, mNavigator, navigatorUpdateGuard);
        });
    }

    void Scene::addObjectToScene(const Ptr& ptr)
    {
        const bool isInterior = mCurrentCell && !mCurrentCell->isExterior();
        try
        {
            addObject(ptr, mWorld, mPagedRefs, *mPhysics, mRendering);
            addObject(ptr, mWorld, *mPhysics, mLowestPoint, isInterior, mNavigator);
            mWorld.scaleObject(ptr, ptr.getCellRef().getScale());
        }
        catch (std::exception& e)
        {
            Log(Debug::Error) << "failed to render '" << ptr.getCellRef().getRefId() << "': " << e.what();
        }
    }

    void Scene::removeObjectFromScene(const Ptr& ptr, bool keepActive)
    {
        MWBase::Environment::get().getMechanicsManager()->remove(ptr, keepActive);
        // You'd expect the sounds attached to the object to be stopped here
        // because the object is nowhere to be heard, but in Morrowind, they're not.
        // They're still stopped when the cell is unloaded
        // or if the player moves away far from the object's position.
        // Todd Howard, Who art in Bethesda, hallowed be Thy name.
        // Finding 2783: but not the loops of a body. A friend who signs out or goes through a door takes their burning torch
        // with them; it crackled on in the empty air, once more for every time they came back.
        if (ptr.getClass().isActor())
            MWBase::Environment::get().getSoundManager()->stopBodyLoops(ptr);
        MWBase::Environment::get().getLuaManager()->objectRemovedFromScene(ptr);
        if (const auto object = mPhysics->getObject(ptr))
        {
            if (object->getShapeInstance()->mVisualCollisionType == Resource::VisualCollisionType::None)
                mNavigator.removeObject(DetourNavigator::ObjectId(object), nullptr);
        }
        else if (mPhysics->getActor(ptr))
        {
            mWorld.removeNavigatorAgent(ptr);
        }
        mPhysics->remove(ptr);
        mRendering.removeObject(ptr);
        if (ptr.getClass().isActor())
            mRendering.removeWaterRippleEmitter(ptr);
        ptr.getRefData().setBaseNode(nullptr);
    }

    bool Scene::isCellActive(const CellStore& cell)
    {
        return mActiveCells.contains(&cell);
    }

    class PreloadMeshItem : public SceneUtil::WorkItem
    {
    public:
        explicit PreloadMeshItem(VFS::Path::NormalizedView mesh, Resource::SceneManager* sceneManager)
            : mMesh(mesh)
            , mSceneManager(sceneManager)
        {
        }

        void doWork() override
        {
            if (mAborted)
                return;

            try
            {
                mSceneManager->getTemplate(mMesh);
            }
            catch (const std::exception& e)
            {
                Log(Debug::Warning) << "Failed to get mesh template \"" << mMesh << "\" to preload: " << e.what();
            }
        }

        void abort() override { mAborted = true; }

    private:
        VFS::Path::Normalized mMesh;
        Resource::SceneManager* mSceneManager;
        std::atomic_bool mAborted{ false };
    };

    void Scene::preload(const std::string& mesh, bool useAnim)
    {
        const VFS::Path::Normalized meshPath = useAnim
            ? Misc::ResourceHelpers::correctActorModelPath(
                VFS::Path::toNormalized(mesh), mRendering.getResourceSystem()->getVFS())
            : VFS::Path::toNormalized(mesh);

        if (mRendering.getResourceSystem()->getSceneManager()->checkLoaded(meshPath, mRendering.getReferenceTime()))
            return;

        osg::ref_ptr<PreloadMeshItem> item(
            new PreloadMeshItem(meshPath, mRendering.getResourceSystem()->getSceneManager()));
        mRendering.getWorkQueue()->addWorkItem(item);
        const auto isDone = [](const osg::ref_ptr<SceneUtil::WorkItem>& v) { return v->isDone(); };
        mWorkItems.erase(std::remove_if(mWorkItems.begin(), mWorkItems.end(), isDone), mWorkItems.end());
        mWorkItems.emplace_back(std::move(item));
    }

    void Scene::preloadCells(float dt)
    {
        if (dt <= 1e-06)
            return;
#ifdef __EMSCRIPTEN__
        // OT3-2220: the door of the boot room leads out to an area nobody goes to, up to 80 cells of it.
        if (mBootRoom)
            return;
#endif
        std::vector<PositionCellGrid> exteriorPositions;

        const MWWorld::ConstPtr player = mWorld.getPlayerPtr();
        osg::Vec3f playerPos = player.getRefData().getPosition().asVec3();
        osg::Vec3f moved = playerPos - mLastPlayerPos;
        osg::Vec3f predictedPos = playerPos + moved / dt * mPredictionTime;

        if (mCurrentCell->isExterior())
            exteriorPositions.push_back(PositionCellGrid{
                predictedPos, gridCenterToBounds(getNewGridCenter(predictedPos, &mCurrentGridCenter)) });

        mLastPlayerPos = playerPos;

#ifdef __EMSCRIPTEN__
        prefetchNearbyFiles(playerPos, predictedPos, dt);
        mPlayerTimer -= dt;
        if (mPlayerTimer <= 0.f)
            prefetchPlayer(); // sets the timer
#endif

        if (mPreloadEnabled)
        {
            if (mPreloadDoors)
                preloadTeleportDoorDestinations(playerPos, predictedPos);
            if (mPreloadExteriorGrid)
                preloadExteriorGrid(playerPos, predictedPos);
            if (mPreloadFastTravel)
                preloadFastTravelDestinations(playerPos, exteriorPositions);
        }
#ifdef __EMSCRIPTEN__
        if (CellPreloader::modelsInSteps())
        {
            if (!mPreloadEnabled || !mPreloadExteriorGrid)
                preloadExteriorGrid(playerPos, predictedPos);
            if (dt < 0.1f) // not on top of a slow frame
                mPreloader->stepModels(mRendering.getReferenceTime());
        }
#endif

        mPreloader->setTerrainPreloadPositions(exteriorPositions);
    }

    void Scene::preloadTeleportDoorDestinations(const osg::Vec3f& playerPos, const osg::Vec3f& predictedPos)
    {
        std::vector<MWWorld::ConstPtr> teleportDoors;
        for (const MWWorld::CellStore* cellStore : mActiveCells)
        {
            typedef MWWorld::CellRefList<ESM::Door>::List DoorList;
            const DoorList& doors = cellStore->getReadOnlyDoors().mList;
            for (auto& door : doors)
            {
                if (!door.mRef.getTeleport())
                {
                    continue;
                }
                teleportDoors.emplace_back(&door, cellStore);
            }
        }

        for (const MWWorld::ConstPtr& door : teleportDoors)
        {
            float sqrDistToPlayer = (playerPos - door.getRefData().getPosition().asVec3()).length2();
            sqrDistToPlayer
                = std::min(sqrDistToPlayer, (predictedPos - door.getRefData().getPosition().asVec3()).length2());

            if (sqrDistToPlayer < mPreloadDistance * mPreloadDistance)
            {
                try
                {
                    preloadCellWithSurroundings(mWorld.getWorldModel().getCell(door.getCellRef().getDestCell()));
                }
                catch (const std::exception& e)
                {
                    Log(Debug::Warning) << "Failed to schedule preload for door " << door.toString() << ": "
                                        << e.what();
                }
            }
        }
    }

#ifdef __EMSCRIPTEN__
    // CELL LOADS WAITED ON THE NETWORK. Entering an exterior read ~40 missing 2 MB chunks one at a
    // time with the game blocked: 2.9 s median, 15 s at the 90th percentile; the engine's own work
    // was ~0.3 s (prod 2026-10-19..21, 188 cell changes). The same targets the preloader would pick
    // -- teleport doors within reach, the ring of exterior cells past the loaded grid -- are named
    // to the page once per cell, as model paths; it fetches their bytes (and the textures those
    // models name) into the chunk store without blocking anything.
    void Scene::prefetchNearbyFiles(const osg::Vec3f& playerPos, const osg::Vec3f& predictedPos, float dt)
    {
        // Further than the preloader's reach: a download needs more lead time than a parse.
        const float reach = std::max(mPreloadDistance, 3000.f);
        prefetchQueuedCells();
        for (const MWWorld::CellStore* cellStore : mActiveCells)
        {
            for (const auto& door : cellStore->getReadOnlyDoors().mList)
            {
                if (!door.mRef.getTeleport())
                    continue;
                const MWWorld::ConstPtr ptr(&door, cellStore);
                const osg::Vec3f pos = ptr.getRefData().getPosition().asVec3();
                const float d2 = std::min((playerPos - pos).length2(), (predictedPos - pos).length2());
                if (d2 >= reach * reach)
                    continue;
                const ESM::RefId dest = ptr.getCellRef().getDestCell();
                if (dest.empty() || mPrefetchedCells.count(dest))
                    continue;
                try
                {
                    CellStore& destCell = mWorld.getWorldModel().getCell(dest);
                    // OT3-762: A DOOR OUT TO AN EXTERIOR LOADS A WHOLE AREA, not one cell: the grid
                    // around its landing and, with distant terrain, the statics and ground of every
                    // cell within the viewing distance. Only the landing's own cell used to be named,
                    // so leaving the Imperial Prison Ship (every new player's first exterior) read the
                    // other eight cells of Seyda Neen and the ring around them one blocking miss at a
                    // time behind the loading screen, after minutes spent beside the hatch. Named here
                    // in the background (mode 2), the landing's cell first.
                    if (destCell.getCell()->isExterior())
                    {
                        const ESM::RefId ws = destCell.getCell()->getWorldSpace();
                        prefetchGridArea(ptr.getCellRef().getDoorDest().asVec3(),
                            destCell.getCell()->getExteriorCellLocation(),
                            ESM::isEsm4Ext(ws) ? Constants::ESM4CellGridRadius : Constants::CellGridRadius, 2);
                    }
                    else
                        prefetchCellFiles(destCell);
                }
                catch (const std::exception&)
                {
                }
                mPrefetchedCells.insert(dest);
            }
        }

        if (!mWorld.isCellExterior())
            return;
        const int ring = mHalfGridSize + 1;
        const ESM::RefId worldspace = mWorld.getCurrentWorldspace();
        const int cellSize = ESM::getCellSize(worldspace);
        const float loadDist = cellSize / 2 + cellSize - mCellLoadingThreshold + reach;
        // Finding 1662: the distant cells that come into the terrain's reach on the way (below), and OT3-1679: the next
        // grid's own for who is faster than a runner. ?pfwalk=0: as before.
        static const bool sWalk
            = EM_ASM_INT({ return new RegExp('[?&]pfwalk=0(?:&|#|$)').test(location.search) ? 0 : 1; }) != 0;
        osg::Vec2f ahead(predictedPos.x() - playerPos.x(), predictedPos.y() - playerPos.y());
        if (const float usual = ahead.length(); sWalk && usual > 0.f && mPredictionTime > 0.f)
            ahead *= MWMP::WalkAhead::nextGrid(usual / mPredictionTime, usual, reach) / usual;
        ahead += osg::Vec2f(playerPos.x(), playerPos.y());
        for (int dx = -ring; dx <= ring; ++dx)
        {
            for (int dy = -ring; dy <= ring; ++dy)
            {
                if (dy != ring && dy != -ring && dx != ring && dx != -ring)
                    continue; // the loaded grid is already in memory
                const ESM::ExteriorCellLocation index(
                    mCurrentGridCenter.x() + dx, mCurrentGridCenter.y() + dy, worldspace);
                const osg::Vec2f center = ESM::indexToPosition(index, true);
                const float dist = std::min(
                    std::max(std::abs(center.x() - playerPos.x()), std::abs(center.y() - playerPos.y())),
                    std::max(std::abs(center.x() - ahead.x()), std::abs(center.y() - ahead.y())));
                if (dist >= loadDist)
                    continue;
                try
                {
                    prefetchCellFiles(mWorld.getWorldModel().getExterior(index));
                }
                catch (const std::exception&)
                {
                }
            }
        }

        if (!sWalk || ESM::isEsm4Ext(worldspace))
            return;
        for (const MWMP::GridLoadCell& c : mWalkAhead.look(playerPos.x(), playerPos.y(), dt, mCurrentGridCenter.x(),
                 mCurrentGridCenter.y(), mHalfGridSize, cellSize,
                 [&] { return mRendering.getTerrainReach(worldspace, mRendering.getViewDistance()); }))
            mAreaPrefetch.add(ESM::ExteriorCellLocation(c.mX, c.mY, worldspace), c.mRing);
    }

    // OT3-1697: A TRIP LANDS IN THE FRAME IT IS CHOSEN. A door's area is named while the player walks up to it; the
    // place behind a row of the Travel window, a Recall or a party leader's strider was named by nobody until the
    // loading screen stood there. Listed a few cells a tick, as a door's area is.
    void Scene::prefetchDestination(const ESM::RefId& cellId, const osg::Vec3f& pos, bool whole)
    {
        CellStore* cell = mWorld.getWorldModel().findCell(cellId, false);
        if (cell == nullptr || mActiveCells.count(cell) || !mAreaPrefetch.startTrip(cellId))
            return;
        const MWWorld::Cell& record = *cell->getCell();
        if (!record.isExterior())
            mAreaPrefetch.add(cellId, false, cellId);
        else
            prefetchGridArea(pos, record.getExteriorCellLocation(),
                ESM::isEsm4Ext(record.getWorldSpace()) ? Constants::ESM4CellGridRadius : Constants::CellGridRadius, 3,
                cellId, whole);
    }

    // OT3-2220: HOME, WHILE A RETURNING PLAYER WAITS FOR IT. The restore's teleport named home as its own load
    // began, so nearly all of it was read a piece at a time with the page frozen. The same list, a little earlier:
    // bootroom.lua holds the teleport until the page has it all, or for a few seconds at most.
    void Scene::prefetchArrival(const ESM::RefId& cellId, const osg::Vec3f& pos)
    {
        CellStore* cell = mWorld.getWorldModel().findCell(cellId, false);
        if (cell == nullptr)
            return;
        const MWWorld::Cell& record = *cell->getCell();
        if (!record.isExterior())
        {
            std::set<std::string> seen;
            std::string out;
            collectCellFiles(*cell, false, seen, out);
            postCellFiles(out, 4);
        }
        else
            prefetchGridArea(pos, record.getExteriorCellLocation(),
                ESM::isEsm4Ext(record.getWorldSpace()) ? Constants::ESM4CellGridRadius : Constants::CellGridRadius, 4);
    }

    void Scene::prefetchBodies(
        const std::vector<ESM::RefId>& records, const std::vector<ESM::RefId>& worn, const std::string& key)
    {
        const MWWorld::ESMStore& store = mWorld.getStore();
        std::vector<std::string_view> models;
        // Finding 1767: a spell, or a thing used for its magic, stands for the creatures it calls.
        const auto addCalled = [&](const ESM::EffectList& effects) {
            for (const ESM::IndexedENAMstruct& effect : effects.mList)
                if (MWMechanics::isSummoningEffect(effect.mData.mEffectID))
                    if (const ESM::Creature* creature = store.get<ESM::Creature>().search(
                            MWMechanics::getSummonedCreature(effect.mData.mEffectID)))
                        models.push_back(creature->mModel.getOriginal());
        };
        for (const ESM::RefId& id : records)
        {
            if (const ESM::Spell* spell = store.get<ESM::Spell>().search(id))
            {
                addCalled(spell->mEffects);
                continue;
            }
            try
            {
                const ManualRef ref(store, id);
                const ConstPtr ptr = ref.getPtr();
                if (const ESM::Enchantment* magic
                    = store.get<ESM::Enchantment>().search(ptr.getClass().getEnchantment(ptr)))
                {
                    addCalled(magic->mEffects);
                    continue;
                }
                collectRefModels(store, ptr, models);
            }
            catch (const std::exception&)
            {
                continue; // a record this load order does not have
            }
            const ESM::NPC* npc = store.get<ESM::NPC>().search(id);
            for (const ESM::RefId& item : worn)
                addWornModels(store, item, npc != nullptr && (npc->mFlags & ESM::NPC::Female), models);
        }
        std::set<std::string> seen;
        std::string out;
        nameModels(models, seen, out);
        if (key.empty())
            postPrefetch(out, 0);
        else if (!out.empty())
            EM_ASM({ if (Module.__omwPrefetch) Module.__omwPrefetch(UTF8ToString($0), 5, UTF8ToString($1)); },
                out.c_str(), key.c_str());
        if (key.empty() || !MWMP::bodySteps())
            return;
        std::vector<std::string> files;
        for (std::string_view left = out; !left.empty();)
        {
            const std::string_view file = left.substr(0, left.find('\n'));
            left.remove_prefix(file.size() + 1);
            const bool skeleton = file.ends_with(".nif") && Misc::getFileName(file).starts_with('x');
            if (!skeleton || !mBodySkeletons.contains(file))
                files.emplace_back(file);
        }
        mBodyAhead.name(key, std::move(files), mRendering.getReferenceTime());
    }

    bool Scene::bodyMade(const std::string& key)
    {
        const auto here = [&] {
            return EM_ASM_INT(
                       { return Module.__omwBodyHere ? Module.__omwBodyHere(UTF8ToString($0)) : 1; }, key.c_str())
                != 0;
        };
        if (!MWMP::bodySteps())
            return here();
        Resource::ResourceSystem* const resources = mRendering.getResourceSystem();
        Resource::SceneManager* const models = resources->getSceneManager();
        const auto load = [&](const std::string& file) -> osg::ref_ptr<const osg::Object> {
            const VFS::Path::Normalized path(file);
            try
            {
                if (file.ends_with(".kf"))
                    return resources->getKeyframeManager()->get(path);
                if (Misc::getFileName(file).starts_with('x'))
                    mBodySkeletons.insert(file);
                if (resources->getVFS()->exists(path)) // else the body says so itself, as before
                    return models->getTemplate(path);
            }
            catch (const std::exception& e)
            {
                Log(Debug::Warning) << "Failed to make \"" << file << "\" ahead for a body: " << e.what();
            }
            return nullptr;
        };
        const auto ready = [&](const osg::ref_ptr<const osg::Object>& made) { return !models->isCompiling(made.get()); };
        return mBodyAhead.made(key, mRendering.getReferenceTime(), here, load, ready);
    }

    void Scene::prefetchShown(const std::vector<ESM::RefId>& items)
    {
        const Ptr player = mWorld.getPlayerPtr();
        const ESM::NPC* npc = player.get<ESM::NPC>()->mBase;
        std::vector<std::string_view> models;
        for (const ESM::RefId& item : items)
            if (mIdleNamed.insert(item).second)
                addWornModels(mWorld.getStore(), item, !npc->isMale(), models, true);
        std::set<std::string> seen;
        std::string out;
        nameModels(models, seen, out);
        postPrefetch(out, 7);
    }

    // The body of a werewolf, its skeletons and the hide it wears (NpcAnimation::updateNpcBase).
    static void addWerewolf(const MWWorld::ESMStore& store, const ESM::NPC& npc, std::vector<std::string_view>& models)
    {
        const ESM::RefId race = ESM::RefId::stringRefId("werewolf");
        for (const bool arms : { false, true })
        {
            for (const ESM::BodyPart* part : MWRender::NpcAnimation::getBodyParts(race, !npc.isMale(), arms, true))
                if (part != nullptr)
                    models.push_back(part->mModel.getOriginal());
            models.push_back(Misc::ResourceHelpers::meshPathForESM3(
                MWRender::getActorSkeleton(arms, !npc.isMale(), false, true)));
        }
        for (const std::string_view name : { "WerewolfHead", "WerewolfHair" })
            if (const ESM::BodyPart* part = store.get<ESM::BodyPart>().search(ESM::RefId::stringRefId(name)))
                models.push_back(part->mModel.getOriginal());
        addWornModels(store, ESM::RefId::stringRefId("werewolfrobe"), !npc.isMale(), models);
    }

    bool Scene::playerKitHere()
    {
        const Ptr player = mWorld.getPlayerPtr();
        const InventoryStore& inventory = player.getClass().getInventoryStore(player);
        const ESM::RefId wolf = ESM::RefId::stringRefId("werewolf"); // finding 931: the whole body is new
        std::vector<ESM::RefId> worn;
        for (int slot = 0; slot < InventoryStore::Slots; ++slot)
            if (const auto item = inventory.getSlot(slot); item != inventory.end())
                worn.push_back(item->getCellRef().getRefId());
        if (player.getClass().getNpcStats(player).isWerewolf())
            worn.push_back(wolf);
        const double now
            = std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
        if (const std::vector<ESM::RefId> missing = mKitHold.ask(worn, now); !missing.empty())
        {
            const ESM::NPC* npc = player.get<ESM::NPC>()->mBase;
            std::vector<std::string_view> models;
            for (const ESM::RefId& item : missing)
                if (item == wolf)
                    addWerewolf(mWorld.getStore(), *npc, models);
                else
                    addWornModels(mWorld.getStore(), item, !npc->isMale(), models, true);
            std::set<std::string> seen;
            std::string out;
            nameModels(models, seen, out);
            if (!out.empty())
                EM_ASM({ if (Module.__omwPrefetch) Module.__omwPrefetch(UTF8ToString($0), 5, 'me'); }, out.c_str());
        }
        return mKitHold.here(
            EM_ASM_INT({ return Module.__omwBodyHere ? Module.__omwBodyHere('me') : 1; }) != 0, now);
    }

    void Scene::prefetchPlayer()
    {
        mPlayerTimer = 10.f;
        const Ptr player = mWorld.getPlayerPtr();
        const MWMechanics::NpcStats& stats = player.getClass().getNpcStats(player);
        // Every effect the player's spells and enchanted things have.
        std::set<ESM::RefId> effects;
        const auto add = [&](const ESM::EffectList& list) {
            for (const ESM::IndexedENAMstruct& effect : list.mList)
                effects.insert(effect.mData.mEffectID);
        };
        for (const ESM::Spell* spell : stats.getSpells())
            add(spell->mEffects);
        const ContainerStore& pack = player.getClass().getContainerStore(player);
        for (auto item = pack.cbegin(); item != pack.cend(); ++item)
            if (const ESM::RefId id = item->getClass().getEnchantment(*item); !id.empty())
                if (const ESM::Enchantment* enchantment = mWorld.getStore().get<ESM::Enchantment>().search(id))
                    add(enchantment->mEffects);
        prefetchIdle(effects);
        if (!prefetchMagicTrips(effects))
            mPlayerTimer = 0.2f;
    }

    bool Scene::prefetchMagicTrips(const std::set<ESM::RefId>& effects)
    {
        const Ptr player = mWorld.getPlayerPtr();
        const MWMechanics::NpcStats& stats = player.getClass().getNpcStats(player);
        if (effects.count(ESM::MagicEffect::Recall) && !stats.getMarkedCell().empty())
            prefetchDestination(stats.getMarkedCell(), stats.getMarkedPosition().asVec3(), true);
        // Finding 930. Only the cells around the landing: up to 110 MB that nobody asked for yet, and the
        // distant land beyond them is half as much again.
        bool found = true;
        const std::pair<ESM::RefId, std::string_view> interventions[]
            = { { ESM::MagicEffect::DivineIntervention, "divinemarker" },
                  { ESM::MagicEffect::AlmsiviIntervention, "templemarker" } };
        for (const auto& [effect, marker] : interventions)
        {
            if (!effects.count(effect))
                continue;
            const std::optional<ConstPtr> landing = mWorld.findClosestMarker(ESM::RefId::stringRefId(marker), 2.0);
            if (!landing)
                found = false;
            else if (!landing->isEmpty())
                prefetchDestination(landing->getCell()->getCell()->getId(),
                    landing->getRefData().getPosition().asVec3(), false);
        }
        return found;
    }

    // Finding 929: the creature an effect calls, or the gear it puts on the player.
    void Scene::addSummoned(const ESM::RefId& effect, std::vector<std::string_view>& models)
    {
        const MWWorld::ESMStore& store = mWorld.getStore();
        // Asked of a summons only: the table behind it wants every one of Morrowind's settings, and the demo has none.
        if (MWMechanics::isSummoningEffect(effect))
            if (const ESM::RefId id = MWMechanics::getSummonedCreature(effect); mIdleNamed.insert(id).second)
                if (const ESM::Creature* creature = store.get<ESM::Creature>().search(id))
                    models.push_back(creature->mModel.getOriginal());
        const Ptr player = mWorld.getPlayerPtr();
        for (const ESM::RefId& item : MWMechanics::getBoundItems(effect))
            if (mIdleNamed.insert(item).second)
                addWornModels(store, item, !player.get<ESM::NPC>()->mBase->isMale(), models, true);
    }

    // Finding 932: WHO MAY YET APPEAR IN A CELL AND STANDS IN NO LIST: whom its scripts place, whom its casters summon.
    // They are not held back when they appear: what is said about them meanwhile (a blow, a death) would be lost.
    void Scene::addBrought(CellStore& cell, std::vector<std::string_view>& models)
    {
        const MWWorld::ESMStore& store = mWorld.getStore();
        const auto addSpells = [&](const ESM::SpellList& spells) {
            for (const ESM::RefId& id : spells.mList)
                if (const ESM::Spell* spell = store.get<ESM::Spell>().search(id))
                    for (const ESM::IndexedENAMstruct& effect : spell->mEffects.mList)
                        if (MWMechanics::isSummoningEffect(effect.mData.mEffectID))
                            addSummoned(effect.mData.mEffectID, models);
        };
        cell.forEachConst([&](const MWWorld::ConstPtr& ptr) {
            if (ptr.getType() == ESM::NPC::sRecordId)
                addSpells(ptr.get<ESM::NPC>()->mBase->mSpells);
            else if (ptr.getType() == ESM::Creature::sRecordId)
                addSpells(ptr.get<ESM::Creature>()->mBase->mSpells);
            const ESM::RefId scriptId = ptr.getClass().getScript(ptr);
            if (scriptId.empty() || !mIdleNamed.insert(scriptId).second)
                return true;
            const ESM::Script* script = store.get<ESM::Script>().search(scriptId);
            if (script == nullptr)
                return true;
            for (const std::string& name : MWMP::placedByScript(script->mScriptText))
            {
                const ESM::RefId id = ESM::RefId::stringRefId(name);
                if ((store.get<ESM::NPC>().search(id) == nullptr && store.get<ESM::Creature>().search(id) == nullptr)
                    || !mIdleNamed.insert(id).second)
                    continue;
                const ManualRef ref(store, id);
                collectRefModels(store, ref.getPtr(), models);
            }
            return true;
        });
    }

    void Scene::prefetchIdle(const std::set<ESM::RefId>& effects)
    {
        const MWWorld::ESMStore& store = mWorld.getStore();
        const VFS::Manager* vfs = mRendering.getResourceSystem()->getVFS();
        const Ptr player = mWorld.getPlayerPtr();
        const ESM::NPC* npc = player.get<ESM::NPC>()->mBase;
        std::vector<std::string_view> models;
        std::set<std::string> seen;
        std::string out;
        const auto addTexture = [&](const VFS::Path::Normalized& path) {
            if (seen.insert(path.value()).second)
                out += path.value() + '\n';
        };
        // THE GAME'S SPELL EFFECTS, WHOEVER CASTS: what is cast, flies, hits, bursts and calls (all named VFX_), their
        // particles and the shimmer of enchanted things. 28 MB of the archives, 12 of it not in a new game's own list.
        if (mIdleRound == 0)
        {
            for (const ESM::Static& object : store.get<ESM::Static>())
                if (object.mId.startsWith("vfx_"))
                    models.push_back(object.mModel.getOriginal());
            for (const ESM::Weapon& bolt : store.get<ESM::Weapon>())
                if (bolt.mId.startsWith("vfx_"))
                    models.push_back(bolt.mModel.getOriginal());
            nameModels(models, seen, out);
            models.clear();
            for (const ESM::MagicEffect& effect : store.get<ESM::MagicEffect>())
                if (!effect.mParticle.empty())
                    addTexture(Misc::ResourceHelpers::correctTexturePath(effect.mParticle.getNormalized(), *vfs));
            for (int i = 0; i < 32; ++i)
                addTexture(VFS::Path::Normalized(
                    "textures/magicitem/caust" + std::string(i < 10 ? "0" : "") + std::to_string(i) + ".dds"));
        }
        // The pictures of things in the menus: 8 MB, 2 of it new.
        else if (mIdleRound == 1)
        {
            const auto addIcons = [&](const auto& records) {
                for (const auto& record : records)
                    if (!record.mIcon.empty())
                        addTexture(Misc::ResourceHelpers::correctIconPath(record.mIcon.getNormalized(), *vfs));
            };
            addIcons(store.get<ESM::Weapon>());
            addIcons(store.get<ESM::Armor>());
            addIcons(store.get<ESM::Clothing>());
            addIcons(store.get<ESM::Miscellaneous>());
            addIcons(store.get<ESM::Book>());
            addIcons(store.get<ESM::Ingredient>());
            addIcons(store.get<ESM::Potion>());
            addIcons(store.get<ESM::Apparatus>());
            addIcons(store.get<ESM::Light>());
            addIcons(store.get<ESM::Lockpick>());
            addIcons(store.get<ESM::Probe>());
            addIcons(store.get<ESM::Repair>());
        }
        ++mIdleRound;

        const ContainerStore& pack = player.getClass().getContainerStore(player);
        for (auto item = pack.cbegin(); item != pack.cend(); ++item)
            if (const ESM::RefId& id = item->getCellRef().getRefId(); mIdleNamed.insert(id).second)
                addWornModels(store, id, !npc->isMale(), models, true);
        for (const ESM::RefId& effect : effects)
            addSummoned(effect, models);

        // Finding 931: Sanies Lupinus breaks out at night, and on Solstheim others change.
        static const std::set<ESM::RefId> solstheim{ ESM::RefId::stringRefId("Moesring Mountains Region"),
            ESM::RefId::stringRefId("Felsaad Coast Region"), ESM::RefId::stringRefId("Isinfier Plains Region"),
            ESM::RefId::stringRefId("Brodir Grove Region"), ESM::RefId::stringRefId("Thirsk Region"),
            ESM::RefId::stringRefId("Hirstaang Forest Region") };
        const GlobalVariableName pcWerewolf{ std::string_view("pcwerewolf") }; // Bloodmoon's; the demo has none
        const MWMechanics::NpcStats& stats = player.getClass().getNpcStats(player);
        const ESM::Spell* lupinus = store.get<ESM::Spell>().search(ESM::RefId::stringRefId("werewolf blood"));
        if ((stats.isWerewolf() || (lupinus != nullptr && stats.getSpells().hasSpell(lupinus))
                || (mWorld.getGlobalVariableType(pcWerewolf) != ' ' && mWorld.getGlobalInt(pcWerewolf) != 0)
                || solstheim.count(player.getCell()->getCell()->getRegion()))
            && mIdleNamed.insert(ESM::RefId::stringRefId("werewolf")).second)
        {
            addWerewolf(store, *npc, models);
            addTexture(VFS::Path::Normalized("textures/werewolfoverlay.dds"));
        }

        // Each cell once while it is loaded.
        std::erase_if(mIdleCells, [&](const CellStore* cell) { return !mActiveCells.count(const_cast<CellStore*>(cell)); });
        for (CellStore* cell : mActiveCells)
            if (mIdleCells.insert(cell).second)
                addBrought(*cell, models);

        nameModels(models, seen, out);
        postPrefetch(out, 6);
    }

    void Scene::postCellFiles(const std::string& files, int mode)
    {
        postPrefetch(files, mode);
        std::string gear;
        nameModels(mGearModels, mGearNamed, gear);
        mGearModels.clear();
        postPrefetch(gear, 8);
    }

    void Scene::prefetchCellFiles(CellStore& cell, bool urgent)
    {
        if (!mPrefetchedCells.insert(cell.getCell()->getId()).second && !urgent)
            return;
        std::set<std::string> seen;
        std::string out;
        collectCellFiles(cell, false, seen, out);
        postCellFiles(out, urgent ? 1 : 0);
    }

    void Scene::prefetchGridArea(const osg::Vec3f& pos, const ESM::ExteriorCellLocation& centre, int halfGrid,
        int mode, const std::optional<ESM::RefId>& trip, bool whole)
    {
        // Finding 661: every cell the terrain reads, by its own rule (mwmp/gridloadcells.hpp). A door's
        // area is wanted later, when a lowered viewing distance (viewdist.lua) may be back at the
        // setting's; the load that starts now reads at the distance of now.
        const bool now = mode == 1 || mode == 4;
        const float distance = now
            ? mRendering.getViewDistance()
            : std::max(mRendering.getViewDistance(), Settings::camera().mViewingDistance.get());
        const std::vector<MWMP::GridLoadCell> cells
            = MWMP::cellsReadByGridLoad(pos.x(), pos.y(), centre.mX, centre.mY, halfGrid,
                ESM::getCellSize(centre.mWorldspace), mRendering.getTerrainReach(centre.mWorldspace, distance));
        // In the background a few cells a tick: listing a cell loads its references, and an area is
        // up to 84 cells at the high tier's distance, all in one frame beside a door otherwise.
        if (!now)
        {
            for (const MWMP::GridLoadCell& c : cells)
                if (whole || !c.mRing)
                    mAreaPrefetch.add(ESM::ExteriorCellLocation(c.mX, c.mY, centre.mWorldspace), c.mRing, trip);
            return;
        }
        std::set<std::string> seen;
        std::string out;
        for (const MWMP::GridLoadCell& c : cells)
            collectAreaCell(ESM::ExteriorCellLocation(c.mX, c.mY, centre.mWorldspace), c.mRing, false, seen, out);
        postCellFiles(out, mode);
    }

    void Scene::prefetchQueuedCells()
    {
        if (mAreaPrefetch.empty())
            return;
        std::set<std::string> seen;
        std::string out;
        const auto start = std::chrono::steady_clock::now();
        const bool trip = mAreaPrefetch.nextIsTrip();
        do
        {
            const auto entry = mAreaPrefetch.take();
            collectAreaCell(entry.mCell, entry.mRing, true, seen, out);
        } while (!mAreaPrefetch.empty() && mAreaPrefetch.nextIsTrip() == trip
            && std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count()
                < kAreaPrefetchBudgetMs);
        postCellFiles(out, trip ? 3 : 2);
    }

    void Scene::collectAreaCell(
        const AreaCell& location, bool ring, bool remember, std::set<std::string>& seen, std::string& out)
    {
        try
        {
            const auto* exterior = std::get_if<ESM::ExteriorCellLocation>(&location);
            CellStore& cell = exterior ? mWorld.getWorldModel().getExterior(*exterior)
                                       : mWorld.getWorldModel().getCell(std::get<ESM::RefId>(location));
            if (mActiveCells.count(&cell))
                return; // in memory already
            // A grid cell named in full counts as prefetched (prefetchNearbyFiles skips it); a
            // ring cell's paged models are not all of it, so it does not.
            if (remember && !ring)
                mPrefetchedCells.insert(cell.getCell()->getId());
            collectCellFiles(cell, ring, seen, out);
        }
        catch (const std::exception&)
        {
        }
    }

    void Scene::collectCellFiles(CellStore& cell, bool pagedOnly, std::set<std::string>& seen, std::string& out)
    {
        const MWWorld::ESMStore& store = mWorld.getStore();
        std::vector<std::string_view> models;
        cell.forEachConst([&](const MWWorld::ConstPtr& ptr) {
            // OT3-762: a ring cell past the grid is read only by object paging (objectpaging.cpp:
            // statics, activators, doors, containers); its actors and items wait for its own load.
            if (pagedOnly && ptr.getType() != ESM::Static::sRecordId && ptr.getType() != ESM::Activator::sRecordId
                && ptr.getType() != ESM::Door::sRecordId && ptr.getType() != ESM::Container::sRecordId
                && !(ptr.getType() == ESM::Light::sRecordId && Settings::terrain().mObjectPagingLamps)) // OT3-1406
                return true;
            collectRefModels(store, ptr, models);
            collectRolledGear(store, ptr, mGearModels);
            return true;
        });
        nameModels(models, seen, out, pagedOnly);
        // THE GROUND'S TEXTURES (exterior cells): the land record's VTEX indices, resolved the way
        // ESMTerrain::Storage::getTextureName does. The model scan never finds these: no mesh names them.
        const VFS::Manager* vfs = MWBase::Environment::get().getResourceSystem()->getVFS();
        const MWWorld::Cell& cellVariant = *cell.getCell();
        if (cellVariant.isExterior() && !ESM::isEsm4Ext(cellVariant.getWorldSpace()))
        {
            osg::ref_ptr<const ESMTerrain::LandObject> land
                = mRendering.getLandManager()->getLand(cellVariant.getExteriorCellLocation());
            const ESM::LandData* data = land ? land->getData(ESM::Land::DATA_VTEX) : nullptr;
            if (data)
            {
                std::set<std::uint16_t> ids(data->getTextures().begin(), data->getTextures().end());
                for (const std::uint16_t id : ids)
                {
                    constexpr VFS::Path::NormalizedView defaultTexture("_land_default.dds");
                    VFS::Path::NormalizedView texture = defaultTexture;
                    // NB: vtex ids are ltex ids + 1; 0 is the default texture.
                    if (id != 0)
                    {
                        const ESM::Path* ltex = store.get<ESM::LandTexture>().search(id - 1, land->getPlugin());
                        if (ltex == nullptr)
                            continue;
                        texture = ltex->getNormalized();
                    }
                    const VFS::Path::Normalized path = Misc::ResourceHelpers::correctTexturePath(texture, *vfs);
                    if (!seen.insert(path.value()).second)
                        continue;
                    out += path.value();
                    out += '\n';
                }
            }
        }
    }
#endif

    void Scene::preloadExteriorGrid(const osg::Vec3f& playerPos, const osg::Vec3f& predictedPos)
    {
        if (!mWorld.isCellExterior())
            return;

        int halfGridSizePlusOne = mHalfGridSize + 1;

        int cellX, cellY;
        cellX = mCurrentGridCenter.x();
        cellY = mCurrentGridCenter.y();
        ESM::RefId extWorldspace = mWorld.getCurrentWorldspace();

        int cellSize = ESM::getCellSize(extWorldspace);

        for (int dx = -halfGridSizePlusOne; dx <= halfGridSizePlusOne; ++dx)
        {
            for (int dy = -halfGridSizePlusOne; dy <= halfGridSizePlusOne; ++dy)
            {
                if (dy != halfGridSizePlusOne && dy != -halfGridSizePlusOne && dx != halfGridSizePlusOne
                    && dx != -halfGridSizePlusOne)
                    continue; // only care about the outer (not yet loaded) part of the grid
                ESM::ExteriorCellLocation cellIndex(cellX + dx, cellY + dy, extWorldspace);
                const osg::Vec2f thisCellCenter = ESM::indexToPosition(cellIndex, true);

                float dist = std::max(
                    std::abs(thisCellCenter.x() - playerPos.x()), std::abs(thisCellCenter.y() - playerPos.y()));
                dist = std::min(dist,
                    std::max(std::abs(thisCellCenter.x() - predictedPos.x()),
                        std::abs(thisCellCenter.y() - predictedPos.y())));
                float loadDist = cellSize / 2 + cellSize - mCellLoadingThreshold + mPreloadDistance;

                if (dist < loadDist)
                    preloadCell(mWorld.getWorldModel().getExterior(cellIndex));
            }
        }
    }

    void Scene::preloadCellWithSurroundings(CellStore& cell)
    {
        if (!cell.isExterior())
        {
            mPreloader->preload(cell, mRendering.getReferenceTime());
            return;
        }

        const int cellX = cell.getCell()->getGridX();
        const int cellY = cell.getCell()->getGridY();

        std::vector<std::pair<int, int>> cells;
        const std::size_t gridSize = static_cast<std::size_t>(2 * mHalfGridSize + 1);
        cells.reserve(gridSize * gridSize);

        iterateOverCellsAround(cellX, cellY, mHalfGridSize, [&](int x, int y) { cells.emplace_back(x, y); });

        sortCellsToLoad(cellX, cellY, cells);

        const std::size_t leftCapacity = mPreloader->getMaxCacheSize() - mPreloader->getCacheSize();
        if (cells.size() > leftCapacity)
        {
            [[maybe_unused]] static const bool logged = [&] {
                Log(Debug::Warning) << "Not enough cell preloader cache capacity to preload exterior cells, consider "
                                       "increasing \"preload cell cache max\" up to "
                                    << (mPreloader->getCacheSize() + cells.size());
                return true;
            }();
            cells.resize(leftCapacity);
        }

        const ESM::RefId worldspace = cell.getCell()->getWorldSpace();
        for (const auto& [x, y] : cells)
            mPreloader->preload(mWorld.getWorldModel().getExterior(ESM::ExteriorCellLocation(x, y, worldspace)),
                mRendering.getReferenceTime());
    }

    void Scene::preloadCell(CellStore& cell)
    {
        mPreloader->preload(cell, mRendering.getReferenceTime());
    }

    void Scene::preloadTerrain(const osg::Vec3f& pos, ESM::RefId worldspace, bool sync)
    {
        if (mRendering.getTerrain()->getWorldspace() != worldspace)
            throw std::runtime_error("preloadTerrain can only work with the current exterior worldspace");

        ESM::ExteriorCellLocation cellPos = ESM::positionToExteriorCellLocation(pos.x(), pos.y(), worldspace);
        const PositionCellGrid position{ pos, gridCenterToBounds({ cellPos.mX, cellPos.mY }) };
        mPreloader->abortTerrainPreloadExcept(&position);
        mPreloader->setTerrainPreloadPositions(std::span(&position, 1));
        if (!sync)
            return;

        Loading::Listener* loadingListener = MWBase::Environment::get().getWindowManager()->getLoadingScreen();
        Loading::ScopedLoad load(loadingListener);

        loadingListener->setLabel("#{OMWEngine:InitializingData}");

        mPreloader->syncTerrainLoad(*loadingListener);
    }

    void Scene::updateSelfStates()
    {
        mSelfStateAge = 0.f;
        if (mRendering.pagingAsksScripts()
            && mRendering.pagingSetSelfStates(MWBase::Environment::get().getScriptManager()->getSelfStates()))
            reloadTerrain();
    }

    void Scene::reloadTerrain()
    {
        mPreloader->setTerrainPreloadPositions({});
    }

    struct ListFastTravelDestinationsVisitor
    {
        ListFastTravelDestinationsVisitor(float preloadDist, const osg::Vec3f& playerPos)
            : mPreloadDist(preloadDist)
            , mPlayerPos(playerPos)
        {
        }

        bool operator()(const MWWorld::Ptr& ptr)
        {
            if ((ptr.getRefData().getPosition().asVec3() - mPlayerPos).length2() > mPreloadDist * mPreloadDist)
                return true;

            if (ptr.getClass().isNpc())
            {
                const std::vector<ESM::Transport::Dest>& transport = ptr.get<ESM::NPC>()->mBase->mTransport.mList;
                mList.insert(mList.begin(), transport.begin(), transport.end());
            }
            else
            {
                const std::vector<ESM::Transport::Dest>& transport = ptr.get<ESM::Creature>()->mBase->mTransport.mList;
                mList.insert(mList.begin(), transport.begin(), transport.end());
            }
            return true;
        }
        float mPreloadDist;
        osg::Vec3f mPlayerPos;
        std::vector<ESM::Transport::Dest> mList;
    };

    void Scene::preloadFastTravelDestinations(
        const osg::Vec3f& playerPos, std::vector<PositionCellGrid>& exteriorPositions)
    {
        ListFastTravelDestinationsVisitor listVisitor(mPreloadDistance, playerPos);
        ESM::RefId extWorldspace = mWorld.getCurrentWorldspace();
        for (MWWorld::CellStore* cellStore : mActiveCells)
        {
            cellStore->forEachType<ESM::NPC>(listVisitor);
            cellStore->forEachType<ESM::Creature>(listVisitor);
        }

        for (ESM::Transport::Dest& dest : listVisitor.mList)
        {
            if (!dest.mCellName.empty())
                preloadCell(mWorld.getWorldModel().getInterior(dest.mCellName));
            else
            {
                osg::Vec3f pos = dest.mPos.asVec3();
                const ESM::ExteriorCellLocation cellIndex
                    = ESM::positionToExteriorCellLocation(pos.x(), pos.y(), extWorldspace);
                preloadCellWithSurroundings(mWorld.getWorldModel().getExterior(cellIndex));
                exteriorPositions.push_back(PositionCellGrid{ pos, gridCenterToBounds(getNewGridCenter(pos)) });
            }
        }
    }

    void Scene::reportStats(unsigned int frameNumber, osg::Stats& stats) const
    {
        mPreloader->reportStats(frameNumber, stats);
    }
}
