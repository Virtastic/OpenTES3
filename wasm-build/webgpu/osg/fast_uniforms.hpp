// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// UA1 (OT3-1510), step 1: the OSG-generic half of the WebGPU leaf's uniform path, moved out of
// osg_wgpu_bridge.cpp unchanged so a WebGL2 leaf can use it too. What is here knows only OSG 3.6.5:
//   - appliedListOf: PerContextProgram::_lastAppliedUniformList (protected), handed out by an explicit
//     instantiation in fast_uniforms.cpp (access is not checked there), so openmw/ and OSG stay unpatched;
//   - FastUniformState<Hooks>: State::apply(const StateSet*) (applyFast, copied from deps/src/osg
//     State.cpp 3.6.5) whose uniform tail walks the merged stack by name id (wg_leaf.hpp MergeById) and
//     applies each uniform through a slot per (program, name id) (wg_leaf.hpp applyThrough).
// What the renderer adds is the Hooks class, built once per applyUniformsFast call with the program:
//   Hooks(const osg::Program::PerContextProgram* pcp)        the call's set-up (slots owner, epoch, ...)
//   Slot& slot(unsigned id, bool& fresh)                     the (pcp, id) slot (wg_leaf.hpp AppliedSlot)
//   void found()                                             a getUniformLocation search was made
//   void issue(const osg::Uniform&, const osg::GLExtensions*, int location)   the GL call, u.apply(ext, location)
// The WebGPU bridge's hooks (WgUniformHooks) keep its keep-replay, its location generations and its count
// of the leaf's applies; a WebGL2 leaf's hooks need only slots and the call.
#pragma once

#include "../wg_leaf.hpp"

#include <osg/Program>
#include <osg/State>
#include <osg/StateSet>
#include <osg/Uniform>

#include <algorithm>
#include <map>
#include <type_traits>
#include <utility>

namespace omw::fastuniforms
{
    // OT3-248: what the GL program last received per uniform location (Program.cpp
    // PerContextProgram::apply(const Uniform&)), i.e. GL's own per-program uniform state. The type is
    // PerContextProgram::LastAppliedUniformList (protected, so spelled out; fast_uniforms.cpp
    // static_asserts that it is the member's type).
    using AppliedUniformList = std::map<unsigned int, std::pair<osg::ref_ptr<const osg::Uniform>, unsigned int>>;
    using AppliedEntry = AppliedUniformList::mapped_type;

    // The program's last-applied list (PerContextProgram::_lastAppliedUniformList). Defined in
    // fast_uniforms.cpp, the one TU that holds the explicit instantiation reaching the protected member
    // (UA1 step 2: two TUs with the same explicit instantiation definition would be ill-formed NDR,
    // [temp.spec.general]/5). Outside FastUniformState: osg::State::get<T> would hide it.
    AppliedUniformList& appliedListOf(const osg::Program::PerContextProgram* pcp);

    template <class Hooks>
    struct FastUniformState : osg::State
    {
        // PerContextProgram::apply for each uniform of the merged stack (`list`: the StateSet's; null:
        // the stack alone, State::applyUniformMap), through the per-(program, name id) slots.
        void applyUniformsFast(const osg::StateSet::UniformList* list)
        {
            const osg::Program::PerContextProgram* pcp = _lastAppliedProgramObject;
            if (!pcp)
                return;
            Hooks hooks(pcp);
            AppliedUniformList& applied = appliedListOf(pcp);
            const osg::GLExtensions* ext = _glExtensions.get();
            auto apply = [&](const osg::Uniform& u) {
                bool fresh = false;
                const unsigned id = u.getNameID();
                auto& slot = hooks.slot(id, fresh);
                omw::wg::leaf::applyThrough(
                    slot, fresh, u,
                    [&] {
                        hooks.found();
                        return static_cast<int>(pcp->getUniformLocation(id));
                    },
                    [&](int location) -> AppliedEntry& { return applied[static_cast<unsigned int>(location)]; },
                    [&](int location) { hooks.issue(u, ext, location); });
            };
            static omw::wg::leaf::MergeById byId;
            if (list)
                byId.merge(_uniformMap, *list, osg::StateAttribute::OVERRIDE, osg::StateAttribute::PROTECTED, apply);
            else
                omw::wg::leaf::mergeUniformMap(_uniformMap, apply);
        }

