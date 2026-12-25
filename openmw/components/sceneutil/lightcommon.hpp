#ifndef COMPONENTS_SCENEUTIL_LIGHTCOMMON
#define COMPONENTS_SCENEUTIL_LIGHTCOMMON

#include <osg/Vec4>

namespace ESM4
{
    struct Light;
}

namespace ESM
{
    struct Light;
}

namespace SceneUtil
{
    struct LightCommon
    {
        explicit LightCommon(const ESM::Light& light);
        explicit LightCommon(const ESM4::Light& light);

        bool mFlicker;
        bool mFlickerSlow;
        bool mNegative;
        bool mPulse;
        bool mPulseSlow;
        bool mOffDefault;
        // OT3-1171: a light record with no model (a glow fill light); false for ESM4.
        bool mModelless = false;
        // OT3-2792: one of the game's own lights for molten rock (lava_light_*, light_lava); false for ESM4.
        bool mLava = false;

        osg::Vec4 mColor;
        float mRadius;
    };

}
#endif
