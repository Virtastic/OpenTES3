#include "terrainstorage.hpp"

#include <algorithm>
#include <array>
#include <cstdlib>
#include <exception>

#include <components/debug/debuglog.hpp>
#include <components/esm3/esmreader.hpp>
#include <components/esm3/loadcell.hpp>
#include <components/esm3/loadland.hpp>
#include <components/esm3/loadstat.hpp>
#include <components/esm3/readerscache.hpp>
#include <components/esm4/loadltex.hpp>
#include <components/esm4/loadtxst.hpp>
#include <components/esm4/loadwrld.hpp>
#include <components/resource/imagemanager.hpp>
#include <components/settings/values.hpp>

#include "../mwbase/environment.hpp"
#include "../mwworld/esmstore.hpp"

#include "landmanager.hpp"

namespace MWRender
{

    TerrainStorage::TerrainStorage(Resource::ResourceSystem* resourceSystem, std::string_view normalMapPattern,
        std::string_view normalHeightMapPattern, bool autoUseNormalMaps, std::string_view specularMapPattern,
        bool autoUseSpecularMaps)
        : ESMTerrain::Storage(resourceSystem->getVFS(), normalMapPattern, normalHeightMapPattern, autoUseNormalMaps,
            specularMapPattern, autoUseSpecularMaps)
        , mTreeShade(Settings::shaders().mWebTreeShade && Settings::shadows().mEnableShadows
              && Settings::shadows().mObjectShadows && std::getenv("OPENMW_HEADLESS") == nullptr)
        // E6 (MP): a headless peer needs terrain HEIGHTS (the physics heightfield and the
        // navmesh read them) but never draws, so the colour/normal/texture layers are
        // several MB of per-cell data loaded for nobody. Single-player keeps all four.
        , mLandManager(new LandManager(std::getenv("OPENMW_HEADLESS") != nullptr
                  ? ESM::Land::DATA_VHGT
                  : ESM::Land::DATA_VCLR | ESM::Land::DATA_VHGT | ESM::Land::DATA_VNML | ESM::Land::DATA_VTEX))
        , mResourceSystem(resourceSystem)
    {
        mResourceSystem->addResourceManager(mLandManager.get());
    }

    TerrainStorage::~TerrainStorage()
    {
        mResourceSystem->removeResourceManager(mLandManager.get());
    }

    bool TerrainStorage::hasData(ESM::ExteriorCellLocation cellLocation)
    {
        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();

        if (ESM::isEsm4Ext(cellLocation.mWorldspace))
        {
            const ESM4::World* worldspace = esmStore.get<ESM4::World>().find(cellLocation.mWorldspace);
            if (!worldspace->mParent.isZeroOrUnset() && worldspace->mParentUseFlags & ESM4::World::UseFlag_Land)
                cellLocation.mWorldspace = worldspace->mParent;

            return esmStore.get<ESM4::Land>().search(cellLocation) != nullptr;
        }
        else
        {
            return esmStore.get<ESM::Land>().search(cellLocation.mX, cellLocation.mY) != nullptr;
        }
    }

    static void BoundUnion(float& minX, float& maxX, float& minY, float& maxY, float x, float y)
    {
        if (x < minX)
            minX = x;
        if (x > maxX)
            maxX = x;
        if (y < minY)
            minY = y;
        if (y > maxY)
            maxY = y;
    }

    void TerrainStorage::getBounds(float& minX, float& maxX, float& minY, float& maxY, ESM::RefId worldspace)
    {
        minX = 0;
        minY = 0;
        maxX = 0;
        maxY = 0;

        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();

        if (ESM::isEsm4Ext(worldspace))
        {
            const ESM4::World* worldRec = esmStore.get<ESM4::World>().find(worldspace);
            if (!worldRec->mParent.isZeroOrUnset() && worldRec->mParentUseFlags & ESM4::World::UseFlag_Land)
                worldspace = worldRec->mParent;

            const auto& lands = esmStore.get<ESM4::Land>().getLands();
            for (const auto& [landPos, _] : lands)
            {
                if (landPos.mWorldspace == worldspace)
                {
                    BoundUnion(minX, maxX, minY, maxY, static_cast<float>(landPos.mX), static_cast<float>(landPos.mY));
                }
            }
        }
        else
        {
            MWWorld::Store<ESM::Land>::iterator it = esmStore.get<ESM::Land>().begin();
            for (; it != esmStore.get<ESM::Land>().end(); ++it)
            {
                BoundUnion(minX, maxX, minY, maxY, static_cast<float>(it->mX), static_cast<float>(it->mY));
            }
        }
        // since grid coords are at cell origin, we need to add 1 cell
        maxX += 1;
        maxY += 1;
    }

