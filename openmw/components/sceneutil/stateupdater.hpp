#ifndef OPENMW_COMPONENTS_SCENEUTIL_STATEUPDATER_H
#define OPENMW_COMPONENTS_SCENEUTIL_STATEUPDATER_H

#include <osg/Matrixf>
#include <osg/Vec2f>
#include <osg/Vec3f>
#include <osg/Vec4f>

#include <components/sceneutil/statesetupdater.hpp>

namespace osg
{
    class StateSet;
}

namespace Resource
{
    class SceneManager;
}

namespace SceneUtil
{
    class RTTNode;

    class PerViewUniformStateUpdater final : public StateSetUpdater
    {
    public:
        PerViewUniformStateUpdater(Resource::SceneManager* sceneManager, int opaqueTextureUnit = -1);

        void setDefaults(osg::StateSet* stateset) override;

        void apply(osg::StateSet* stateset, osg::NodeVisitor* nv) override;

        void applyLeft(osg::StateSet* stateset, osgUtil::CullVisitor* nv) override;

        void applyRight(osg::StateSet* stateset, osgUtil::CullVisitor* nv) override;

        void setProjectionMatrix(const osg::Matrixf& projectionMatrix);

        const osg::Matrixf& getProjectionMatrix() const;

        void enableSkyRTT(int skyTextureUnit, RTTNode* skyRTT);

    private:
        osg::Matrixf getEyeProjectionMatrix(int view);

        osg::Matrixf mProjectionMatrix;
        int mSkyTextureUnit = -1;
        RTTNode* mSkyRTT = nullptr;

        Resource::SceneManager* mSceneManager;
        int mOpaqueTextureUnit = -1;
    };

    class SharedUniformStateUpdater : public StateSetUpdater
    {
    public:
        SharedUniformStateUpdater(float skyBlendingStartCoef);

        void setDefaults(osg::StateSet* stateset) override;
        void apply(osg::StateSet* stateset, osg::NodeVisitor* nv) override;
        void setNear(float near);

        void setFar(float far);

        void setScreenRes(float width, float height);

        void setWindSpeed(float windSpeed);

        void setPlayerPos(osg::Vec3f playerPos);

        // OT3-1175: the share of the sun that is a direct beam (lib/light/skylight.glsl); 1 = all of it
        void setSunDirectness(float directness);
        /// OT3-1199/1208/1216/1243: PBR-lite's frame state. `state` = (ambient specular on 0/1,
        /// wetness 0..1, glass light-through on 0/1, unused); the hemisphere colours of the
        /// ambient specular (sky, horizon, ground; indoors all from the ambient).
        void setPbr(const osg::Vec4f& state, const osg::Vec3f& sky, const osg::Vec3f& horizon, const osg::Vec3f& ground);

    private:
        float mSunDirectness = 1.f;
        float mNear = 0.f;
        float mFar = 0.f;
        float mWindSpeed = 0.f;
        float mSkyBlendingStartCoef = 0.f;
        osg::Vec3f mPlayerPos;
        osg::Vec2f mScreenRes;
        osg::Vec4f mPbrState;
        osg::Vec3f mPbrSky, mPbrHorizon, mPbrGround;
    };

    class StateUpdater : public StateSetUpdater
    {
    public:
        void setDefaults(osg::StateSet* stateset) override;

        void apply(osg::StateSet* stateset, osg::NodeVisitor*) override;

        void setAmbientColor(const osg::Vec4f& col);

        void setFogColor(const osg::Vec4f& col);

        void setFogStart(float start);

        void setFogEnd(float end);

        /// OT3-1209: the number of lib/sky/horizon.glsl (skycurve.hpp), 0 = off.
        void setSkyCurve(float number);

        void setWireframe(bool wireframe);
        bool getWireframe() const;

    private:
        osg::Vec4f mAmbientColor;
        osg::Vec4f mFogColor;
        float mFogStart = 0.f;
        float mFogEnd = 0.f;
        float mSkyCurve = 0.f;
        bool mWireframe = false;
    };
}

#endif