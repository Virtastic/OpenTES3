// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// UA1 (OT3-1510), step 2: the WebGL2 render leaf. OSG's RenderLeaf::render (3.6.5) with the leaf's
// StateSet applied by FastUniformState::applyFast (fast_uniforms.hpp): the uniform tail walks the
// merged stack by name id and applies each uniform through a slot per (program, name id), so the
// getUniformLocation string search and the std::map walk of State::applyUniformList go (pass 105's
// plan, about 2.5-3 ms a frame on the Dec 1 views). The matrices and OSG's builtin matrix uniforms are
// OSG's own (WebGL2 draws with them; only the WebGPU leaf drops them).
//
// Step 2: built and linked, never called. omw_gl_fastleaf_start (step 3: the page, on WebGL2 unless
// ?glleaf=0 or __omwGlLeaf === false, before main() makes the viewer) makes GlCullVisitor the cull
// visitor prototype, so every SceneView's leaves are GlRenderLeaf.
//
// The slots' epoch is the program link count (wg_glquiet.hpp LinkCounter, the same static counter the
// WebGPU bridge uses: installing it twice on one GLExtensions wraps once). Debug::DebugCustomDraw
// clears a program's last-applied list without a link (PerContextProgram::resetAppliedUniforms, which
// would leave the slots' entry pointers dangling), so a leaf drawing one moves the epoch after the draw.
#include "../wg_glquiet.hpp"
#include "../wg_leaf.hpp"
#include "../wg_perf.hpp"
#include "fast_uniforms.hpp"

#include <osg/GLExtensions>
#include <osg/RenderInfo>
#include <osg/State>
#include <osgUtil/CullVisitor>
#include <osgUtil/RenderLeaf>
#include <osgUtil/StateGraph>

#include <emscripten.h>

#include <cstdio>
#include <cstring>
#include <typeinfo>

namespace
{
    omw::wg::glquiet::LinkCounter<osg::GLExtensions> gGlLinks;
    omw::wg::perf::OwnerSlots<omw::wg::leaf::AppliedSlot<omw::fastuniforms::AppliedEntry>> gGlSlots;
    bool gGlLeafOn = false;

    // FastUniformState's hooks on WebGL2: the slots and the GL call, nothing else.
    struct GlUniformHooks
    {
        decltype(gGlSlots.of(nullptr, 0)) owner;

        explicit GlUniformHooks(const osg::Program::PerContextProgram* pcp)
            : owner(gGlSlots.of(pcp, gGlLinks.links()))
        {
        }
        omw::wg::leaf::AppliedSlot<omw::fastuniforms::AppliedEntry>& slot(unsigned id, bool& fresh)
        {
            return gGlSlots.in(owner, id, fresh);
        }
        void found() {}
        void issue(const osg::Uniform& u, const osg::GLExtensions* ext, int location) { u.apply(ext, location); }
    };

    // No members of its own: the osg::State the viewer made is used as one (as the bridge's FastState).
    using GlFastState = omw::fastuniforms::FastUniformState<GlUniformHooks>;
    static_assert(sizeof(GlFastState) == sizeof(osg::State));

    // Debug::DebugCustomDraw (META_Node(Debug, DebugCustomDraw)) by name: no openmw/ header needed.
    bool clearsAppliedUniforms(const osg::Drawable& d)
    {
        return std::strcmp(d.className(), "DebugCustomDraw") == 0 && std::strcmp(d.libraryName(), "Debug") == 0;
    }

    // osgUtil::RenderLeaf::render (OSG 3.6.5, src/osgUtil/RenderLeaf.cpp:20) with state.apply(StateSet*)
    // replaced by applyFast. Everything else, in the same order.
    class GlRenderLeaf final : public osgUtil::RenderLeaf
    {
    public:
        GlRenderLeaf()
            : osgUtil::RenderLeaf(nullptr, nullptr, nullptr)
        {
        }

