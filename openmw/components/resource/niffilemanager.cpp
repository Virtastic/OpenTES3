#include "niffilemanager.hpp"

#include <iostream>
#include <iterator>

#include <osg/Object>

#include <components/debug/debuglog.hpp>
#include <components/nif/cleanup.hpp>
#include <components/nif/data.hpp>
#include <components/nif/fallflow.hpp>
#include <components/vfs/manager.hpp>

#include "objectcache.hpp"
#include "nifstats.hpp"

namespace Resource
{

    class NifFileHolder : public osg::Object
    {
    public:
        NifFileHolder(const Nif::NIFFilePtr& file)
            : mNifFile(file)
        {
        }
        NifFileHolder(const NifFileHolder& copy, const osg::CopyOp& copyop)
            : mNifFile(copy.mNifFile)
        {
        }

        NifFileHolder() = default;

        META_Object(Resource, NifFileHolder)

        Nif::NIFFilePtr mNifFile;
    };

    std::atomic_bool NifFileManager::sMeshCleanup{ false };
    std::atomic_bool NifFileManager::sMeshFixAlpha{ true };
    std::atomic_bool NifFileManager::sMeshFixCollision{ false };
    std::atomic_bool NifFileManager::sMeshFixHair{ false };
    std::atomic_bool NifFileManager::sMeshFallSpeed{ false };
    std::atomic_bool NifFileManager::sMeshMergeNodes{ true };
    std::atomic_bool NifFileManager::sMeshRepair{ true };
    std::atomic_bool NifFileManager::sMeshFoliageNormals{ false };
    std::atomic_bool NifFileManager::sMeshSmoothNormals{ false };
    std::atomic_bool NifFileManager::sMeshFaceNormals{ false };

    NifFileManager::NifFileManager(const VFS::Manager* vfs, const ToUTF8::StatelessUtf8Encoder* encoder)
        // NIF files aren't needed any more once the converted objects are cached in SceneManager / BulletShapeManager,
        // so no point in using an expiry delay.
        : ResourceManager(vfs, 0)
        , mEncoder(encoder)
    {
    }

    NifFileManager::~NifFileManager() = default;

    Nif::NIFFilePtr NifFileManager::get(VFS::Path::NormalizedView name)
    {
        osg::ref_ptr<osg::Object> obj = mCache->getRefFromObjectCache(name);
        if (obj != nullptr)
            return static_cast<NifFileHolder*>(obj.get())->mNifFile;

        auto file = std::make_shared<Nif::NIFFile>(name);
        Nif::Reader reader(*file, mEncoder);
        OPENMW_NIF_STAT_BEGIN(nifStatBegin);
        reader.parse(mVFS->get(name));
        OPENMW_NIF_STAT_END(Resource::NifStage::Parse, nifStatBegin);
        // OT3-1274: only the texture coordinates of the five waterfalls; the collision reads none.
        if (sMeshFallSpeed && name.value().find("waterfall") != std::string_view::npos
            && Nif::FallFlow::isFall(Nif::hashToHex(file->mHash)))
            for (const auto& record : file->mRecords)
                if (record && record->mRecordType == Nif::RC_NiTriShapeData)
                {
                    auto& data = static_cast<Nif::NiTriShapeData&>(*record);
                    if (!data.mUVList.empty())
                        Nif::FallFlow::quicken(data.mVertices, data.mUVList[0]);
                }
        if (sMeshCleanup)
        {
            if (const auto* fixes = getMeshFixes().find(name.value()))
            {
                const Nif::MeshFixStats fixed
                    = Nif::applyMeshFixes(*file, *fixes, sMeshFixAlpha, sMeshFixCollision, sMeshFixHair);
                if (fixed.mSkipped != 0 || (fixed.mHashMismatch && fixed.mApplied == 0))
                    Log(Debug::Warning) << "Mesh fixes " << name.value() << ": " << fixed.mApplied << " applied, "
                                        << fixed.mSkipped << " did not match"
                                        << (fixed.mHashMismatch
                                                   ? ", hash differs (file is " + Nif::hashToHex(file->mHash) + ")"
                                                   : std::string());
                else
                    Log(Debug::Verbose) << "Mesh fixes " << name.value() << ": " << fixed.mApplied << " applied";
            }
            Nif::CleanupOptions options;
            options.mCollapseNodes = sMeshMergeNodes;
            options.mRepairGeometry = sMeshRepair;
            options.mFoliageNormals = sMeshFoliageNormals;
            options.mSmoothNormals = sMeshSmoothNormals;
            options.mFaceNormals = sMeshFaceNormals;
            const Nif::CleanupStats stats = Nif::cleanupFile(*file, options);
            if (stats.total() != 0)
                Log(Debug::Verbose) << "Mesh cleanup " << name.value() << ": " << stats.mDegenerateTriangles
                                    << " degenerate triangles, " << stats.mRepeatedTriangles
                                    << " repeated triangles, " << stats.mEmptyShapes << " empty shapes, "
                                    << stats.mEmptyNodes << " empty nodes, " << stats.mRedundantProperties
                                    << " redundant properties, " << stats.mCollapsedNodes << " collapsed nodes, "
                                    << stats.mRepairedNormals << " normals, " << stats.mSliverTriangles << " slivers, "
                                    << stats.mWeldedVertices << " welded vertices, " << stats.mFoliageShapes
                                    << " foliage shapes, " << stats.mSmoothedShapes << " smoothed shapes, "
                                    << stats.mWeighedShapes << " weighed shapes";
        }
        obj = new NifFileHolder(file);
        mCache->addEntryToObjectCache(name.value(), obj);
        return file;
    }

    const Nif::MeshFixList& NifFileManager::getMeshFixes()
    {
        std::call_once(mMeshFixesOnce, [this] {
            const VFS::Path::NormalizedView path(sMeshFixesPath);
            // The word "error" is what the server looks for in the sim peer's lines (simpeer.ts).
            if (!mVFS->exists(path))
            {
                Log(Debug::Error) << "Mesh fix list " << sMeshFixesPath << " ignored, error: not in the resources";
                return;
            }
            try
            {
                Files::IStreamPtr stream = mVFS->get(path);
                const std::string text((std::istreambuf_iterator<char>(*stream)), std::istreambuf_iterator<char>());
                mMeshFixes = Nif::MeshFixList::parse(text);
                Log(Debug::Info) << "Mesh fix list: " << mMeshFixes.size() << " meshes";
            }
            catch (const std::exception& e)
            {
                Log(Debug::Error) << "Mesh fix list " << sMeshFixesPath << " ignored, error: " << e.what();
                mMeshFixes = Nif::MeshFixList();
            }
        });
        return mMeshFixes;
    }

    void NifFileManager::reportStats(unsigned int frameNumber, osg::Stats* stats) const
    {
        Resource::reportStats("Nif", frameNumber, mCache->getStats(), *stats);
    }

}
