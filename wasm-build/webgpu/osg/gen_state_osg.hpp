// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part material, step 1 (docs/webgpu-engine/material.md): from the StateSets above a shape to its
// material, with the values, textures, samplers and shaders that today's path would hand to the card for the same shape.
//
// OSG's own stacks do the reading (a State that is never applied), so OVERRIDE, PROTECTED and the defines go by OSG's
// rules. What is not known here is refused: the shape, and with it its whole group, stays on the old path.
// Main thread only, outside of drawing. Never run in the engine yet.
#pragma once

#include "../wgpu_scene.hpp" // before OSG: its GL headers define names that wg_shadows.hpp uses for its own

#include "../gen/gen_material.hpp"

#include <osg/State>
#include <osg/ref_ptr>

#include <set>
#include <string>
#include <vector>

namespace osg
{
    class Geometry;
    class StateSet;
}
namespace omw::gen
{
    class Gpu;

    class StateReader
    {
    public:
        enum class Answer
        {
            Yes,
            NotYet, // ask again in a later frame: no frame was drawn yet, or a texture has nothing in it yet
            Never,
        };

        explicit StateReader(MaterialTable& table)
            : mTable(table)
        {
        }

        // What every shape of the scene stands under, from the topmost camera down to the scene root. Again after reread(). That
        // shadows put another StateSet there when they go on or off does not matter: only GL state, defines and the members of the
        // material's block are read from here, and theirs have none of these.
        void setBase(const std::vector<const osg::StateSet*>& base);

        // `chain`: from the claimed node down to the shape, both included; null entries are passed over. A handle with slot kNone:
        // not this one, `why` says whether to ask again. Every other handle goes back to MaterialTable::release() once.
        MaterialHandle acquire(
            const std::vector<const osg::StateSet*>& chain, const osg::Geometry& shape, Answer* why = nullptr);

        // The same for one pass of a TerrainDrawable: its own state set, then the pass's.
        MaterialHandle acquireGround(
            const std::vector<const osg::StateSet*>& chain, const osg::Geometry& shape, Answer* why = nullptr);

        // Without the table: what acquire() finds.
        Answer read(const std::vector<const osg::StateSet*>& chain, const osg::Geometry& shape, MaterialDesc& out,
            Surface surface = Surface::Solid);

        // ?wgen=check: the same shape as today's path just drew it. True: nothing differs that its shaders read. The first
        // difference of each kind goes to the log.
        bool check(MaterialHandle, const Gpu&, const OmwWgpu::DrawInputs&, const OmwWgpu::GlDrawState&, const std::string& vertexHash16,
            const std::string& fragmentHash16);
        // Of a piece of ground with several passes: the one that today's path just drew, told by its textures. kNone: none of them.
        MaterialHandle pick(const Group&, const OmwWgpu::DrawInputs&) const;

    private:
        Answer never(const std::string& why);
        Answer readPushed(const std::vector<const osg::StateSet*>& chain, MaterialDesc& out, Surface surface);
        MaterialHandle take(Answer, const MaterialDesc&, Answer* why);

        MaterialTable& mTable;
        std::vector<osg::ref_ptr<const osg::StateSet>> mBase;
        osg::ref_ptr<osg::State> mState; // never applied
        std::set<std::string> mSaid;
    };
}
