#ifndef OPENMW_MWRENDER_RIPPLESIMULATION_H
#define OPENMW_MWRENDER_RIPPLESIMULATION_H

#include <memory>

#include <osg/ref_ptr>

#include "../mwworld/ptr.hpp"

#include "ripplebody.hpp"
#include "bodysplash.hpp"
#include "ripples.hpp"

namespace osg
{
    class Group;
    class PositionAttitudeTransform;
}

namespace osgParticle
{
    class ParticleSystem;
}

namespace Resource
{
    class ResourceSystem;
}

namespace Fallback
{
    class Map;
}

namespace MWRender
{
    class BodySplashes;

    struct Emitter
    {
        MWWorld::ConstPtr mPtr;
        osg::Vec3f mLastEmitPosition;
        float mScale;
        float mForce;
        float mTimer;
        RippleBody::Speed mSpeed; // OT3-1196
        BodySplash::Track mTrack; // OT3-1207: filled only with [Water] web body splash
        BodySplash::Wake mWake; // OT3-1215: filled only with [Water] web wake foam
    };

    class RippleSimulation
    {
    public:
        RippleSimulation(osg::Group* parent, Resource::ResourceSystem* resourceSystem);
        ~RippleSimulation();

        /// @param dt Time since the last frame
        void update(float dt);

        /// adds an emitter, position will be tracked automatically
        void addEmitter(const MWWorld::ConstPtr& ptr, float scale = 1.f, float force = 1.f);
        void removeEmitter(const MWWorld::ConstPtr& ptr);
        void updateEmitterPtr(const MWWorld::ConstPtr& old, const MWWorld::ConstPtr& ptr);
        void removeCell(const MWWorld::CellStore* store);

        /// One ring where something hits the water (an arrow).
        void emitRipple(const osg::Vec3f& pos);

        /// Change the height of the water surface, thus moving all ripples with it
        void setWaterHeight(float height);

        /// Remove all active ripples
        void clear();

        /// OT3-1207: something other than a body (an arrow, a bolt) goes into the water here. No ring.
        void splashAt(const BodySplash::Burst& burst, const osg::Vec3f& pos);

        /// OT3-1207: the height of the water, for who has to see something go through it.
        float getWaterHeight() const;

        /// OT3-1207: false where no water plane is drawn: nothing splashes there.
        void setWaterShown(bool shown);

        void setRipples(Ripples* ripples) { mRipples = ripples; }

    private:
        void emitRipple(const osg::Vec3f& pos, const RippleBody::Stamp& stamp);

        osg::ref_ptr<osg::Group> mParent;

        osg::ref_ptr<osgParticle::ParticleSystem> mParticleSystem;
        osg::ref_ptr<osg::PositionAttitudeTransform> mParticleNode;

        std::vector<Emitter> mEmitters;

        Ripples* mRipples = nullptr;

        std::unique_ptr<BodySplashes> mSplashes; // OT3-1207: null while the switch is off

        int mMaxNumberRipples;
        bool mBodies; // OT3-1196: [Water] web ripple bodies
    };

}

#endif
