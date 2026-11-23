#include "landmanager.hpp"

#include <atomic>
#include <exception>
#include <string>
#include <string_view>

#include <components/debug/debuglog.hpp>
#include <components/esm4/loadwrld.hpp>
#include <components/resource/imagemanager.hpp>
#include <components/resource/objectcache.hpp>
#include <components/settings/values.hpp>

#include "../mwbase/environment.hpp"
#include "../mwbase/world.hpp"
#include "../mwworld/esmstore.hpp"

namespace MWRender
{

    LandManager::LandManager(int loadFlags)
        : GenericResourceManager<ESM::ExteriorCellLocation>(nullptr, Settings::cells().mCacheExpiryDelay)
        , mLoadFlags(loadFlags)
    {
    }

    osg::ref_ptr<ESMTerrain::LandObject> LandManager::getLand(ESM::ExteriorCellLocation cellIndex)
    {
        const MWBase::World& world = *MWBase::Environment::get().getWorld();
        if (ESM::isEsm4Ext(cellIndex.mWorldspace))
        {
            const ESM4::World* worldspace = world.getStore().get<ESM4::World>().find(cellIndex.mWorldspace);
            if (!worldspace->mParent.isZeroOrUnset() && worldspace->mParentUseFlags & ESM4::World::UseFlag_Land)
                cellIndex.mWorldspace = worldspace->mParent;
        }

        if (const std::optional<osg::ref_ptr<osg::Object>> obj = mCache->getRefFromObjectCacheOrNone(cellIndex))
            return static_cast<ESMTerrain::LandObject*>(obj->get());

        osg::ref_ptr<ESMTerrain::LandObject> landObj = nullptr;

        if (ESM::isEsm4Ext(cellIndex.mWorldspace))
        {
            const ESM4::Land* land = world.getStore().get<ESM4::Land>().search(cellIndex);
            if (land != nullptr)
                landObj = new ESMTerrain::LandObject(*land, mLoadFlags);
        }
        else
        {
            const ESM::Land* land = world.getStore().get<ESM::Land>().search(cellIndex.mX, cellIndex.mY);
            if (land != nullptr)
            {
                // OT3-811: A LAND READ THAT FAILS IS NAMED AND NOT KEPT. Land::loadData re-reads the
                // record from its content file (a streamed Morrowind.esm on the web, StreamFS
                // readSync), so a read that does not arrive throws out of the reader (a size
                // mismatch on an empty stream) or loads fewer layers than the record has. Both were
                // silent: the throw unwound whoever asked (a terrain chunk, the physics heightfield),
                // and a short load was cached here, so the cell drew no land until the cache let it
                // go. Now the cell gets no land object this time (flat default, like a cell without
                // LAND), the next request reads it again, and the log says which cell and why. The
                // "[terrain]" prefix ships to /clientlog (index.html want()).
                static std::atomic<int> sReported{ 0 };
                const auto report = [&](std::string_view what) {
                    // OT3-917: and the TERRAIN CHUNK built from this missing land is not kept either.
                    // Not caching the land object alone was not enough: ChunkManager::getChunk built
                    // the chunk (and its composite map) from the flat default heights, under the sea,
                    // and cached it, so the cell stayed without land while it was in view. getChunk
                    // already skips the cache when this count moved during the build (a texture cut
                    // off mid-read, 68cc076f); a land read cut off mid-read is the same event.
                    Resource::noteTransientLoadFailure();
                    if (sReported.fetch_add(1) < 32)
                        Log(Debug::Error) << "[terrain] land " << land->mX << "," << land->mY << " from \""
                                          << land->mContext.filename << "\"@" << land->mContext.filePos
                                          << " not read: " << what;
                };
                try
                {
                    landObj = new ESMTerrain::LandObject(*land, mLoadFlags);
                }
                catch (const std::exception& e)
                {
                    report(e.what());
                    return nullptr;
                }
                const int want = land->mDataTypes & mLoadFlags;
                if (want != 0 && landObj->getData(want) == nullptr)
                {
                    report("loaded data types " + std::to_string(landObj->getData(0)->getLoadFlags()) + " of "
                        + std::to_string(want));
                    return landObj; // not cached: the next request reads it again
                }
            }
        }

        mCache->addEntryToObjectCache(cellIndex, landObj.get());
        return landObj;
    }

    void LandManager::reportStats(unsigned int frameNumber, osg::Stats* stats) const
    {
        Resource::reportStats("Land", frameNumber, mCache->getStats(), *stats);
    }

}