    LandManager* TerrainStorage::getLandManager() const
    {
        return mLandManager.get();
    }

    osg::ref_ptr<const ESMTerrain::LandObject> TerrainStorage::getLand(ESM::ExteriorCellLocation cellLocation)
    {
        return mLandManager->getLand(cellLocation);
    }

    std::shared_ptr<const TerrainStorage::Trees> TerrainStorage::getTrees(
        int cellX, int cellY, ESM::ReadersCache& readers)
    {
        const std::pair key{ cellX, cellY };
        {
            const std::lock_guard lock(mTreeShadeMutex);
            if (const auto found = mTrees.find(key); found != mTrees.end())
                return found->second;
        }

        // The cell's references as the game's files place them, read as objectpaging.cpp collectESM3References does.
        const MWWorld::ESMStore& store = *MWBase::Environment::get().getESMStore();
        std::map<ESM::RefNum, ESMTerrain::TreeShade::Tree> refs;
        const auto keep = [&](const ESM::CellRef& ref) {
            if (store.findStatic(ref.mRefID) != ESM::REC_STAT)
                return;
            const ESM::Static* const record = store.get<ESM::Static>().searchStatic(ref.mRefID);
            if (record == nullptr || !ESMTerrain::TreeShade::isTree(record->mModel.getOriginal()))
                return;
            constexpr float step = ESMTerrain::TreeShade::sStep;
            // The game's own limits of a scale; what a mod writes beyond them must not reach past the next cell.
            refs.insert_or_assign(ref.mRefNum,
                ESMTerrain::TreeShade::Tree{
                    ref.mPos.pos[0] / step, ref.mPos.pos[1] / step, std::clamp(ref.mScale, 0.5f, 2.f) });
        };
        if (const ESM::Cell* const cell = store.get<ESM::Cell>().searchStatic(cellX, cellY))
        {
            for (std::size_t i = 0; i < cell->mContextList.size(); ++i)
            {
                try
                {
                    const ESM::ReadersCache::BusyItem reader
                        = readers.get(static_cast<std::size_t>(cell->mContextList[i].index));
                    cell->restore(*reader, i);
                    ESM::CellRef ref;
                    ESM::MovedCellRef movedRef;
                    bool deleted = false;
                    bool moved = false;
                    while (ESM::Cell::getNextRef(
                        *reader, ref, deleted, movedRef, moved, ESM::Cell::GetNextRefMode::LoadOnlyNotMoved))
                    {
                        if (moved
                            || std::find(cell->mMovedRefs.begin(), cell->mMovedRefs.end(), ref.mRefNum)
                                != cell->mMovedRefs.end())
                            continue;
                        if (deleted)
                            refs.erase(ref.mRefNum);
                        else
                            keep(ref);
                    }
                }
                catch (const std::exception& e)
                {
                    Log(Debug::Warning) << "[terrain] trees of cell \"" << cell->getDescription() << "\" not read: "
                                        << e.what();
                }
            }
            for (const auto& [ref, deleted] : cell->mLeasedRefs)
            {
                if (deleted)
                    refs.erase(ref.mRefNum);
                else
                    keep(ref);
            }
        }

        auto trees = std::make_shared<Trees>();
        for (const auto& [_, tree] : refs)
            trees->push_back(tree);
        // Kept after a failed read too: all cells around must see the same trees, or a border would show.
        const std::lock_guard lock(mTreeShadeMutex);
        return mTrees.try_emplace(key, std::move(trees)).first->second;
    }

