// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "bodysplashes.hpp"

#include <iomanip>
#include <sstream>
#include <string>

#include <osg/Depth>
#include <osg/Material>
#include <osg/Texture2D>
#include <osgParticle/AccelOperator>
#include <osgParticle/ModularProgram>
#include <osgParticle/ParticleSystemUpdater>

#include <components/debug/debuglog.hpp>
#include <components/fallback/fallback.hpp>
#include <components/misc/rng.hpp>
#include <components/nifosg/particle.hpp>
#include <components/resource/imagemanager.hpp>
#include <components/resource/resourcesystem.hpp>
#include <components/resource/scenemanager.hpp>
#include <components/sceneutil/depth.hpp>
#include <components/settings/values.hpp>
#include <components/vfs/manager.hpp>

namespace
{
    constexpr VFS::Path::NormalizedView dropImage("textures/tx_raindrop_01.dds");

    /// The original's own ring round a wader, its last picture: the one that is most broken up.
    VFS::Path::Normalized ringImage()
    {
        std::ostringstream name;
        name << "textures/water/" << Fallback::Map::getString("Water_RippleTexture") << std::setw(2)
             << std::setfill('0') << Fallback::Map::getInt("Water_RippleFrameCount") - 1 << ".dds";
        return VFS::Path::Normalized(name.str());
    }

    /// State as the rain's (SkyManager::createRain): no new shader. Lit by the sun and the sky, so not white at night.
    osg::ref_ptr<NifOsg::ParticleSystem> createSystem(
        Resource::ResourceSystem* resourceSystem, VFS::Path::NormalizedView image, int most)
    {
        osg::ref_ptr<NifOsg::ParticleSystem> system = new NifOsg::ParticleSystem;
        system->setQuota(most);

        osg::StateSet* stateset = system->getOrCreateStateSet();
        osg::ref_ptr<osg::Texture2D> texture
            = new osg::Texture2D(resourceSystem->getImageManager()->getImage(image));
        texture->setWrap(osg::Texture::WRAP_S, osg::Texture::CLAMP_TO_EDGE);
        texture->setWrap(osg::Texture::WRAP_T, osg::Texture::CLAMP_TO_EDGE);
        resourceSystem->getSceneManager()->applyFilterSettings(texture);
        stateset->setTextureAttributeAndModes(0, texture);
        stateset->setNestRenderBins(false);
        stateset->setRenderingHint(osg::StateSet::TRANSPARENT_BIN);
        stateset->setMode(GL_CULL_FACE, osg::StateAttribute::OFF);
        stateset->setMode(GL_BLEND, osg::StateAttribute::ON);
        osg::ref_ptr<osg::Depth> depth = new SceneUtil::AutoDepth;
        depth->setWriteMask(false);
        stateset->setAttributeAndModes(depth);
        osg::ref_ptr<osg::Material> material = new osg::Material;
        material->setAmbient(osg::Material::FRONT_AND_BACK, osg::Vec4f(1, 1, 1, 1));
        material->setDiffuse(osg::Material::FRONT_AND_BACK, osg::Vec4f(1, 1, 1, 1));
        material->setColorMode(osg::Material::AMBIENT_AND_DIFFUSE);
        stateset->setAttributeAndModes(material);

        system->setUserValue("simpleLighting", true);
        return system;
    }
}

namespace MWRender
{
    std::unique_ptr<BodySplashes> BodySplashes::make(osg::Group* atWater, Resource::ResourceSystem* resourceSystem)
    {
        if (!Settings::water().mWebBodySplash && !Settings::water().mWebWakeFoam)
            return nullptr;
        const VFS::Manager* vfs = resourceSystem->getVFS();
        if (Fallback::Map::getInt("Water_RippleFrameCount") <= 0 || !vfs->exists(dropImage)
            || !vfs->exists(ringImage()))
        {
            Log(Debug::Info) << "No splashes, no foam: the drop or the ring of the original is not in the game's files";
            return nullptr;
        }
        return std::unique_ptr<BodySplashes>(new BodySplashes(atWater, resourceSystem));
    }

