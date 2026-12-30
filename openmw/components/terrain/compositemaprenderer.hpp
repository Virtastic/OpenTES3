// Modified by Virtastic (https://virtastic.app) for OpenTES3, 2025-2026.
// See WASM_ADAPTATIONS.md at the repository root for details of the changes.
#ifndef OPENMW_COMPONENTS_TERRAIN_COMPOSITEMAPRENDERER_H
#define OPENMW_COMPONENTS_TERRAIN_COMPOSITEMAPRENDERER_H

#include <osg/Drawable>
#include <osg/Vec2f>

#include <mutex>
#include <set>
#include <string>

namespace osg
{
    class FrameBufferObject;
    class RenderInfo;
    class Texture2D;
}

namespace Terrain
{

    class CompositeMap : public osg::Referenced
    {
    public:
        CompositeMap();
        ~CompositeMap();
        std::vector<osg::ref_ptr<osg::Drawable>> mDrawables;
        osg::ref_ptr<osg::Texture2D> mTexture;
        size_t mCompiled;
        // OT3-1526: under WebGPU the next layer's pipeline is still being made; the map goes on from there.
        bool mWaits = false;

        // OT3-811 (checked on the web only): the chunk this map is drawn for (cells), and what became
        // of it, so a chunk that draws black land can say whether its map was ever rendered, rendered
        // black, or lost the texture it was rendered into.
        osg::Vec2f mCenter;
        float mSize = 0.f;
        // The GL texture object the passes drew into (null/0: never drawn into).
        const void* mRenderedTextureObject = nullptr;
        unsigned int mRenderedTextureId = 0;
        // Marked compiled without drawing: its texture had no other owner when the renderer took it.
        bool mSkipped = false;
        // A "[terrain] composite map" line was logged for it (one per map).
        bool mReported = false;
        // Renders again after a readback said black ([Terrain] web composite check).
        unsigned char mRetries = 0;
        // With the readback on: the first pass's osg_ModelViewMatrix as the bound program holds it
        // (its diagonal), logged with a black map (OT3-811: it read the zero matrix).
        std::string mModelViewProbe;
    };

    /// OT3-811 (web): a main-camera cull of a chunk that samples this map checks it was rendered into
    /// the texture the chunk samples, and logs the first time it was not. No-op elsewhere.
    void checkCompositeMapDrawn(CompositeMap& map, unsigned int contextID);

    /**
     * @brief The CompositeMapRenderer is responsible for updating composite map textures in a blocking or non-blocking
     * way.
     */
    class CompositeMapRenderer : public osg::Drawable
    {
    public:
        CompositeMapRenderer();
        ~CompositeMapRenderer();

        void drawImplementation(osg::RenderInfo& renderInfo) const override;

        void compile(CompositeMap& compositeMap, osg::RenderInfo& renderInfo) const;

        /// Set the available time in seconds for compiling (non-immediate) composite maps each frame
        void setMinimumTimeAvailableForCompile(double time);

        /// If current frame rate is higher than this, the extra time will be set aside to do more compiling
        void setTargetFrameRate(float framerate);

        /// Add a composite map to be rendered
        void addCompositeMap(CompositeMap* map, bool immediate = false);

        /// Mark this composite map to be required for the current frame
        void setImmediate(CompositeMap* map);

        size_t getCompileSetSize() const;

    private:
        float mTargetFrameRate;
        double mMinimumTimeAvailable;
        mutable osg::Timer mTimer;

        typedef std::set<osg::ref_ptr<CompositeMap>> CompileSet;

        mutable CompileSet mCompileSet;
        mutable CompileSet mImmediateCompileSet;

        mutable std::mutex mMutex;

        osg::ref_ptr<osg::FrameBufferObject> mFBO;
    };

}

#endif
