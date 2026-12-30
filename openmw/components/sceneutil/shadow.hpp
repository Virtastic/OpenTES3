#ifndef COMPONENTS_SCENEUTIL_SHADOW_H
#define COMPONENTS_SCENEUTIL_SHADOW_H

#include <osg/Uniform>
#include <osg/Vec3f>
#include <osg/ref_ptr>

#include <components/sceneutil/sungate.hpp>
#include <components/shader/shadermanager.hpp>

namespace osg
{
    class StateSet;
    class Group;
}

namespace osgShadow
{
    class ShadowSettings;
    class ShadowedScene;
}

namespace Settings
{
    struct ShadowsCategory;
}

namespace SceneUtil
{
    class MWShadowTechnique;
    class PostSunShadow;
    class ShadowManager
    {
    public:
        static Shader::ShaderManager::DefineMap getShadowsDisabledDefines();

        static const ShadowManager& instance();

        explicit ShadowManager(osg::ref_ptr<osg::Group> sceneRoot, osg::ref_ptr<osg::Group> rootNode,
            unsigned int outdoorShadowCastingMask, unsigned int indoorShadowCastingMask, unsigned int worldMask,
            const Settings::ShadowsCategory& settings, Shader::ShaderManager& shaderManager);
        ~ShadowManager();

        void setupShadowSettings(const Settings::ShadowsCategory& settings, Shader::ShaderManager& shaderManager);

        void disableShadowsForStateSet(osg::StateSet& stateset) const;

        Shader::ShaderManager::DefineMap getShadowDefines(const Settings::ShadowsCategory& settings) const;

        void enableIndoorMode(const Settings::ShadowsCategory& settings);

        void enableOutdoorMode();

        // OT3-1187: the weather's sun directness (Glare_View, interpolated). Outdoors, no direct sun
        // skips the shadow pass (the dummy state interiors use); see sungate.hpp.
        void setSunDirectness(float directness);

        // OT3-2420: who gets the scene camera's shadow maps of each frame.
        void setPostSunShadow(PostSunShadow* post);

        // OT3-2413 (finding 1320): one receiver StateSet instead of two that take turns (no draw thread only).
        void setSingleBuffered(bool single);

        bool isOutdoors() const { return mOutdoors; }

        // OT3-1211: are shadow maps drawn now? Not at night, in rain, and in a room without shadows.
        bool isCasting() const { return mEnableShadows && (mOutdoors ? !mSunGate.mSuppressed : mIndoorShadows); }

        // OT3-3283: the level direction square to the path of the light that casts the shadows (unit length).
        void setBesideLight(const osg::Vec3f& beside);

        // OT3-1178: where an interior's shadows come from (toward the light, unit length); outdoors the sun's own.
        void setIndoorLight(const osg::Vec3f& toLight);

    protected:
        static ShadowManager* sInstance;

        bool mEnableShadows;
        bool mOutdoors = true;
        bool mIndoorShadows = false; // in the room one is in
        bool mWeatherSuppress = true; // ?wxlight=0 turns it off
        SunShadowGate mSunGate;

        osg::ref_ptr<osgShadow::ShadowedScene> mShadowedScene;
        osg::ref_ptr<osgShadow::ShadowSettings> mShadowSettings;
        osg::ref_ptr<MWShadowTechnique> mShadowTechnique;

        unsigned int mOutdoorShadowCastingMask;
        unsigned int mIndoorShadowCastingMask;
        osg::ref_ptr<osg::Uniform> mLampBias; // OT3-1178: shaders lib/light/lampbias.glsl; 0 but in a room lit by lamps
    };
}

#endif // COMPONENTS_SCENEUTIL_SHADOW_H
