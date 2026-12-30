#include "lightutil.hpp"

#include <algorithm>
#include <vector>

#include <osg/Group>
#include <osg/Light>
#include <osg/UserDataContainer>

#include <osgParticle/ParticleSystem>

#include <components/esm3/loadligh.hpp>
#include <components/fallback/fallback.hpp>
#include <components/sceneutil/lightcommon.hpp>
#include <components/sceneutil/webclamps.hpp>
#include <components/settings/values.hpp>

#include "lightcontroller.hpp"
#include "lightmanager.hpp"
#include "visitor.hpp"

namespace
{
    class CheckEmptyLightVisitor : public osg::NodeVisitor
    {
    public:
        CheckEmptyLightVisitor()
            : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
        {
        }

        void apply(osg::Drawable& drawable) override
        {
            if (!mEmpty)
                return;

            if (dynamic_cast<const osgParticle::ParticleSystem*>(&drawable))
                mEmpty = false;
            else
                traverse(drawable);
        }

        void apply(osg::Geometry& geometry) override { mEmpty = false; }

        bool mEmpty = true;
    };

    /// OT3-1240: the particles the loader marked as a flame (nifloader.cpp).
    class FlameVisitor : public osg::NodeVisitor
    {
    public:
        FlameVisitor()
            : osg::NodeVisitor(TRAVERSE_ALL_CHILDREN)
        {
            setNodeMaskOverride(~0u);
        }

        void apply(osg::Drawable& drawable) override
        {
            if (dynamic_cast<const osgParticle::ParticleSystem*>(&drawable) == nullptr)
                return;
            const osg::UserDataContainer* const data = drawable.getUserDataContainer();
            if (data == nullptr)
                return;
            const auto& marks = data->getDescriptions();
            if (std::find(marks.begin(), marks.end(), "flame") != marks.end())
                mFound.push_back(&drawable);
        }

        std::vector<osg::Drawable*> mFound;
    };

    /// OT3-1240 ([Shaders] web flame breath): the flames of a lamp that flickers or pulses do so with it, a little (flameBreath in
    /// objects.frag). One uniform for each lamp, in a state set of its flames' own: the model's is shared by all copies. Nothing may be
    /// put between a flame and the node it hangs in: InitWorldSpaceParticlesCallback and RestUnseenParticles count on that one.
    void breatheWithLamp(osg::Group& model, SceneUtil::LightSource& lamp)
    {
        auto* const controller = dynamic_cast<SceneUtil::LightController*>(lamp.getUpdateCallback());
        if (controller == nullptr || !controller->moves())
            return;
        FlameVisitor flames;
        model.accept(flames);
        if (flames.mFound.empty())
            return;
        osg::ref_ptr<osg::Uniform> breath = new osg::Uniform("flameBreath", 0.f);
        breath->setDataVariance(osg::Object::DYNAMIC);
        for (osg::Drawable* const flame : flames.mFound)
        {
            const osg::StateSet* const shared = flame->getStateSet();
            osg::ref_ptr<osg::StateSet> own
                = shared != nullptr ? new osg::StateSet(*shared, osg::CopyOp::SHALLOW_COPY) : new osg::StateSet;
            own->addUniform(breath);
            flame->setStateSet(own);
        }
        controller->setBreath(breath);
    }
}

namespace SceneUtil
{

