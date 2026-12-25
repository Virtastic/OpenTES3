// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-2413 (finding 1320): what the cull's state graph costs when the StateSet above the scene is one of two that
// take turns, and when it stays one object. The real osgUtil::CullVisitor and StateGraph and the engine's
// SceneUtil::StateSetUpdater, on a scene shaped as a town: a root with frame uniforms, light lists that keep their
// StateSets (OT3-1513), meshes with a StateSet of their own. No GL. build.sh builds and runs it.
//
// Counted per frame, after a warm-up: state graph nodes made, heap allocations in the cull; and, frame by frame,
// that both ways draw the same meshes with the same uniform values.
#include <components/sceneutil/statesetupdater.hpp>
#include <components/stereo/stereomanager.hpp>

#include <osg/Geometry>
#include <osg/MatrixTransform>
#include <osgUtil/CullVisitor>
#include <osgUtil/UpdateVisitor>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <new>
#include <string>
#include <vector>

namespace
{
    std::size_t gAllocations = 0;
}
void* operator new(std::size_t n)
{
    ++gAllocations;
    if (void* p = std::malloc(n))
        return p;
    throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

// No stereo here (the updater's cull half asks).
namespace Stereo
{
    bool getStereo() { return false; }
    Manager& Manager::instance() { std::abort(); }
    Eye Manager::getEye(const osgUtil::CullVisitor*) const { std::abort(); }
}

namespace
{
    constexpr int kLists = 40, kMeshes = 800;

    // As SharedUniformStateUpdater and StateUpdater: values written every frame, some of them other ones.
    class FrameUniforms : public SceneUtil::StateSetUpdater
    {
        void setDefaults(osg::StateSet* s) override
        {
            for (const char* n : { "near", "far", "windSpeed", "osg_Fog_start" })
                s->addUniform(new osg::Uniform(n, 0.f));
        }
        void apply(osg::StateSet* s, osg::NodeVisitor* nv) override
        {
            s->getUniform("near")->set(1.f);
            s->getUniform("far")->set(8192.f);
            s->getUniform("windSpeed")->set(static_cast<float>(nv->getTraversalNumber()) * 0.25f);
            s->getUniform("osg_Fog_start")->set(static_cast<float>(nv->getTraversalNumber() / 3));
        }
    };

    struct Result
    {
        std::size_t nodes = 0, made = 0, allocations = 0;
        double ms = 0;
        std::vector<std::vector<std::string>> draws; // per frame, sorted
    };

    void walk(osgUtil::StateGraph& g, Result* count, std::vector<std::string>* draws, std::string path)
    {
        if (count)
        {
            ++count->nodes;
            if (!g.getUserData()) // a node made since the last walk
            {
                ++count->made;
                g.setUserData(new osg::Referenced);
            }
        }
        if (const osg::StateSet* s = g.getStateSet())
            for (const auto& [name, u] : s->getUniformList())
            {
                float v = 0;
                u.first->get(v);
                path += name + "=" + std::to_string(v) + ";";
            }
        if (draws)
            for (const auto& leaf : g._leaves)
                draws->push_back(path + leaf->getDrawable()->getName());
        for (auto& [set, child] : g._children)
            walk(*child, count, draws, path);
    }

    // `single`: the root's updater keeps one StateSet; `sun`: so does the one below it (LightManager's sun).
    Result run(bool single, bool sun, int frames)
    {
        osg::ref_ptr<osg::Group> root = new osg::Group;
        osg::ref_ptr<FrameUniforms> updater = new FrameUniforms;
        updater->setSingleBuffered(single);
        root->addUpdateCallback(updater);
        osg::ref_ptr<osg::Group> lit = new osg::Group;
        osg::ref_ptr<FrameUniforms> sunUpdater = new FrameUniforms;
        sunUpdater->setSingleBuffered(sun);
        lit->addUpdateCallback(sunUpdater);
        root->addChild(lit);
        std::vector<osg::ref_ptr<osg::Group>> lists;
        for (int i = 0; i < kLists; ++i)
        {
            lists.push_back(new osg::Group);
            lists.back()->getOrCreateStateSet()->addUniform(new osg::Uniform("PointLightCount", static_cast<float>(i)));
            lit->addChild(lists.back());
        }
        for (int i = 0; i < kMeshes; ++i)
        {
            osg::ref_ptr<osg::Geometry> g = new osg::Geometry;
            g->setName("mesh" + std::to_string(i));
            osg::ref_ptr<osg::Vec3Array> v = new osg::Vec3Array;
            v->push_back(osg::Vec3(-1, -1, -10));
            v->push_back(osg::Vec3(1, 1, -11));
            g->setVertexArray(v);
            g->addPrimitiveSet(new osg::DrawArrays(GL_TRIANGLES, 0, 2));
            g->getOrCreateStateSet()->addUniform(new osg::Uniform("alpha", static_cast<float>(i % 7)));
            lists[static_cast<std::size_t>(i % kLists)]->addChild(g);
        }
        osg::ref_ptr<osgUtil::StateGraph> graph = new osgUtil::StateGraph;
        osg::ref_ptr<osgUtil::RenderStage> stage = new osgUtil::RenderStage;
        osg::ref_ptr<osgUtil::CullVisitor> cv = osgUtil::CullVisitor::create();
        cv->setStateGraph(graph);
        cv->setRenderStage(stage);
        osg::ref_ptr<osgUtil::UpdateVisitor> update = new osgUtil::UpdateVisitor; // (it runs the callbacks)
        osg::ref_ptr<osg::Viewport> viewport = new osg::Viewport(0, 0, 1920, 1080);
        osg::ref_ptr<osg::RefMatrix> projection = new osg::RefMatrix;
        projection->makePerspective(60, 16.0 / 9.0, 1, 8192);
        osg::ref_ptr<osg::RefMatrix> view = new osg::RefMatrix;
        Result r;
        constexpr int kWarm = 8;
        for (int f = 0; f < kWarm + frames; ++f)
        {
            update->setTraversalNumber(static_cast<unsigned>(f));
            root->accept(*update);
            const std::size_t before = gAllocations;
            const auto t0 = std::chrono::steady_clock::now();
            // SceneView::cullStage
            cv->reset();
            cv->setTraversalNumber(static_cast<unsigned>(f));
            graph->clean();
            stage->reset();
            stage->setViewport(viewport);
            cv->pushViewport(viewport);
            cv->pushProjectionMatrix(projection);
            cv->pushModelViewMatrix(view, osg::Transform::ABSOLUTE_RF);
            root->accept(*cv);
            cv->popModelViewMatrix();
            cv->popProjectionMatrix();
            cv->popViewport();
            graph->prune();
            const auto t1 = std::chrono::steady_clock::now();
            const std::size_t made = gAllocations - before;
            if (f < kWarm)
            {
                Result warm;
                walk(*graph, &warm, nullptr, "");
                continue;
            }
            r.allocations += made;
            r.ms += std::chrono::duration<double, std::milli>(t1 - t0).count();
            r.draws.emplace_back();
            walk(*graph, &r, &r.draws.back(), "");
            std::sort(r.draws.back().begin(), r.draws.back().end());
        }
        return r;
    }
}

int main(int argc, char** argv)
{
    const int frames = argc > 1 ? std::atoi(argv[1]) : 200;
    const Result turns = run(false, false, frames), half = run(true, false, frames), one = run(true, true, frames);
    const double n = frames;
    std::printf("stategraph: %d meshes under %d light lists, %d frames\n", kMeshes, kLists, frames);
    std::printf("  two that take turns: nodes=%.0f made=%.0f allocations=%.0f a frame\n", turns.nodes / n, turns.made / n,
        turns.allocations / n);
    std::printf("  one of two levels:   nodes=%.0f made=%.0f allocations=%.0f a frame\n", half.nodes / n, half.made / n,
        half.allocations / n);
    std::printf("  one object:          nodes=%.0f made=%.0f allocations=%.0f a frame\n", one.nodes / n, one.made / n,
        one.allocations / n);
    std::printf("  cull time, one / two: %.2f\n", one.ms / turns.ms);
    for (int f = 0; f < frames; ++f)
        if (turns.draws[static_cast<std::size_t>(f)].size() != static_cast<std::size_t>(kMeshes)
            || turns.draws[static_cast<std::size_t>(f)] != one.draws[static_cast<std::size_t>(f)])
        {
            std::printf("FAIL: frame %d draws other meshes or uniform values\n", f);
            return 1;
        }
    // Not a comparison of two scenes without the updater: its uniforms are in every draw and move.
    if (turns.draws.front().front().find("windSpeed=") == std::string::npos || turns.draws.front() == turns.draws.back())
    {
        std::printf("FAIL: the frame uniforms are not in the draws\n");
        return 1;
    }
    if (one.made != 0)
    {
        std::printf("FAIL: a still scene under one object made %zu nodes\n", one.made);
        return 1;
    }
    std::printf("ok: the same draws and values in every frame\n");
    return 0;
}
