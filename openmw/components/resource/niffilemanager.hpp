#ifndef OPENMW_COMPONENTS_RESOURCE_NIFFILEMANAGER_H
#define OPENMW_COMPONENTS_RESOURCE_NIFFILEMANAGER_H

#include <atomic>
#include <mutex>

#include <components/nif/meshfixes.hpp>
#include <components/nif/niffile.hpp>

#include "resourcemanager.hpp"

namespace ToUTF8
{
    class StatelessUtf8Encoder;
}

namespace Resource
{

    /// @brief Handles caching of NIFFiles.
    /// @note May be used from any thread.
    class NifFileManager : public ResourceManager
    {
        const ToUTF8::StatelessUtf8Encoder* mEncoder;

    public:
        NifFileManager(const VFS::Manager* vfs, const ToUTF8::StatelessUtf8Encoder* encoder);
        ~NifFileManager();

        /// Retrieve a NIF file from the cache, or load it from the VFS if not cached yet.
        /// @note For performance reasons the NifFileManager does not handle case folding, needs
        /// to be done in advance by other managers accessing the NifFileManager.
        Nif::NIFFilePtr get(VFS::Path::NormalizedView name);

        void reportStats(unsigned int frameNumber, osg::Stats* stats) const override;

        /// OT3-210: run Nif::cleanupFile on every file as it is parsed. Global and set once at
        /// startup (before the first NIF loads) from [Models] mesh cleanup, so the renderer and the
        /// collision builder always see the same tree. Default off here; the engine turns it on.
        static void setMeshCleanup(bool enabled) { sMeshCleanup = enabled; }
        static bool getMeshCleanup() { return sMeshCleanup; }

        /// OT3-214: the hand-fix list, applied (before the cleanup pass, same switch) to the meshes it
        /// names. Read once from the VFS on first use; missing = empty.
        static constexpr const char* sMeshFixesPath = "meshfixes/meshfixes.yaml";
        const Nif::MeshFixList& getMeshFixes();

        /// OT3-964: whether the list's alpha entries (sorted blending -> alpha test) apply, from
        /// [Models] mesh fix alpha (the page's ?meshalpha=). Visual only: an alpha property never
        /// reaches the collision builder, so the browsers and the peer may differ. Default on;
        /// set once at startup like the cleanup switch.
        static void setMeshFixAlpha(bool enabled) { sMeshFixAlpha = enabled; }
        static bool getMeshFixAlpha() { return sMeshFixAlpha; }

        /// OT3-1131: whether the list's collision entries apply, from [Models] mesh fix collision.
        /// Changes what collides, so it is the server's to decide (browsers and peer alike). Default
        /// off; set once at startup like the cleanup switch.
        static void setMeshFixCollision(bool enabled) { sMeshFixCollision = enabled; }
        static bool getMeshFixCollision() { return sMeshFixCollision; }

        /// OT3-1190: whether the list's hair entries apply (`switch: hair`), from [Models] mesh fix hair (the page's
        /// ?cleanhair=). Visual only, needs mesh fix alpha too. Default off; set once at startup like the cleanup switch.
        static void setMeshFixHair(bool enabled) { sMeshFixHair = enabled; }
        static bool getMeshFixHair() { return sMeshFixHair; }

        /// OT3-1274: whether the water of the original's five waterfall meshes gathers speed as it falls (Nif::FallFlow),
        /// from [Models] mesh fall speed (the page's ?fallspeed=). Visual only, needs no other switch. Default off.
        static void setMeshFallSpeed(bool enabled) { sMeshFallSpeed = enabled; }
        static bool getMeshFallSpeed() { return sMeshFallSpeed; }

        /// OT3-1131: whether the cleanup pass collapses static nodes so shapes under separate
        /// parents merge (Nif::collapseStaticNodes), from [Models] mesh merge nodes (the page's
        /// ?meshmerge=). The collision it feeds is bit-identical either way, so the browsers and the
        /// peer may differ. Default on; set once at startup like the cleanup switch.
        static void setMeshMergeNodes(bool enabled) { sMeshMergeNodes = enabled; }
        static bool getMeshMergeNodes() { return sMeshMergeNodes; }

        /// OT3-1131: whether the cleanup pass repairs broken geometry (Nif::repairGeometry: inverted
        /// normals; slivers and hairline seams on shapes the collision does not read), from [Models]
        /// mesh repair (the page's ?meshrepair=). Collision is the same either way. Default on.
        static void setMeshRepair(bool enabled) { sMeshRepair = enabled; }
        static bool getMeshRepair() { return sMeshRepair; }

        /// OT3-1131: foliage normals on the leaf clumps of flora models (Nif::foliageNormals), from
        /// [Models] mesh foliage normals (the page's ?meshfoliage=). Visual only. Default off.
        static void setMeshFoliageNormals(bool enabled) { sMeshFoliageNormals = enabled; }
        static bool getMeshFoliageNormals() { return sMeshFoliageNormals; }

        /// OT3-1123: one normal per vertex round the sides of a round thing modelled with a normal per side
        /// (Nif::smoothFileNormals), from [Models] mesh smooth normals (the page's ?meshsmooth=). Visual only.
        /// Default off.
        static void setMeshSmoothNormals(bool enabled) { sMeshSmoothNormals = enabled; }
        static bool getMeshSmoothNormals() { return sMeshSmoothNormals; }

        /// OT3-2609: weigh the normals of buildings by the size of their faces (Nif::weighFileNormals).
        /// Set before the first load.
        static void setMeshFaceNormals(bool enabled) { sMeshFaceNormals = enabled; }
        static bool getMeshFaceNormals() { return sMeshFaceNormals; }

    private:
        static std::atomic_bool sMeshCleanup;
        static std::atomic_bool sMeshFixAlpha;
        static std::atomic_bool sMeshFixCollision;
        static std::atomic_bool sMeshFixHair;
        static std::atomic_bool sMeshFallSpeed;
        static std::atomic_bool sMeshMergeNodes;
        static std::atomic_bool sMeshRepair;
        static std::atomic_bool sMeshFoliageNormals;
        static std::atomic_bool sMeshSmoothNormals;
        static std::atomic_bool sMeshFaceNormals;
        std::once_flag mMeshFixesOnce;
        Nif::MeshFixList mMeshFixes;
    };

}

#endif