        // State::apply(const StateSet*) (OSG 3.6.5), its uniforms through applyUniformsFast.
        void applyFast(const osg::StateSet* dstate)
        {
            if (!dstate)
            {
                apply(); // OSG's (a leaf graph without a StateSet: no such graph in OpenMW's frame)
                return;
            }
            if (_checkGLErrors == ONCE_PER_ATTRIBUTE)
                checkGLErrors("start of State::apply(StateSet*)");
            _stateStateStack.push_back(dstate);
            _currentShaderCompositionUniformList.clear();

            const osg::StateSet::TextureModeList& ds_textureModeList = dstate->getTextureModeList();
            const osg::StateSet::TextureAttributeList& ds_textureAttributeList = dstate->getTextureAttributeList();
            unsigned int unitMax = std::max(static_cast<unsigned int>(ds_textureModeList.size()),
                static_cast<unsigned int>(ds_textureAttributeList.size()));
            unitMax = std::max(unitMax, static_cast<unsigned int>(_textureModeMapList.size()));
            unitMax = std::max(unitMax, static_cast<unsigned int>(_textureAttributeMapList.size()));
            for (unsigned int unit = 0; unit < unitMax; ++unit)
            {
                if (unit < ds_textureModeList.size())
                    applyModeListOnTexUnit(unit, getOrCreateTextureModeMap(unit), ds_textureModeList[unit]);
                else if (unit < _textureModeMapList.size())
                    applyModeMapOnTexUnit(unit, _textureModeMapList[unit]);

                if (unit < ds_textureAttributeList.size())
                    applyAttributeListOnTexUnit(unit, getOrCreateTextureAttributeMap(unit), ds_textureAttributeList[unit]);
                else if (unit < _textureAttributeMapList.size())
                    applyAttributeMapOnTexUnit(unit, _textureAttributeMapList[unit]);
            }

            const osg::Program::PerContextProgram* previousLastAppliedProgramObject = _lastAppliedProgramObject;

            applyModeList(_modeMap, dstate->getModeList());
            pushDefineList(_defineMap, dstate->getDefineList());
            applyAttributeList(_attributeMap, dstate->getAttributeList());

            if ((_lastAppliedProgramObject != nullptr) && (previousLastAppliedProgramObject == _lastAppliedProgramObject)
                && _defineMap.changed)
                _lastAppliedProgramObject->getProgram()->apply(*this);

            if (_shaderCompositionEnabled)
            {
                if (previousLastAppliedProgramObject == _lastAppliedProgramObject || _lastAppliedProgramObject == nullptr)
                    applyShaderComposition();
            }

            if (dstate->getUniformList().empty())
            {
                if (_currentShaderCompositionUniformList.empty())
                    applyUniformsFast(nullptr);
                else
                    applyUniformsFast(&_currentShaderCompositionUniformList);
            }
            else
            {
                if (_currentShaderCompositionUniformList.empty())
                    applyUniformsFast(&dstate->getUniformList());
                else
                {
                    _currentShaderCompositionUniformList.insert(
                        dstate->getUniformList().begin(), dstate->getUniformList().end());
                    applyUniformsFast(&_currentShaderCompositionUniformList);
                }
            }

            popDefineList(_defineMap, dstate->getDefineList());
            _stateStateStack.pop_back();
            if (_checkGLErrors == ONCE_PER_ATTRIBUTE)
                checkGLErrors("end of State::apply(StateSet*)");
        }
    };
}