    void configureLight(osg::Light* light, float radius, bool isExterior)
    {
        float quadraticAttenuation = 0.f;
        float linearAttenuation = 0.f;
        float constantAttenuation = 0.f;

        static const bool useConstant = Fallback::Map::getBool("LightAttenuation_UseConstant");
        static const bool useLinear = Fallback::Map::getBool("LightAttenuation_UseLinear");
        static const bool useQuadratic = Fallback::Map::getBool("LightAttenuation_UseQuadratic");
        // User file might provide nonsense values
        // Clamp these settings to prevent badness (e.g. illegal OpenGL calls)
        static const float constantValue = std::max(Fallback::Map::getFloat("LightAttenuation_ConstantValue"), 0.f);
        static const float linearValue = std::max(Fallback::Map::getFloat("LightAttenuation_LinearValue"), 0.f);
        static const float quadraticValue = std::max(Fallback::Map::getFloat("LightAttenuation_QuadraticValue"), 0.f);
        static const float linearRadiusMult
            = std::max(Fallback::Map::getFloat("LightAttenuation_LinearRadiusMult"), 0.f);
        static const float quadraticRadiusMult
            = std::max(Fallback::Map::getFloat("LightAttenuation_QuadraticRadiusMult"), 0.f);
        static const int linearMethod = Fallback::Map::getInt("LightAttenuation_LinearMethod");
        static const int quadraticMethod = Fallback::Map::getInt("LightAttenuation_QuadraticMethod");
        static const bool outQuadInLin = Fallback::Map::getBool("LightAttenuation_OutQuadInLin");

        if (useConstant)
            constantAttenuation = constantValue;

        if (useLinear)
        {
            linearAttenuation = linearMethod == 0 ? linearValue : 0.01f;
            float r = radius * linearRadiusMult;
            if (r > 0.f && (linearMethod == 1 || linearMethod == 2))
                linearAttenuation = linearValue / std::pow(r, static_cast<float>(linearMethod));
        }

        if (useQuadratic && (!outQuadInLin || isExterior))
        {
            quadraticAttenuation = quadraticMethod == 0 ? quadraticValue : 0.01f;
            float r = radius * quadraticRadiusMult;
            if (r > 0.f && (quadraticMethod == 1 || quadraticMethod == 2))
                quadraticAttenuation = quadraticValue / std::pow(r, static_cast<float>(quadraticMethod));
        }

        // If the values are still nonsense, try to at least prevent UB and disable attenuation
        if (constantAttenuation == 0.f && linearAttenuation == 0.f && quadraticAttenuation == 0.f)
            constantAttenuation = 1.f;

        light->setConstantAttenuation(constantAttenuation);
        light->setLinearAttenuation(linearAttenuation);
        light->setQuadraticAttenuation(quadraticAttenuation);
    }

    /// OT3-2792: [Shaders] web lava light: indoors the game's lights for molten rock light the rock around like a lamp.
    static bool isLavaLamp(const SceneUtil::LightCommon& esmLight, bool isExterior)
    {
        return esmLight.mLava && !esmLight.mNegative && !isExterior && Settings::shaders().mWebLavaLight;
    }

    /// OT3-2059: the light an interior lamp gives without regard to a surface's direction, as if it came back from the
    /// room: [Shaders] web lamp ambient of its colour. The shaders already add this term for every point light. Negative
    /// lights and glows without a model give none, lava with its look on does. A flame's own brightness moves between 0.25 and 1
    /// (LightController), so it gives the share of its mean: the bounce does not flicker.
    static osg::Vec4f lampAmbient(const SceneUtil::LightCommon& esmLight, bool isExterior)
    {
        osg::Vec4f ambient(0, 0, 0, 1);
        const float share = Settings::shaders().mWebLampAmbient;
        if (share > 0.f && !isExterior && !esmLight.mNegative
            && (!esmLight.mModelless || isLavaLamp(esmLight, isExterior)))
        {
            const bool moves = esmLight.mFlicker || esmLight.mFlickerSlow || esmLight.mPulse || esmLight.mPulseSlow;
            ambient = esmLight.mColor * (moves ? share * 0.625f : share);
            ambient.a() = 1.f;
        }
        return ambient;
    }

    osg::ref_ptr<LightSource> addLight(
        osg::Group* node, const SceneUtil::LightCommon& esmLight, unsigned int lightMask, bool isExterior)
    {
        SceneUtil::FindByNameVisitor visitor("AttachLight");
        node->accept(visitor);

        osg::Group* attachTo = visitor.mFoundNode ? visitor.mFoundNode : node;
        osg::ref_ptr<LightSource> lightSource
            = createLightSource(esmLight, lightMask, isExterior, lampAmbient(esmLight, isExterior));
        // OT3-1178: an interior's shadows fall away from the lamps one can see (lampaim.hpp).
        if (!isExterior && !esmLight.mNegative && !esmLight.mModelless)
            lightSource->setLampStrength(
                std::max({ esmLight.mColor.r(), esmLight.mColor.g(), esmLight.mColor.b() }));
        attachTo->addChild(lightSource);

        CheckEmptyLightVisitor emptyVisitor;
        node->accept(emptyVisitor);

        lightSource->setEmpty(emptyVisitor.mEmpty);

        if (Settings::shaders().mWebFlameBreath)
            breatheWithLamp(*node, *lightSource);

        return lightSource;
    }

