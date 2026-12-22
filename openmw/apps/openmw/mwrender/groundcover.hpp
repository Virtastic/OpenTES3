#ifndef OPENMW_MWRENDER_GROUNDCOVER_H
#define OPENMW_MWRENDER_GROUNDCOVER_H

#include "groundtint.hpp"

#include <components/esm3/loadcell.hpp>
#include <components/resource/scenemanager.hpp>
#include <components/terrain/quadtreeworld.hpp>
#include <components/vfs/pathutil.hpp>

namespace ESM
{
    class ReadersCache;
}
namespace MWWorld
{
    class ESMStore;
    class GroundcoverStore;
}
namespace osg
{
    class Program;
}
namespace ESMTerrain
{
    class Storage;
}

namespace MWRender
{
    typedef std::tuple<osg::Vec2f, float> GroundcoverChunkId; // Center, Size
    class Groundcover : public Resource::GenericResourceManager<GroundcoverChunkId>,
                        public Terrain::QuadTreeWorld::ChunkManager
    {
    public:
        Groundcover(Resource::SceneManager* sceneManager, float density, float viewDistance,
            const MWWorld::GroundcoverStore& store, ESMTerrain::Storage* proceduralTerrain = nullptr,
            ESMTerrain::Storage* tintTerrain = nullptr);
        ~Groundcover();

        osg::ref_ptr<osg::Node> getChunk(float size, const osg::Vec2f& center, unsigned char lod, unsigned int lodFlags,
            bool activeGrid, const osg::Vec3f& viewPoint, bool compile) override;

        unsigned int getNodeMask() override;

        void reportStats(unsigned int frameNumber, osg::Stats* stats) const override;

        struct GroundcoverEntry
        {
            ESM::Position mPos;
            float mScale;
            float mTint = GroundTint::sWhite; // OT3-2070: the land's colour under it, packed (groundtint.hpp)

            GroundcoverEntry(const ESM::CellRef& ref)
                : mPos(ref.mPos)
                , mScale(ref.mScale)
            {
            }

            // OT3-1065 row 45: a procedural instance (proceduralgroundcover.hpp), rotated about Z only.
            GroundcoverEntry(const osg::Vec3f& pos, float rotZ, float scale)
                : mPos()
                , mScale(scale)
            {
                mPos.pos[0] = pos.x();
                mPos.pos[1] = pos.y();
                mPos.pos[2] = pos.z();
                mPos.rot[0] = 0.f;
                mPos.rot[1] = 0.f;
                mPos.rot[2] = rotZ;
            }
        };

    private:
        using InstanceMap = std::map<VFS::Path::Normalized, std::vector<GroundcoverEntry>, std::less<>>;

        Resource::SceneManager* mSceneManager;
        float mDensity;
        osg::ref_ptr<osg::StateSet> mStateset;
        osg::ref_ptr<osg::Program> mProgramTemplate;
        const MWWorld::GroundcoverStore& mGroundcoverStore;
        // OT3-1065 row 45: non-null when [Groundcover] procedural = true; the land/height source.
        ESMTerrain::Storage* mProceduralTerrain;
        // OT3-2070: non-null when [Groundcover] web ground tint = true; the land colour source.
        ESMTerrain::Storage* mTintTerrain;

        osg::ref_ptr<osg::Node> createChunk(InstanceMap& instances, const osg::Vec2f& center);
        void applyLandTint(InstanceMap& instances) const;
        void collectInstances(InstanceMap& instances, float size, const osg::Vec2f& center);
        void collectProcedural(InstanceMap& instances, int cellX, int cellY, const osg::Vec2f& minBound,
            const osg::Vec2f& maxBound, ESM::ReadersCache& readers);
    };
}

#endif
