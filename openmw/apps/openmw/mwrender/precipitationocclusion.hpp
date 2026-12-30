#ifndef OPENMW_MWRENDER_PRECIPITATIONOCCLUSION_H
#define OPENMW_MWRENDER_PRECIPITATIONOCCLUSION_H

#include <osg/Camera>
#include <osg/Texture2D>

#include <memory>
#include <optional>

#include "precipitationredraw.hpp"

namespace MWRender
{
    class PrecipitationOccluder
    {
    public:
        PrecipitationOccluder(osg::Group* skyNode, osg::Group* sceneNode, osg::Group* rootNode, osg::Camera* camera);

        /// Once a frame while the sky is shown.
        void update(float duration);

        /// The sky is hidden (a house): the map is not drawn until the next update().
        void pause();

        void enable();

        void disable();

        void updateRange(const osg::Vec3f range);

        /// OT3-1256: the land as well, until disable(). What falls needs roofs alone, a drop under the land being unseen; what stands on
        /// the ground has to find it.
        void showLand(bool shown);

    private:
        osg::Group* mSkyNode;
        osg::Group* mSceneNode;
        osg::Group* mRootNode;
        osg::ref_ptr<osg::Callback> mSkyCullCallback;
        osg::ref_ptr<osg::Camera> mCamera;
        osg::ref_ptr<osg::Camera> mSceneCamera;
        osg::ref_ptr<osg::Texture2D> mDepthTexture;
        std::shared_ptr<osg::Matrixf> mDepthSpaceMatrix;
        std::optional<osg::Vec3f> mRange;
        PrecipitationRedraw mRedraw;
    };
}

#endif