    osg::ref_ptr<LightSource> createLightSource(
        const SceneUtil::LightCommon& esmLight, unsigned int lightMask, bool isExterior, const osg::Vec4f& ambient)
    {
        osg::ref_ptr<SceneUtil::LightSource> lightSource(new SceneUtil::LightSource);
        osg::ref_ptr<osg::Light> light(new osg::Light);
        lightSource->setNodeMask(lightMask);

        // The minimum scene light radius is 16 in Morrowind
        const float radius = std::max(esmLight.mRadius, 16.f);
        lightSource->setRadius(radius);

        configureLight(light, radius, isExterior);
#ifdef __EMSCRIPTEN__
        // OT3-1171 SG1+SG2+MD4: a model-less glow light is never brighter than its colour and reaches
        // its record radius (the light manager multiplies radii by "light radius multiplier").
        // Lights that darken: below (OT3-1249). configureLight keeps the attenuation on the record radius.
        if (isLavaLamp(esmLight, isExterior))
            light->setConstantAttenuation(WebClamps::sLavaConstantAttenuation);
        else if (esmLight.mModelless && !esmLight.mNegative && Settings::shaders().mWebModellessLightClamp)
        {
            light->setConstantAttenuation(WebClamps::sModellessConstantAttenuation);
            lightSource->setRadius(
                WebClamps::modellessReach(radius, Settings::shaders().mLightRadiusMultiplier));
        }
#endif

        osg::Vec4f diffuse = esmLight.mColor;
        osg::Vec4f specular = esmLight.mColor; // ESM format doesn't provide specular
        if (esmLight.mNegative)
        {
            diffuse *= -1;
            diffuse.a() = 1;
            // Using specular lighting for negative lights is unreasonable
            specular = osg::Vec4f();
        }
#ifdef __EMSCRIPTEN__
        // OT3-1249: it takes a share of the room's own light instead (lib/light/util.glsl darkShare). The shaders know it by
        // an ambient below zero, which fades with the distance as every light's does (LightSource::getOwnAmbient).
        if (esmLight.mNegative && Settings::shaders().mWebSoftDarkness)
        {
            const float strength
                = WebClamps::darkLightStrength(esmLight.mColor.r(), esmLight.mColor.g(), esmLight.mColor.b());
            diffuse = osg::Vec4f(0, 0, 0, 1);
            light->setAmbient(osg::Vec4f(-strength, -strength, -strength, 1));
            lightSource->setRadius(WebClamps::modellessReach(radius, Settings::shaders().mLightRadiusMultiplier));
        }
        else
#endif
            light->setAmbient(ambient);
        light->setDiffuse(diffuse);
        light->setSpecular(specular);

        lightSource->setLight(light);

        osg::ref_ptr<SceneUtil::LightController> ctrl(new SceneUtil::LightController);
        ctrl->setDiffuse(light->getDiffuse());
        ctrl->setSpecular(light->getSpecular());
        if (esmLight.mFlicker)
            ctrl->setType(SceneUtil::LightController::LT_Flicker);
        if (esmLight.mFlickerSlow)
            ctrl->setType(SceneUtil::LightController::LT_FlickerSlow);
        if (esmLight.mPulse)
            ctrl->setType(SceneUtil::LightController::LT_Pulse);
        if (esmLight.mPulseSlow)
            ctrl->setType(SceneUtil::LightController::LT_PulseSlow);

        lightSource->addUpdateCallback(ctrl);

        return lightSource;
    }
}