        void render(osg::RenderInfo& renderInfo, osgUtil::RenderLeaf* previous) override
        {
            osg::State& state = *renderInfo.getState();
            if (state.getAbortRendering())
                return;
            if (!gGlLinks.installed())
                if (osg::GLExtensions* ext = osg::GLExtensions::Get(state.getContextID(), false))
                    if (gGlLinks.install(*ext) || gGlLinks.installed())
                        std::printf("[gl] uniform applies: per-program slots on (program links counted)\n");
            if (!gGlLinks.installed())
            {
                osgUtil::RenderLeaf::render(renderInfo, previous); // no epoch, no slots: OSG's
                return;
            }
            GlFastState& fast = static_cast<GlFastState&>(state);
            state.applyProjectionMatrix(_projection.get());
            state.applyModelViewMatrix(_modelview.get());
            if (previous)
            {
                osgUtil::StateGraph* prev_rg = previous->_parent;
                osgUtil::StateGraph* prev_rg_parent = prev_rg->_parent;
                osgUtil::StateGraph* rg = _parent;
                if (prev_rg_parent != rg->_parent)
                {
                    osgUtil::StateGraph::moveStateGraph(state, prev_rg_parent, rg->_parent);
                    fast.applyFast(rg->getStateSet());
                }
                else if (rg != prev_rg)
                    fast.applyFast(rg->getStateSet());
            }
            else
            {
                osgUtil::StateGraph::moveStateGraph(state, nullptr, _parent->_parent);
                fast.applyFast(_parent->getStateSet());
            }
            if (state.getUseModelViewAndProjectionUniforms())
                state.applyModelViewAndProjectionUniformsIfRequired();
            _drawable->draw(renderInfo);
            if (clearsAppliedUniforms(*_drawable))
                omw::wg::glquiet::LinkCounter<osg::GLExtensions>::bump();
            if (_dynamic)
                state.decrementDynamicObjectCount();
        }
    };

    // The bridge's RecordingCullVisitor::reset leaf swap, alone: every leaf the visitor hands out is a
    // GlRenderLeaf (topped up to a quarter more than the last cull used; a plain leaf OSG made past the
    // end last time is replaced, the StateGraphs that still hold it free it).
    class GlCullVisitor : public osgUtil::CullVisitor
    {
    public:
        GlCullVisitor() = default;
        GlCullVisitor(const GlCullVisitor& o)
            : osg::Object(o)
            , osgUtil::CullVisitor(o)
        {
        }

        osgUtil::CullVisitor* clone() const override { return new GlCullVisitor(*this); }

        void reset() override
        {
            const std::size_t used = _currentReuseRenderLeafIndex;
            osgUtil::CullVisitor::reset();
            auto& list = _reuseRenderLeafList;
            for (std::size_t i = mGlLeaves; i < list.size(); ++i)
                if (typeid(*list[i]) != typeid(GlRenderLeaf))
                    list[i] = new GlRenderLeaf;
            const std::size_t want = used + used / 4 + 64;
            while (list.size() < want)
                list.push_back(new GlRenderLeaf);
            mGlLeaves = list.size();
        }

    private:
        std::size_t mGlLeaves = 0; // _reuseRenderLeafList[0, mGlLeaves) are GlRenderLeaf
    };
}

extern "C"
{
    // 1 when the WebGL2 leaf is on (now or already), 0 when it cannot be: another renderer's cull
    // visitor (the WebGPU bridge's RecordingCullVisitor) is the prototype. Must run before main()
    // creates the viewer (SceneView clones the prototype then). Step 2: nothing calls it.
    EMSCRIPTEN_KEEPALIVE int omw_gl_fastleaf_start()
    {
        if (gGlLeafOn)
            return 1;
        osg::ref_ptr<osgUtil::CullVisitor>& proto = osgUtil::CullVisitor::prototype();
        if (proto.valid() && typeid(*proto) != typeid(osgUtil::CullVisitor))
            return 0;
        proto = new GlCullVisitor;
        gGlLeafOn = true;
        std::printf("[gl] draw traversal: WebGL2 fast leaves (uniform applies through per-program slots; "
                    "?glleaf=0 for OSG's)\n");
        return 1;
    }
}
