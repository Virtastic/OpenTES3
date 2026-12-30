// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#include "plumewind.hpp"

#include "particle.hpp"
#include "plumemath.hpp"

#include <osg/NodeVisitor>
#include <osg/StateSet>
#include <osg/Uniform>

#include <osgParticle/ModularProgram>
#include <osgParticle/ParticleSystem>

namespace NifOsg
{
    namespace
    {
        osg::Vec2f sWind;
        double sWindTime = 0.0;
        bool sWindKnown = false;

        class WindAffector : public osgParticle::Operator
        {
        public:
            WindAffector() = default;
            WindAffector(const WindAffector& copy, const osg::CopyOp& copyop)
                : osgParticle::Operator(copy, copyop)
            {
            }

            META_Object(NifOsg, WindAffector)

            void beginOperate(osgParticle::Program* program) override
            {
                const osg::Vec3d place = program->getLocalToWorldMatrix().getTrans();
                const PlumeMath::Push push = PlumeMath::push(
                    sWind.x(), sWind.y(), sWindTime, static_cast<float>(place.x()), static_cast<float>(place.y()));
                mPush = osg::Vec3f(push.mX, push.mY, 0.f);
                // Puffs live in the space of their object, which may be turned and scaled.
                if (program->getReferenceFrame() == osgParticle::ParticleProcessor::RELATIVE_RF)
                    mPush = osg::Matrix::transform3x3(mPush, program->getWorldToLocalMatrix());
            }

            void operate(osgParticle::Particle* particle, double dt) override
            {
                particle->addVelocity(mPush * static_cast<float>(dt));
            }

        private:
            osg::Vec3f mPush;
        };

        class SpreadAffector : public osgParticle::Operator
        {
        public:
            SpreadAffector() = default;
            SpreadAffector(const SpreadAffector& copy, const osg::CopyOp& copyop)
                : osgParticle::Operator(copy, copyop)
            {
            }

            META_Object(NifOsg, SpreadAffector)

            void beginOperate(osgParticle::Program* program) override
            {
                mSize = program->getParticleSystem()->getDefaultParticleTemplate().getSizeRange().minimum;
                auto* particles = dynamic_cast<ParticleSystem*>(program->getParticleSystem());
                mLongStep = particles && particles->getRest().isLongStep();
            }

            void operate(osgParticle::Particle* particle, double dt) override
            {
                // OT3-1720: a step that makes up for skipped ones is drawn as it ends.
                const double age = particle->getAge() + (mLongStep ? dt : 0.0);
                const float size = PlumeMath::puffSize(
                    mSize, static_cast<float>(age), static_cast<float>(particle->getLifeTime()));
                particle->setSizeRange(osgParticle::rangef(size, size));
            }

        private:
            float mSize = 0.f;
            bool mLongStep = false;
        };

        class WindPlumeVisitor : public osg::NodeVisitor
        {
        public:
            WindPlumeVisitor()
                : osg::NodeVisitor(osg::NodeVisitor::TRAVERSE_ALL_CHILDREN)
            {
            }

            void apply(osg::Node& node) override
            {
                // The program is this object's own; its operators belong to every clone of the model.
                if (auto* program = dynamic_cast<osgParticle::ModularProgram*>(&node))
                {
                    for (int i = program->numOperators(); i-- > 0;)
                        if (dynamic_cast<GrowFadeAffector*>(program->getOperator(i)))
                            program->removeOperator(i);
                    program->addOperator(new SpreadAffector);
                    program->addOperator(new WindAffector);
                }
                else if (auto* particles = dynamic_cast<osgParticle::ParticleSystem*>(&node))
                    softenFor(*particles);
                traverse(node);
            }

        private:
            // The soft edge at walls and roofs (lib/particle/soft.glsl) is as deep as a puff is large: now as the largest.
            // The state belongs to every clone of the model.
            static void softenFor(osgParticle::ParticleSystem& particles)
            {
                const osg::StateSet* old = particles.getStateSet();
                if (!old || !old->getUniform("particleSize"))
                    return;
                const float size = particles.getDefaultParticleTemplate().getSizeRange().maximum;
                osg::ref_ptr<osg::StateSet> stateset = new osg::StateSet(*old, osg::CopyOp::SHALLOW_COPY);
                stateset->addUniform(new osg::Uniform("particleSize", PlumeMath::puffSize(size, 1.f, 1.f)));
                particles.setStateSet(stateset);
            }
        };
    }

    void setPlumeWind(const osg::Vec2f& wind, double time, float dt)
    {
        sWind = sWindKnown ? osg::Vec2f(PlumeMath::follow(sWind.x(), wind.x(), dt), PlumeMath::follow(sWind.y(), wind.y(), dt))
                           : wind;
        sWindTime = time;
        sWindKnown = true;
    }

    void windPlume(osg::Node& object)
    {
        WindPlumeVisitor visitor;
        object.accept(visitor);
    }
}
