#ifndef OPENMW_COMPONENTS_RESOURCE_IMAGEMANAGER_H
#define OPENMW_COMPONENTS_RESOURCE_IMAGEMANAGER_H

#include <osg/Image>
#include <osg/Texture2D>
#include <osg/ref_ptr>

#include <atomic>
#include <memory>

#include <components/vfs/pathutil.hpp>

#include "resourcemanager.hpp"

namespace osgDB
{
    class Options;
}

namespace Resource
{
    class GeneratedMaps;

    /// Loads that failed on a file that IS there -- a read cut off mid-stream (a streamed archive on a
    /// busy self-host), not a missing file. Their warning image is never cached, and anything built
    /// while one happened (a mesh template, a terrain chunk) compares this count before and after and
    /// is not cached either, so the next load reads the file again instead of every user of it
    /// sharing the purple until the cache expires.
    unsigned transientLoadFailures();
    void noteTransientLoadFailure();

    /// @brief Handles loading/caching of Images.
    /// @note May be used from any thread.
    class ImageManager : public ResourceManager
    {
    public:
        explicit ImageManager(const VFS::Manager* vfs, double expiryDelay);
        ~ImageManager();

        /// Create or retrieve an Image
        /// Returns the dummy image if the given image is not found.
        osg::ref_ptr<osg::Image> getImage(VFS::Path::NormalizedView path, bool disableFlip = false);

        osg::Image* getWarningImage();

        void reportStats(unsigned int frameNumber, osg::Stats* stats) const override;

        /// OT3-1070: [General] build missing mipmaps (the page's ?mipgen=). On the web, a world
        /// texture stored block-compressed without mips (Resource::buildsMissingMips) is decoded
        /// to RGB(A)8 at load, so the renderer gives it a mip chain instead of sampling one level.
        /// Visual only. Off: such textures stay one level, as before (the before/after).
        static void setBuildMissingMips(bool enabled) { sBuildMissingMips = enabled; }
        static bool getBuildMissingMips() { return sBuildMissingMips; }

        /// OT3-1157: the store of generated normal/gloss maps (web build, renderer only; null
        /// otherwise). getImage answers a held map's path from it, before the VFS.
        void setGeneratedMaps(std::shared_ptr<GeneratedMaps> maps) { mGeneratedMaps = std::move(maps); }
        GeneratedMaps* getGeneratedMaps() const { return mGeneratedMaps.get(); }

        /// OT3-1157: whether a namesake map (an auto-use _n/_nh/_spec path) can be loaded: in the VFS,
        /// or generated and held. A generatable one not made yet is queued and reads false, so the
        /// object renders as it does today until its next load.
        bool namesakeMapExists(VFS::Path::NormalizedView path) const;

    private:
        static std::atomic_bool sBuildMissingMips;
        std::shared_ptr<GeneratedMaps> mGeneratedMaps;

        osg::ref_ptr<osg::Image> mWarningImage;
        osg::ref_ptr<osgDB::Options> mOptions;

        ImageManager(const ImageManager&);
        void operator=(const ImageManager&);
    };

}

#endif
