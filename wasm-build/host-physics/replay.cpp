// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// REPLAY OF THE REAL PHYSICS ON REAL RETAIL CELLS, on the host, with no game and no container (OT3-2212).
// The engine's own mwphysics/*.cpp, its NIF collision builder and its ESM/BSA readers are linked against
// native Bullet (double precision, as shipped). Only the world around them is a stand-in (World, Class, Lua).
//   replay <Data Files> <settings-default.cfg> <scene> [npcs] [players] [frames] [trace file|-] [looks]
// It walks, runs, jumps, falls, swims, flies, opens doors, shoots and looks, all from fixed seeds, writes every
// body's position in every frame to the trace file, and prints what each part of a step cost. Two builds of
// mwphysics are compared by `compare` below: the trace format is the same whatever the build.
//   replay compare <a> <b>     prints the largest distance between the two and where it is
#include "world_fake.hpp" // mwbase/world.hpp with its pure virtuals opened (Makefile)

#include <algorithm>
#include <bit>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <memory>
#include <random>
#include <set>
#include <sys/mman.h>
#include <time.h>

#include <osg/Group>
#include <osg/Stats>
#include <osg/Timer>

#include <components/debug/debuglog.hpp>
#include <components/esm3/cellref.hpp>
#include <components/esm3/esmreader.hpp>
#include <components/esm3/loadacti.hpp>
#include <components/esm3/loadcell.hpp>
#include <components/esm3/loadcont.hpp>
#include <components/esm3/loaddoor.hpp>
#include <components/esm3/loadgmst.hpp>
#include <components/esm3/loadland.hpp>
#include <components/esm3/loadnpc.hpp>
#include <components/esm3/loadstat.hpp>
#include <components/esm3/readerscache.hpp>
#include <components/esmloader/esmdata.hpp>
#include <components/esmloader/lessbyid.hpp>
#include <components/esmloader/load.hpp>
#include <components/files/collections.hpp>
#include <components/misc/convert.hpp>
#include <components/misc/resourcehelpers.hpp>
#include <components/resource/bulletshapemanager.hpp>
#include <components/resource/niffilemanager.hpp>
#include <components/resource/resourcesystem.hpp>
#include <components/settings/parser.hpp>
#include <components/settings/values.hpp>
#include <components/toutf8/toutf8.hpp>
#include <components/vfs/manager.hpp>
#include <components/vfs/registerarchives.hpp>

#include "apps/openmw/mwbase/environment.hpp"
#include "apps/openmw/mwmechanics/creaturestats.hpp"
#include "apps/openmw/mwmechanics/movement.hpp"
#include "apps/openmw/mwmp/phases.hpp"
#include "apps/openmw/mwmp/puppets.hpp"
#include "apps/openmw/mwphysics/actor.hpp"
#include "apps/openmw/mwphysics/collisiontype.hpp"
#include "apps/openmw/mwphysics/object.hpp"
#include "apps/openmw/mwphysics/physicssystem.hpp"
#include "apps/openmw/mwphysics/projectile.hpp"
#include "apps/openmw/mwphysics/raycasting.hpp"
#include "apps/openmw/mwworld/cell.hpp"
#include "apps/openmw/mwworld/cellstore.hpp"
#include "apps/openmw/mwworld/class.hpp"
#include "apps/openmw/mwworld/esmstore.hpp"
#include "apps/openmw/mwworld/livecellref.hpp"
#include "apps/openmw/mwworld/player.hpp"
#include "apps/openmw/mwworld/ptr.hpp"
#include "apps/openmw/mwworld/worldmodel.hpp"

namespace
{
    const VFS::Manager* gVfs = nullptr;
    Resource::NifFileManager* gNifs = nullptr;
    MWWorld::Ptr gPlayer;
    std::set<const MWWorld::LiveCellRefBase*> gFlying;
    bool gStorm = false;
}

// The parts of ResourceSystem the physics asks for, without a scene manager behind them.
namespace Resource
{
    const VFS::Manager* ResourceSystem::getVFS() const { return gVfs; }
    SceneManager* ResourceSystem::getSceneManager() { return nullptr; }
    NifFileManager* ResourceSystem::getNifFileManager() { return gNifs; }
    void ResourceSystem::addResourceManager(BaseResourceManager*) {}
    void ResourceSystem::removeResourceManager(BaseResourceManager*) {}
}

