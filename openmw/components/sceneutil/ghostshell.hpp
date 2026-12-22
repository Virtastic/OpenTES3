// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2475: a ghost (somebody at another stage of a quest) is drawn as ONE see-through shape. Blending its
// parts one over the other shows the arm behind the chest, the teeth and every layer of clothes. So near the eye
// its parts are drawn twice in a row in the see-through bin: first all of them into the depth buffer only, then
// all of them in colour, where only the nearest surface passes. Free of OSG, so server/test/cleanghosts.test.ts
// runs it with stand-ins shaped as osgUtil's.
#ifndef OPENMW_COMPONENTS_SCENEUTIL_GHOSTSHELL_H
#define OPENMW_COMPONENTS_SCENEUTIL_GHOSTSHELL_H

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <limits>
#include <type_traits>
#include <vector>

namespace SceneUtil
{
    /// Beyond this (units) a person is some 70 pixels tall at 1080p, and the parts nearest first are clean enough.
    constexpr float sGhostShellRange = 1800.f;
    /// More ghosts than this in one view get the parts nearest first too: the draws added stay bounded.
    constexpr unsigned sGhostShellsPerView = 8;

    /// How much of a ghost somebody is, 0 to 1. ghosts.lua fades by a local Chameleon up to 75, and takes a
    /// player's ghost tag off when the fade out begins: until the magnitude stops falling he is still one.
    class GhostFade
    {
    public:
        float update(bool tagged, float chameleon)
        {
            if (tagged)
                mSteady = 0;
            else if (mAmount > 0.f)
                mSteady = chameleon < mChameleon ? 0 : mSteady + 1;
            mChameleon = chameleon;
            const bool ghost = tagged || (mAmount > 0.f && mSteady < 3);
            mAmount = ghost ? std::clamp(chameleon / 75.f, 0.f, 1.f) : 0.f;
            return mAmount;
        }

    private:
        float mAmount = 0.f;
        float mChameleon = 0.f;
        int mSteady = 0;
    };

    enum class GhostPart
    {
        Body, ///< clothes, skin, hair, weapon, shield: part of the shape
        Over, ///< writes no depth or adds light (a spell's shell round the body): after the shape
        Apart, ///< particles: where their own distance puts them
    };

    namespace GhostShellDetail
    {
        template <class Graph, class Leaf>
        struct Part
        {
            Graph* graph;
            Leaf* leaf;
            float distance;
        };

        template <class Graph, class Parts>
        void collect(Graph& graph, const void* depthOnly, Parts& out)
        {
            if (static_cast<const void*>(graph.getStateSet()) == depthOnly)
                return;
            for (auto& leaf : graph._leaves)
                out.push_back({ &graph, &*leaf, leaf->_depth });
            for (auto& child : graph._children)
                collect(*child.second, depthOnly, out);
        }

        // What the sorted bin draws next after something at `distance`: as good as the same place. Less, also behind
        // the eye: a friend who stands around it has his middle there, and the parts before it must keep their order.
        inline float next(float distance)
        {
            return std::nextafter(distance, -std::numeric_limits<float>::infinity());
        }
    }

    /// Orders what one ghost put into the see-through bin (sorted by _depth, the farthest drawn first).
    /// `visitor`'s current StateGraph is `ghost`, the one of the ghost's own StateSet, and its parts have just been
    /// culled. `kindOf(graph, leaf)` gives the GhostPart. With `twice` each body part also gets a leaf under
    /// `depthOnly`, drawn before all the colours. Returns the leaves added.
    template <class Visitor, class Graph, class StateSet, class KindOf>
    std::size_t layGhostShell(Visitor& visitor, Graph& ghost, const StateSet& depthOnly, bool twice, KindOf&& kindOf)
    {
        using Leaf = std::remove_reference_t<decltype(*ghost._leaves.front())>;
        std::vector<GhostShellDetail::Part<Graph, Leaf>> all, body, over;
        GhostShellDetail::collect(ghost, &depthOnly, all);
        for (const auto& part : all)
        {
            const GhostPart kind = kindOf(*part.graph, *part.leaf);
            if (kind != GhostPart::Apart)
                (kind == GhostPart::Body ? body : over).push_back(part);
        }
        if (body.empty())
            return 0;
        const auto nearer = [](const auto& a, const auto& b) { return a.distance < b.distance; };
        std::stable_sort(body.begin(), body.end(), nearer);
        std::stable_sort(over.begin(), over.end(), [&](const auto& a, const auto& b) { return nearer(b, a); });
        // Twice: the soft edge of a hair card (not in the depth) must find the head already drawn. Once: the
        // nearest part first keeps the ones behind it out.
        if (twice)
            std::reverse(body.begin(), body.end());

        // the whole ghost at the distance of its middle, against everything else that is see-through
        float at = 0.f;
        for (const auto& part : body)
            at += part.distance / static_cast<float>(body.size());

        if (twice)
        {
            std::vector<const StateSet*> path;
            for (const auto& part : body)
            {
                path.clear();
                for (Graph* graph = part.graph; graph != &ghost; graph = graph->_parent)
                    path.push_back(graph->getStateSet());
                for (auto set = path.rbegin(); set != path.rend(); ++set)
                    visitor.pushStateSet(*set);
                visitor.pushStateSet(&depthOnly);
                visitor.addDrawableAndDepth(&*part.leaf->_drawable, &*part.leaf->_modelview, at);
                for (std::size_t i = 0; i <= path.size(); ++i)
                    visitor.popStateSet();
                at = GhostShellDetail::next(at);
            }
        }
        for (auto* parts : { &body, &over })
            for (const auto& part : *parts)
            {
                part.leaf->_depth = at;
                at = GhostShellDetail::next(at);
            }
        return twice ? body.size() : 0;
    }
}

#endif