    BodySplashes::BodySplashes(osg::Group* atWater, Resource::ResourceSystem* resourceSystem)
        : mNode(new osg::Group)
        , mSplash(Settings::water().mWebBodySplash)
        , mWake(Settings::water().mWebWakeFoam)
    {
        mNode->setName("Body Splashes");

        // Upright streaks that turn to the eye, half as wide as they are long.
        mDrops = createSystem(resourceSystem, dropImage, BodySplash::kMaxDrops);
        mDrops->setParticleAlignment(osgParticle::ParticleSystem::BILLBOARD);
        mDrops->setAlignVectors(osg::Vec3f(0.5f, 0, 0), osg::Vec3f(0, -1, 0));

        // Flat on the water, as the original's rings (RippleSimulation).
        mFoam = createSystem(resourceSystem, ringImage(), BodySplash::kMaxFoam);
        mFoam->setParticleAlignment(osgParticle::ParticleSystem::FIXED);
        mFoam->setAlignVectors(osg::Vec3f(1, 0, 0), osg::Vec3f(0, -1, 0));
        mFoam->setNormal(osg::Vec3f(0, 0, 1));

        osg::ref_ptr<osgParticle::ModularProgram> program = new osgParticle::ModularProgram;
        osg::ref_ptr<osgParticle::AccelOperator> gravity = new osgParticle::AccelOperator;
        gravity->setAcceleration(osg::Vec3f(0, 0, -BodySplash::kGravity));
        program->addOperator(gravity);
        program->setParticleSystem(mDrops);

        osg::ref_ptr<osgParticle::ParticleSystemUpdater> updater = new osgParticle::ParticleSystemUpdater;
        updater->addParticleSystem(mDrops);
        updater->addParticleSystem(mFoam);

        mNode->addChild(program);
        mNode->addChild(updater);
        mNode->addChild(mFoam);
        mNode->addChild(mDrops);
        resourceSystem->getSceneManager()->recreateShaders(mNode);
        atWater->addChild(mNode);
    }

    void BodySplashes::setWaterShown(bool shown)
    {
        mShown = shown;
        if (!shown)
            clear();
    }

    void BodySplashes::follow(BodySplash::Track& track, const osg::Vec3f& feet, float halfWidth, float water,
        const osg::Vec3f& eye, float dt, bool grounded, bool onWater)
    {
        const float speed = BodySplash::entrySpeed(track, feet.x(), feet.y(), feet.z(), water, dt, grounded);
        if (speed > 0.f && !onWater)
            splash(BodySplash::bodyBurst(speed, halfWidth), feet.x(), feet.y(), eye);
    }

    void BodySplashes::wade(BodySplash::Wake& wake, const osg::Vec3f& feet, float halfWidth, bool wades,
        const osg::Vec3f& eye, float dt)
    {
        if (!mWake)
            return;
        const float strength = BodySplash::foamDue(wake, feet.x(), feet.y(), wades, dt);
        if (strength <= 0.f || !seen(feet.x(), feet.y(), eye))
            return;
        const auto aside = [halfWidth] { return (Misc::Rng::rollProbability() - 0.5f) * 0.6f * halfWidth; };
        const float x = feet.x() + aside(), y = feet.y() + aside();
        addFoam(x, y, BodySplash::foamSize(halfWidth), strength);
    }

    bool BodySplashes::seen(float x, float y, const osg::Vec3f& eye) const
    {
        const float dx = x - eye.x(), dy = y - eye.y();
        return mShown && dx * dx + dy * dy <= BodySplash::kFar * BodySplash::kFar;
    }

    void BodySplashes::splash(const BodySplash::Burst& burst, float x, float y, const osg::Vec3f& eye)
    {
        if (!mSplash || !seen(x, y, eye))
            return;

        const auto random = [] { return Misc::Rng::rollProbability(); };
        {
            osgParticle::ParticleSystem::ScopedWriteLock lock(*mDrops->getReadWriteMutex());
            for (int i = 0; i < burst.mDrops; ++i)
            {
                osgParticle::Particle* p = mDrops->createParticle(nullptr);
                if (!p)
                    break; // as many as there may be
                const float a = random(), b = random(), c = random(), d = random();
                const BodySplash::Drop drop = BodySplash::dropOf(burst, a, b, c, d);
                p->setPosition(osg::Vec3f(x + drop.mX, y + drop.mY, 0.f));
                p->setVelocity(osg::Vec3f(drop.mVx, drop.mVy, drop.mVz));
                p->setLifeTime(drop.mLife);
                p->setSizeRange(osgParticle::rangef(drop.mSize, drop.mSize * 0.7f));
                p->setAlphaRange(osgParticle::rangef(1.f, 0.4f));
            }
        }
        for (int i = 0; i < burst.mFoam; ++i)
        {
            const float angle = random() * 2.f * osg::PIf, from = burst.mRadius * random();
            addFoam(x + std::cos(angle) * from, y + std::sin(angle) * from, 6.f + burst.mRadius * 0.4f, 1.f);
        }
    }

    void BodySplashes::addFoam(float x, float y, float size, float alpha)
    {
        osgParticle::ParticleSystem::ScopedWriteLock lock(*mFoam->getReadWriteMutex());
        osgParticle::Particle* p = mFoam->createParticle(nullptr);
        if (!p)
            return;
        p->setPosition(osg::Vec3f(x, y, BodySplash::kFoamLift));
        p->setAngle(osg::Vec3f(0, 0, Misc::Rng::rollProbability() * 2.f * osg::PIf));
        p->setLifeTime(1.4f);
        p->setSizeRange(osgParticle::rangef(size, size * 2.2f));
        p->setAlphaRange(osgParticle::rangef(alpha, 0.f));
    }

    void BodySplashes::clear()
    {
        for (NifOsg::ParticleSystem* system : { mDrops.get(), mFoam.get() })
            for (int i = 0; i < system->numParticles(); ++i)
                system->destroyParticle(i);
    }
}
