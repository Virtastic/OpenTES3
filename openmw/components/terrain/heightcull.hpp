#ifndef COMPONENTS_TERRAIN_HEIGHTCULL_H
#define COMPONENTS_TERRAIN_HEIGHTCULL_H

#include <osg/Node>
#include <osg/NodeVisitor>
#include <osg/Referenced>

#include <limits>

#include <components/sceneutil/nodecallback.hpp>

#include "watercull.hpp"

namespace Terrain
{
    class HeightCullCallback : public SceneUtil::NodeCallback<HeightCullCallback>
    {
    public:
        void setLowZ(float z) { mLowZ = z; }
        float getLowZ() const { return mLowZ; }

        void setHighZ(float highZ) { mHighZ = highZ; }
        float getHighZ() const { return mHighZ; }

        void setCullMask(unsigned int mask) { mMask = mask; }
        unsigned int getCullMask() const { return mMask; }

        /// OT3-3577: the exact answer for the pictures the water is drawn with. The water itself keeps the loose one above.
        WaterCull::Sight& getSight() { return mSight; }
        const WaterCull::Sight& getSight() const { return mSight; }

        void operator()(osg::Node* node, osg::NodeVisitor* nv)
        {
            if (mLowZ <= mHighZ)
                traverse(node, nv);
        }

    private:
        float mLowZ{ -std::numeric_limits<float>::max() };
        float mHighZ{ std::numeric_limits<float>::max() };
        unsigned int mMask{ ~0u };
        WaterCull::Sight mSight;
    };

}

#endif