// Scripts and the reference registry are asked in passing and have no say in where a body ends up.
namespace MWScript
{
    Locals::Locals()
        : mInitialised(false)
    {
    }
}
namespace MWWorld
{
    void WorldModel::registerPtr(const Ptr&) {}
    void WorldModel::deregisterLiveCellRef(LiveCellRefBase&) noexcept {}
    void Player::setJumping(bool) {}
}

namespace
{
    void place(const MWWorld::Ptr& ptr, const osg::Vec3f& pos)
    {
        ESM::Position p = ptr.getRefData().getPosition();
        for (int i = 0; i < 3; ++i)
            p.pos[i] = pos[i];
        ptr.getRefData().setPosition(p);
    }

    struct FakeWorld final : MWBase::World
    {
        alignas(16) char mNobody[4096]{};
        MWWorld::Player& getPlayer() override { return reinterpret_cast<MWWorld::Player&>(mNobody); }
        MWWorld::Ptr getPlayerPtr() override { return gPlayer; }
        MWWorld::ConstPtr getPlayerConstPtr() const override { return gPlayer; }
        bool isFlying(const MWWorld::Ptr& ptr) const override { return gFlying.count(ptr.mRef) != 0; }
        bool isInStorm() const override { return gStorm; }
        osg::Vec3f getStormDirection() const override { return { 0, 1, 0 }; }
        bool getGodModeState() const override { return true; }
        MWWorld::Ptr moveObject(const MWWorld::Ptr& ptr, const osg::Vec3f& pos, bool, bool) override
        {
            place(ptr, pos);
            return ptr;
        }
        MWWorld::Ptr moveObjectBy(const MWWorld::Ptr& ptr, const osg::Vec3f& by, bool) override
        {
            place(ptr, ptr.getRefData().getPosition().asVec3() + by);
            return ptr;
        }
    };

    struct FakeClass final : MWWorld::Class
    {
        const bool mActor;
        std::map<const MWWorld::LiveCellRefBase*, std::unique_ptr<MWMechanics::CreatureStats>> mutable mStats;
        std::map<const MWWorld::LiveCellRefBase*, MWMechanics::Movement> mutable mMovement;

        FakeClass(unsigned type, bool actor)
            : Class(type)
            , mActor(actor)
        {
            registerClass(*this);
        }
        std::string_view getName(const MWWorld::ConstPtr&) const override { return "body"; }
        bool isActor() const override { return mActor; }
        bool isNpc() const override { return mActor; }
        bool isBipedal(const MWWorld::ConstPtr&) const override { return mActor; }
        bool canFly(const MWWorld::ConstPtr&) const override { return false; }
        bool canSwim(const MWWorld::ConstPtr&) const override { return mActor; }
        bool canWalk(const MWWorld::ConstPtr&) const override { return mActor; }
        bool useAnim() const override { return !mActor; }
        void adjustScale(const MWWorld::ConstPtr&, osg::Vec3f&, bool) const override {}
        float getNormalizedEncumbrance(const MWWorld::Ptr&) const override { return 0.f; }
        void skillUsageSucceeded(const MWWorld::Ptr&, ESM::RefId, int, float) const override {}
        MWMechanics::CreatureStats& getCreatureStats(const MWWorld::Ptr& ptr) const override
        {
            auto& s = mStats[ptr.mRef];
            if (!s)
                s = std::make_unique<MWMechanics::CreatureStats>();
            return *s;
        }
        MWMechanics::Movement& getMovementSettings(const MWWorld::Ptr& ptr) const override { return mMovement[ptr.mRef]; }
    };

    // The engine keys its bodies by address in hash maps, so the order they are solved in depends on where
    // they were allocated. A fixed arena gives every build the same addresses and so the same order.
    struct Arena
    {
        char* mAt;
        Arena()
        {
            void* p = mmap(reinterpret_cast<void*>(0x200000000000ull), 1ull << 28, PROT_READ | PROT_WRITE,
                MAP_PRIVATE | MAP_ANONYMOUS | MAP_FIXED_NOREPLACE | MAP_NORESERVE, -1, 0);
            if (p == MAP_FAILED)
                throw std::runtime_error("arena");
            mAt = static_cast<char*>(p);
        }
        template <class T, class... A>
        T* make(A&&... a)
        {
            T* t = new (mAt) T(std::forward<A>(a)...);
            mAt += (sizeof(T) + 63) & ~std::size_t{ 63 };
            return t;
        }
    };