    std::shared_ptr<const ESMTerrain::TreeShade::Shade> TerrainStorage::getTreeShade(
        const ESM::ExteriorCellLocation& cellLocation)
    {
        namespace TreeShade = ESMTerrain::TreeShade;
        if (!mTreeShade || ESM::isEsm4Ext(cellLocation.mWorldspace))
            return nullptr;
        const std::pair key{ cellLocation.mX, cellLocation.mY };
        {
            const std::lock_guard lock(mTreeShadeMutex);
            if (const auto found = mShades.find(key); found != mShades.end())
                return found->second;
        }

        const unsigned failures = Resource::transientLoadFailures();
        std::array<osg::ref_ptr<const ESMTerrain::LandObject>, 9> lands;
        Trees trees;
        ESM::ReadersCache readers; // one for the nine cells: the content files are opened once, not nine times
        for (int dy = -1; dy <= 1; ++dy)
            for (int dx = -1; dx <= 1; ++dx)
            {
                const int x = cellLocation.mX + dx;
                const int y = cellLocation.mY + dy;
                lands[static_cast<std::size_t>((dy + 1) * 3 + dx + 1)]
                    = getLand(ESM::ExteriorCellLocation(x, y, cellLocation.mWorldspace));
                const std::shared_ptr<const Trees> cellTrees = getTrees(x, y, readers);
                trees.insert(trees.end(), cellTrees->begin(), cellTrees->end());
            }

        const int west = (cellLocation.mX - 1) * TreeShade::sSteps;
        const int south = (cellLocation.mY - 1) * TreeShade::sSteps;
        const auto paintAt = [&](int x, int y) -> TreeShade::Paint {
            x -= west;
            y -= south;
            if (x < 0 || y < 0 || x >= 3 * TreeShade::sSteps || y >= 3 * TreeShade::sSteps)
                return {};
            const ESMTerrain::LandObject* const land
                = lands[static_cast<std::size_t>(y / TreeShade::sSteps * 3 + x / TreeShade::sSteps)].get();
            const ESM::LandData* const heights = land != nullptr ? land->getData(ESM::Land::DATA_VHGT) : nullptr;
            if (heights == nullptr)
                return {};
            const std::size_t vertex = static_cast<std::size_t>(
                y % TreeShade::sSteps * ESM::Land::LAND_SIZE + x % TreeShade::sSteps);
            TreeShade::Paint paint{ 1.f, heights->getHeights()[vertex] > 0.f };
            if (const ESM::LandData* const data = land->getData(ESM::Land::DATA_VCLR))
            {
                const auto& colours = data->getColors();
                paint.mLuma = TreeShade::luma(colours[vertex * 3], colours[vertex * 3 + 1], colours[vertex * 3 + 2]);
            }
            return paint;
        };
        auto shade = std::make_shared<const TreeShade::Shade>(
            TreeShade::build(cellLocation.mX, cellLocation.mY, trees, paintAt));
        if (Resource::transientLoadFailures() != failures)
            return shade; // land cut off mid-read (landmanager.cpp): the chunk is not kept either

        const std::lock_guard lock(mTreeShadeMutex);
        if (mShades.size() >= 256) // 4 KB each; the near cells are few and quickly made again
            mShades.clear();
        return mShades.try_emplace(key, std::move(shade)).first->second;
    }

    const VFS::Path::Normalized* TerrainStorage::getLandTexture(std::uint16_t index, int plugin)
    {
        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();
        if (const ESM::Path* const path = esmStore.get<ESM::LandTexture>().search(index, plugin))
            return &path->getNormalized();
        return nullptr;
    }

    const ESM4::LandTexture* TerrainStorage::getEsm4LandTexture(ESM::RefId ltexId) const
    {
        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();
        return esmStore.get<ESM4::LandTexture>().search(ltexId);
    }

    const ESM4::TextureSet* TerrainStorage::getEsm4TextureSet(ESM::RefId txstId) const
    {
        const MWWorld::ESMStore& esmStore = *MWBase::Environment::get().getESMStore();
        return esmStore.get<ESM4::TextureSet>().search(txstId);
    }
}
