// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// See gen_frame_osg.hpp.
#include "gen_frame_osg.hpp"

#include "gen_bridge.hpp"

#include <components/sceneutil/lightmanager.hpp>

#include <osg/FrameStamp>
#include <osg/Light>
#include <osg/State>
#include <osgUtil/CullVisitor>
#include <osgUtil/RenderStage>

namespace omw::gen
{
    namespace GB = OmwWgpu::GenBridge;

    void lampsInReach(osgUtil::CullVisitor& cv, SceneUtil::LightManager& lamps, std::vector<LightNow>& out)
    {
        out.clear();
        const std::size_t frame = cv.getTraversalNumber();
        // Made once per camera and frame, by whoever asks first; the fade is applied to the lights as it is made.
        const auto& bounds
            = lamps.getLightsInViewSpace(&cv, cv.getCurrentRenderStage()->getInitialViewMatrix(), frame);
        for (const auto& bound : bounds)
        {
            SceneUtil::LightSource* source = bound.mLightSource;
            const osg::Light* light = source->getLight(frame);
            LightNow now;
            const auto copy = [](const osg::Vec4f& from, float (&to)[3]) {
                for (int i = 0; i < 3; ++i)
                    to[i] = from[i];
            };
            copy(light->getPosition(), now.position); // world space: LightSource keeps it so
            copy(light->getAmbient(), now.ambient);
            copy(light->getDiffuse(), now.diffuse);
            copy(light->getSpecular(), now.specular);
            now.constant = light->getConstantAttenuation();
            now.linear = light->getLinearAttenuation();
            now.quadratic = light->getQuadraticAttenuation();
            now.radius = source->getRadius() * lamps.getPointLightRadiusMultiplier();
            now.id = source->getId();
            if (light->getDiffuse().x() < 0.f || light->getAmbient().x() < 0.f) // (the second: OT3-1249, it darkens softly)
                now.flags |= Light_Negative;
            if (source->getEmpty())
                now.flags |= Light_NoModel;
            out.push_back(now);
        }
    }

    void frameValues(osg::State& state, const OmwWgpu::PassConvention& convention, FrameValues& out)
    {
        out.missing.clear();
        float projection[16];
        const auto ask = [&](std::string_view name, const float*& values, std::size_t& count) {
            OmwWgpu::UniformValue v;
            if (!GB::stateValue(state, name, v) || !v.floats)
            {
                out.missing.append(out.missing.empty() ? "" : " ").append(name);
                return false;
            }
            values = v.floats;
            count = v.count;
            if (name == "projectionMatrix" && v.count >= 16)
            {
                float gl[16];
                std::copy(v.floats, v.floats + 16, gl);
                GB::remapProjection(state, convention, gl, projection);
                values = projection;
            }
            return true;
        };
        fillFrame(kFrameMembers, out.block, kFrameFloats, ask);
        fillFrame(kFrame2Members, reinterpret_cast<float*>(&out.block2), sizeof(GpuFrameBlock2) / sizeof(float), ask);
    }

    void passMaps(osg::State& state, OmwWgpu::GenAccess& scene, PassMapViews& out)
    {
        using OmwWgpu::TextureDim;
        using OmwWgpu::TextureSample;
        constexpr std::string_view names[3] = { "shadowTexture0", "shadowTexture1", "sky" };
        for (int i = 0; i < 3; ++i)
            scene.passMap(GB::stateTexture(state, names[i]), TextureDim::D2,
                i < 2 ? TextureSample::Depth : TextureSample::Float, names[i], out.view[i], out.smp[i]);
    }
}