    struct Scene
    {
        const char* mName;
        std::vector<std::pair<int, int>> mCells;
        std::vector<const char*> mRooms;
    };
    std::vector<std::pair<int, int>> grid(int x, int y)
    {
        std::vector<std::pair<int, int>> r;
        for (int dx = -1; dx <= 1; ++dx)
            for (int dy = -1; dy <= 1; ++dy)
                r.emplace_back(x + dx, y + dy);
        return r;
    }
    const std::vector<Scene>& scenes()
    {
        static const std::vector<Scene> all{
            { "balmora", grid(-3, -2), {} },
            { "seydaneen", grid(-2, -9), {} }, // a coast: swimming and the water walkers
            { "vivec", grid(4, -11), {} }, // ramps, bridges and stairs over water
            { "ghostgate", grid(2, 5), {} }, // steep slopes
            { "rooms", {},
                { "Balmora, Guild of Fighters", "Vivec, Guild of Fighters", "Ald-ruhn, Guild of Fighters",
                    "Akulakhan's Chamber", "Vivec, Arena Pit", "Balmora, Council Club" } }, // held at once, one Bullet world
        };
        return all;
    }

    struct Body
    {
        MWWorld::Ptr mPtr;
        osg::Vec3f mHome;
        bool mPlayer = false;
        bool mFly = false;
        int mTurnAt = 0;
        float mSpeed = 0;
    };
    struct Door
    {
        MWWorld::Ptr mPtr;
        ESM::Position mShut;
        int mPhase;
    };
    struct Shot
    {
        int mId;
        int mUntil;
    };

    // One frame's record: 'F' + number of floats; floats are written as they are.
    struct Trace
    {
        std::ofstream mOut;
        std::vector<float> mRow;
        std::uint64_t mHash = 1469598103934665603ull;
        void put(float v)
        {
            mRow.push_back(v);
            std::uint32_t b = std::bit_cast<std::uint32_t>(v);
            for (int i = 0; i < 4; ++i, b >>= 8)
                mHash = (mHash ^ (b & 255)) * 1099511628211ull;
        }
        void put(const osg::Vec3f& v)
        {
            for (int i = 0; i < 3; ++i)
                put(v[i]);
        }
        void end()
        {
            const std::uint32_t n = mRow.size();
            if (mOut.is_open())
            {
                mOut.write(reinterpret_cast<const char*>(&n), 4);
                mOut.write(reinterpret_cast<const char*>(mRow.data()), n * 4);
            }
            mRow.clear();
        }
    };

    int compare(const char* a, const char* b)
    {
        std::ifstream fa(a, std::ios::binary), fb(b, std::ios::binary);
        std::uint32_t na, nb;
        long frame = 0, values = 0, differ = 0;
        double worst = 0;
        long worstFrame = -1;
        while (fa.read(reinterpret_cast<char*>(&na), 4))
        {
            if (!fb.read(reinterpret_cast<char*>(&nb), 4) || na != nb)
                return std::printf("frame %ld: not the same number of values\n", frame), 1;
            std::vector<float> ra(na), rb(nb);
            fa.read(reinterpret_cast<char*>(ra.data()), na * 4);
            fb.read(reinterpret_cast<char*>(rb.data()), nb * 4);
            for (std::uint32_t i = 0; i < na; ++i)
            {
                ++values;
                if (std::memcmp(&ra[i], &rb[i], 4) == 0)
                    continue;
                ++differ;
                const double d = std::abs(double(ra[i]) - rb[i]);
                if (!(d <= worst))
                    worst = d, worstFrame = frame;
            }
            ++frame;
        }
        if (fb.peek() != EOF || frame == 0)
            return std::printf("the second trace is longer, or both are empty\n"), 1;
        std::printf("%ld frames, %ld values, %ld differ, largest difference %g units (frame %ld)\n", frame, values,
            differ, worst, worstFrame);
        return differ == 0 ? 0 : 1;
    }
}

