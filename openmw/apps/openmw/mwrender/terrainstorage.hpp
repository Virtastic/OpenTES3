#ifndef MWRENDER_TERRAINSTORAGE_H
#define MWRENDER_TERRAINSTORAGE_H

#include <map>
#include <memory>
#include <mutex>
#include <vector>

#include <components/esmterrain/storage.hpp>

#include <components/resource/resourcesystem.hpp>

namespace ESM
{
    class ReadersCache;
}

namespace MWRender
{

    class LandManager;

    /// @brief Connects the ESM Store used in OpenMW with the ESMTerrain storage.
    class TerrainStorage : public ESMTerrain::Storage
    {
    public:
        TerrainStorage(Resource::ResourceSystem* resourceSystem, std::string_view normalMapPattern = {},
            std::string_view normalHeightMapPattern = {}, bool autoUseNormalMaps = false,
            std::string_view specularMapPattern = {}, bool autoUseSpecularMaps = false);
        ~TerrainStorage();

        osg::ref_ptr<const ESMTerrain::LandObject> getLand(ESM::ExteriorCellLocation cellLocation) override;
        const VFS::Path::Normalized* getLandTexture(std::uint16_t index, int plugin) override;

        const ESM4::LandTexture* getEsm4LandTexture(ESM::RefId ltexId) const override;
        const ESM4::TextureSet* getEsm4TextureSet(ESM::RefId txstId) const override;

        bool hasData(ESM::ExteriorCellLocation cellLocation) override;

        /// Get bounds of the whole terrain in cell units
        void getBounds(float& minX, float& maxX, float& minY, float& maxY, ESM::RefId worldspace) override;

        std::shared_ptr<const ESMTerrain::TreeShade::Shade> getTreeShade(
            const ESM::ExteriorCellLocation& cellLocation) override;

        LandManager* getLandManager() const;

    private:
        using Trees = std::vector<ESMTerrain::TreeShade::Tree>;
        std::shared_ptr<const Trees> getTrees(int cellX, int cellY, ESM::ReadersCache& readers);

        /// OT3-1275: read once; [Shaders] web tree shade, and only where trees cast real shadows.
        const bool mTreeShade;
        std::mutex mTreeShadeMutex; // chunks are built on several threads
        std::map<std::pair<int, int>, std::shared_ptr<const Trees>> mTrees;
        std::map<std::pair<int, int>, std::shared_ptr<const ESMTerrain::TreeShade::Shade>> mShades;

        std::unique_ptr<LandManager> mLandManager;

        Resource::ResourceSystem* mResourceSystem;
    };

}

#endif