// An optional sampler (prof.cpp, not in the repo) linked in by hand.
__attribute__((weak)) void profStart();
__attribute__((weak)) void profStop();

int main(int argc, char** argv)
{
    if (argc == 4 && !std::strcmp(argv[1], "compare"))
        return compare(argv[2], argv[3]);
    if (argc < 4)
        return std::fprintf(stderr, "see the head of replay.cpp\n"), 2;
    const std::filesystem::path data = argv[1];
    const std::string sceneName = argv[3];
    const int npcs = argc > 4 ? std::atoi(argv[4]) : 20;
    const int players = argc > 5 ? std::atoi(argv[5]) : 20;
    const int frames = argc > 6 ? std::atoi(argv[6]) : 1200;
    const char* tracePath = argc > 7 && std::strcmp(argv[7], "-") ? argv[7] : "";
    // How many others each body looks at in a frame: 8 is a brawl, 0 a calm street.
    const int looks = argc > 8 ? std::atoi(argv[8]) : 8;
    const Scene* scene = nullptr;
    for (const Scene& s : scenes())
        if (sceneName == s.mName)
            scene = &s;
    if (!scene)
        return std::fprintf(stderr, "no scene %s\n", sceneName.c_str()), 2;

    // Rooms are kept apart on the sim peer only (OT3-874), and the engine asks its environment once.
    // Any scene can be played as the peer by setting both from outside.
    if (!scene->mRooms.empty())
    {
        setenv("OPENMW_MP_URL", "replay", 0);
        setenv("OPENMW_MP_SYSTEM", "1", 0);
    }

    Log::sMinDebugLevel = Debug::Error;
    Settings::SettingsFileParser parser;
    parser.loadSettingsFile(argv[2], Settings::Manager::mDefaultSettings, false, false);
    Settings::StaticValues::initDefaults();
    Settings::Manager::mUserSettings = Settings::Manager::mDefaultSettings;
    Settings::StaticValues::init();
    Settings::physics().mAsyncNumThreads.set(0);
    Resource::NifFileManager::setMeshCleanup(Settings::models().mMeshCleanup);

    ToUTF8::Utf8Encoder encoder(ToUTF8::calculateEncoding("win1252"));
    const Files::Collections files(Files::PathContainer{ data });
    VFS::Manager vfs;
    VFS::registerArchives(&vfs, files, { "Morrowind.bsa" }, false, &encoder.getStatelessEncoder());
    gVfs = &vfs;
    Resource::NifFileManager nifs(&vfs, &encoder.getStatelessEncoder());
    gNifs = &nifs;
    ESM::ReadersCache readers;
    EsmLoader::Query q;
    q.mLoadActivators = q.mLoadCells = q.mLoadContainers = q.mLoadDoors = q.mLoadGameSettings = q.mLoadLands
        = q.mLoadStatics = true;
    const EsmLoader::EsmData esm = EsmLoader::loadEsmData(q, { "Morrowind.esm" }, files, readers, &encoder);

    MWBase::Environment env;
    MWWorld::ESMStore store;
    for (const ESM::GameSetting& g : esm.mGameSettings)
        store.insertStatic(g);
    env.setESMStore(store);
    FakeWorld world;
    env.setWorld(world);
    FakeClass actorClass(ESM::NPC::sRecordId, true), doorClass(ESM::Door::sRecordId, false),
        statClass(ESM::Static::sRecordId, false), actiClass(ESM::Activator::sRecordId, false),
        contClass(ESM::Container::sRecordId, false);

    alignas(16) static char resources[4096];
    MWPhysics::PhysicsSystem physics(reinterpret_cast<Resource::ResourceSystem*>(resources), new osg::Group);

    Arena arena;
    std::vector<std::unique_ptr<MWWorld::CellStore>> cells;
    std::vector<osg::Vec3f> spawns; // where doors lead to: real places to stand
    std::vector<MWWorld::CellStore*> spawnCells;
    std::vector<Door> doors;
    std::size_t solids = 0;
    const auto wanted = [&](const ESM::Cell& c) {
        if (c.isExterior())
            return std::find(scene->mCells.begin(), scene->mCells.end(), std::pair{ c.getGridX(), c.getGridY() })
                != scene->mCells.end();
        return std::any_of(scene->mRooms.begin(), scene->mRooms.end(), [&](const char* n) { return c.mName == n; });
    };
    std::map<std::pair<int, int>, MWWorld::CellStore*> outside;
    std::map<std::string, MWWorld::CellStore*> inside;
    const auto forRefs = [&](const ESM::Cell& cell, auto&& f) {
        for (std::size_t i = 0; i < cell.mContextList.size(); ++i)
        {
            const ESM::ReadersCache::BusyItem reader = readers.get(static_cast<std::size_t>(cell.mContextList[i].index));
            cell.restore(*reader, static_cast<int>(i));
            ESM::CellRef ref;
            bool deleted = false;
            while (ESM::Cell::getNextRef(*reader, ref, deleted))
                if (!deleted)
                    f(ref);
        }
    };
    std::vector<std::pair<const MWWorld::CellStore*, float>> wet;
    for (const ESM::Cell& cell : esm.mCells)
    {
        if (!wanted(cell))
            continue;
        cells.push_back(std::make_unique<MWWorld::CellStore>(MWWorld::Cell(cell), store, readers));
        MWWorld::CellStore* cs = cells.back().get();
        if (cell.isExterior())
            outside[{ cell.getGridX(), cell.getGridY() }] = cs;
        else
        {
            inside[cell.mName] = cs;
            if (cs->getCell()->hasWater())
                wet.emplace_back(cs, cs->getWaterLevel());
        }
        forRefs(cell, [&](const ESM::CellRef& ref) {
            const auto it
                = std::lower_bound(esm.mRefIdTypes.begin(), esm.mRefIdTypes.end(), ref.mRefID, EsmLoader::LessById{});
            if (it == esm.mRefIdTypes.end() || it->mId != ref.mRefID || Misc::ResourceHelpers::isHiddenMarker(ref.mRefID))
                return;
            const VFS::Path::Normalized model(EsmLoader::getModel(esm, ref.mRefID, it->mType));
            if (model.empty())
                return;
            MWWorld::LiveCellRefBase* live = nullptr;
            if (it->mType == ESM::REC_DOOR)
                live = arena.make<MWWorld::LiveCellRef<ESM::Door>>(ref);
            else if (it->mType == ESM::REC_STAT)
                live = arena.make<MWWorld::LiveCellRef<ESM::Static>>(ref);
            else if (it->mType == ESM::REC_ACTI)
                live = arena.make<MWWorld::LiveCellRef<ESM::Activator>>(ref);
            else if (it->mType == ESM::REC_CONT)
                live = arena.make<MWWorld::LiveCellRef<ESM::Container>>(ref);
            else
                return;
            const MWWorld::Ptr ptr(live, cs);
            constexpr VFS::Path::NormalizedView prefix("meshes");
            const bool door = it->mType == ESM::REC_DOOR;
            try
            {
                physics.addObject(ptr, prefix / model, Misc::Convert::makeOsgQuat(ref.mPos),
                    door ? MWPhysics::CollisionType_Door : MWPhysics::CollisionType_World);
            }
            catch (const std::exception&)
            {
                return;
            }
            if (physics.getObject(ptr) == nullptr)
                return;
            ++solids;
            if (door)
                doors.push_back({ ptr, ref.mPos, static_cast<int>(doors.size() * 37) });
        });
    }
    std::vector<std::vector<float>> heights;
    for (const ESM::Land& land : esm.mLands)
        if (outside.count({ land.mX, land.mY }))
            if (const ESM::LandRecordData* d = land.getLandData(ESM::Land::DATA_VHGT))
            {
                heights.emplace_back(d->mHeights.begin(), d->mHeights.end());
                physics.addHeightField(heights.back().data(), land.mX, land.mY, ESM::Land::REAL_SIZE,
                    ESM::Land::LAND_SIZE, d->mMinHeight, d->mMaxHeight, nullptr);
            }
    if (!outside.empty())
        physics.enableWater(-1.f);
    physics.setRoomWater(wet);
    for (const ESM::Cell& cell : esm.mCells)
        forRefs(cell, [&](const ESM::CellRef& ref) {
            if (!ref.mTeleport)
                return;
            const osg::Vec3f at = ref.mDoorDest.asVec3();
            if (ref.mDestCell.empty())
            {
                const auto it = outside.find({ static_cast<int>(std::floor(at.x() / 8192)), static_cast<int>(std::floor(at.y() / 8192)) });
                if (it != outside.end())
                    spawns.push_back(at), spawnCells.push_back(it->second);
            }
            else if (const auto it = inside.find(ref.mDestCell); it != inside.end())
                spawns.push_back(at), spawnCells.push_back(it->second);
        });
    if (spawns.empty() || solids == 0)
        return std::fprintf(stderr, "nothing loaded\n"), 1;

    std::mt19937 rng(20261222);
    const auto rnd = [&](float a, float b) { return a + (b - a) * (rng() / 4294967296.f); };
    std::vector<Body> bodies;
    static ESM::NPC npcBase;
    npcBase.blank();
    std::map<const MWWorld::CellStore*, int> crowd;
    for (int i = 0; i < npcs + players; ++i)
    {
        // Everybody within a few steps of a handful of doors: a town with a crowd in it.
        const std::size_t s = (i * 7) % std::min<std::size_t>(spawns.size(), 24);
        ESM::CellRef ref = ESM::makeBlankCellRef();
        ref.mRefNum = ESM::RefNum{ static_cast<unsigned>(i + 1), -1 };
        ref.mPos.pos[0] = spawns[s].x() + rnd(-90, 90);
        ref.mPos.pos[1] = spawns[s].y() + rnd(-90, 90);
        ref.mPos.pos[2] = spawns[s].z() + 20;
        ref.mPos.rot[0] = ref.mPos.rot[1] = 0;
        ref.mPos.rot[2] = rnd(-3.14f, 3.14f);
        auto* live = arena.make<MWWorld::LiveCellRef<ESM::NPC>>(ref, &npcBase);
        Body b;
        b.mPtr = MWWorld::Ptr(live, spawnCells[s]);
        b.mPlayer = i >= npcs;
        b.mFly = i % 17 == 16;
        if (b.mPlayer)
            MWMP::setAvatar(ref.mRefNum, true);
        if (i == npcs + players - 1)
            gPlayer = b.mPtr;
        if (i % 9 == 8) // some live in another quest world
            MWMP::setRefPhases(ref.mRefNum, { i % 2 ? "a" : "b" });
        if (i % 13 == 12) // water walkers
            actorClass.getCreatureStats(b.mPtr).getMagicEffects().add(
                MWMechanics::EffectKey(ESM::MagicEffect::WaterWalking), MWMechanics::EffectParam(1.f));
        if (i % 11 == 10)
            actorClass.getCreatureStats(b.mPtr).getMagicEffects().add(
                MWMechanics::EffectKey(ESM::MagicEffect::SlowFall), MWMechanics::EffectParam(60.f));
        constexpr VFS::Path::NormalizedView mesh("meshes/base_anim.nif");
        physics.addActor(b.mPtr, mesh);
        MWPhysics::Actor* body = physics.getActor(b.mPtr);
        if (body == nullptr)
            return std::fprintf(stderr, "no body\n"), 1;
        body->setActive(true);
        const osg::Vec3f ground = physics.traceDown(b.mPtr, b.mPtr.getRefData().getPosition().asVec3(), 500);
        place(b.mPtr, ground);
        physics.updatePosition(b.mPtr);
        b.mHome = ground;
        if (b.mFly)
            gFlying.insert(live);
        bodies.push_back(b);
    }
    MWMP::setPlayerCollision(false);

    Trace trace;
    if (*tracePath)
        trace.mOut.open(tracePath, std::ios::binary);
    osg::ref_ptr<osg::Stats> stats = new osg::Stats("bench");
    // This thread's own time, not the clock on the wall: the machine is shared.
    const auto now = [] {
        timespec t;
        clock_gettime(CLOCK_THREAD_CPUTIME_ID, &t);
        return t.tv_sec * 1e3 + t.tv_nsec * 1e-6;
    };
    std::vector<double> stepMs;
    double msStep = 0, msMove = 0, msLos = 0, msDoors = 0, msRays = 0, msShots = 0;
    long los = 0, seen = 0, rays = 0, stuckFrames = 0, falls = 0, shotsHit = 0, doorTouches = 0, moved = 0, swims = 0, stood = 0;
    std::vector<Shot> shots;
    const auto since = [&](double t) { return now() - t; };

    if (profStart)
        profStart();
    for (int f = 0; f < frames; ++f)
    {
        for (std::size_t i = 0; i < bodies.size(); ++i)
        {
            Body& b = bodies[i];
            ESM::Position p = b.mPtr.getRefData().getPosition();
            if (f >= b.mTurnAt)
            {
                b.mTurnAt = f + static_cast<int>(rnd(20, 150));
                p.rot[2] = rnd(-3.14159f, 3.14159f);
                p.rot[0] = b.mFly ? rnd(-0.5f, 0.5f) : 0;
                const float kind = rnd(0, 1);
                b.mSpeed = b.mPlayer ? (kind < 0.15f ? 0.f : rnd(180, 420)) : (kind < 0.35f ? 0.f : rnd(70, 200));
                // Far from home: turn back, so the crowd stays a crowd.
                const osg::Vec3f home = b.mHome - p.asVec3();
                if (home.length() > 1200)
                    p.rot[2] = std::atan2(home.x(), home.y());
                b.mPtr.getRefData().setPosition(p);
            }
            const float jump = rnd(0, 1) < 0.004f && b.mSpeed > 0 ? 350.f : 0.f;
            physics.queueObjectMovement(b.mPtr, osg::Vec3f(b.mSpeed * ((f / 60 + i) % 5 == 0 ? 0.6f : 0.f), b.mSpeed, jump));
            if ((f + i * 31) % 900 == 899) // dropped from a height: a fall, landing wherever it lands
            {
                ++falls;
                place(b.mPtr, b.mHome + osg::Vec3f(rnd(-200, 200), rnd(-200, 200), scene->mRooms.empty() ? rnd(200, 900) : 40));
                physics.updatePosition(b.mPtr);
            }
        }

        double t = now();
        for (Door& d : doors)
        {
            const int at = (f + d.mPhase) % 400;
            if (at >= 120)
                continue;
            ESM::Position p = d.mShut;
            p.rot[2] += 1.57f * (at < 60 ? at : 120 - at) / 60.f;
            physics.updateRotation(d.mPtr, Misc::Convert::makeOsgQuat(p));
            if (at % 4 == 0)
            {
                std::vector<MWWorld::Ptr> touched;
                physics.getActorsCollidingWith(d.mPtr, touched);
                doorTouches += touched.size();
                float sum = 0;
                for (const auto& x : touched)
                    sum += x.getCellRef().getRefNum().mIndex;
                trace.put(sum);
            }
        }
        msDoors += since(t);

        t = now();
        if (f % 6 == 0)
        {
            const Body& b = bodies[rng() % bodies.size()];
            const osg::Vec3f eye = b.mPtr.getRefData().getPosition().asVec3() + osg::Vec3f(0, 0, 110);
            const int id = physics.addProjectile(f % 18 == 0 ? MWWorld::Ptr() : b.mPtr, eye,
                VFS::Path::NormalizedView("meshes/w/w_arrow01.nif"), false);
            MWPhysics::Projectile* shot = physics.getProjectile(id);
            const float yaw = rnd(-3.14f, 3.14f);
            shot->setVelocity(osg::Vec3f(std::sin(yaw), std::cos(yaw), rnd(-0.3f, 0.2f)) * rnd(1000, 3500));
            if (f % 24 == 0)
                shot->setPassedBy({ bodies[rng() % bodies.size()].mPtr, bodies[rng() % bodies.size()].mPtr });
            if (f % 30 == 0)
                shot->setValidTargets({ bodies[rng() % bodies.size()].mPtr, bodies[rng() % bodies.size()].mPtr });
            shots.push_back({ id, f + 180 });
        }
        msShots += since(t);

        t = now();
        physics.stepSimulation(physics.mPhysicsDt, false, f, f, *stats);
        const double ms = since(t);
        stepMs.push_back(ms);
        msStep += ms;
        t = now();
        physics.moveActors();
        msMove += since(t);

        t = now();
        for (std::size_t i = 0; i < bodies.size(); ++i) // what a fight or a guard asks
            for (std::size_t k = 1; k <= static_cast<std::size_t>(looks); ++k)
            {
                const Body& other = bodies[(i + k * (1 + f / 240)) % bodies.size()];
                if (&other == &bodies[i])
                    continue;
                const bool see = physics.getLineOfSight(bodies[i].mPtr, other.mPtr);
                ++los;
                seen += see;
                trace.put(see ? 1.f : 0.f);
            }
        msLos += since(t);

        t = now();
        for (std::size_t i = f % 4; i < bodies.size(); i += 4) // the rays of walkers, spells and arrows
        {
            const osg::Vec3f from = bodies[i].mPtr.getRefData().getPosition().asVec3() + osg::Vec3f(0, 0, 60);
            const float yaw = bodies[i].mPtr.getRefData().getPosition().rot[2];
            const osg::Vec3f to = from + osg::Vec3f(std::sin(yaw), std::cos(yaw), -0.1f) * 700;
            std::vector<MWWorld::Ptr> targets;
            if (i % 3 == 0)
                targets = { bodies[(i + 1) % bodies.size()].mPtr, bodies[(i + 2) % bodies.size()].mPtr };
            const MWPhysics::RayCastingResult r = physics.castRay(from, to, { bodies[i].mPtr }, targets,
                MWPhysics::CollisionType_World | MWPhysics::CollisionType_Door | MWPhysics::CollisionType_Actor
                    | MWPhysics::CollisionType_HeightMap);
            ++rays;
            trace.put(r.mHit ? r.mHitPos : osg::Vec3f());
        }
        msRays += since(t);

        for (const Body& b : bodies)
        {
            const MWPhysics::Actor* a = physics.getActor(b.mPtr);
            trace.put(a->getPosition());
            trace.put(a->getInertialForce());
            const MWWorld::Ptr on = a->getStandingOnPtr();
            trace.put(float(a->getOnGround()) + 2 * a->getOnSlope() + 4 * a->isWalkingOnWater()
                + 8 * std::min(a->getStuckFrames(), 100u));
            trace.put(on.isEmpty() ? 0.f : float(on.getCellRef().getRefNum().mIndex));
            stuckFrames += a->getStuckFrames() > 0;
            stood += a->getOnGround();
            swims += a->getPosition().z() < -60 && !outside.empty();
            moved += (a->getPosition() - a->getPreviousPosition()).length2() > 0.01f;
        }
        for (std::size_t i = 0; i < shots.size();)
        {
            MWPhysics::Projectile* shot = physics.getProjectile(shots[i].mId);
            trace.put(shot->getPosition());
            if (!shot->isActive())
            {
                ++shotsHit;
                const MWWorld::Ptr target = shot->getTarget();
                trace.put(target.isEmpty() ? -1.f : float(target.getCellRef().getRefNum().mIndex));
            }
            if (!shot->isActive() || f >= shots[i].mUntil)
            {
                physics.removeProjectile(shots[i].mId);
                shots.erase(shots.begin() + i);
            }
            else
                ++i;
        }
        trace.end();
    }

    if (profStop)
        profStop();
    std::sort(stepMs.begin(), stepMs.end());
    const double n = frames;
    std::printf("%-10s npcs %3d players %3d looks %d solids %zu doors %zu | ms/frame step %.3f (p50 %.3f p95 %.3f) los %.3f "
                "rays %.3f doors %.3f shots %.3f move %.3f | hash %016llx\n",
        scene->mName, npcs, players, looks, solids, doors.size(), msStep / n, stepMs[stepMs.size() / 2],
        stepMs[stepMs.size() * 95 / 100], msLos / n, msRays / n, msDoors / n, msShots / n, msMove / n,
        static_cast<unsigned long long>(trace.mHash));
    std::printf("  covered: %ld moves, %ld body frames on ground, %ld in water, %ld stuck, %ld falls, %ld of %d shots met something, "
                "%ld door touches, %ld of %ld looks saw, %ld rays\n",
        moved, stood, swims, stuckFrames, falls, shotsHit, (frames + 5) / 6, doorTouches, seen, los, rays);
    std::fflush(stdout);
    std::_Exit(0); // the stand-in world has nothing worth taking down in order
}
