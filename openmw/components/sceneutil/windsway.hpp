// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SCENEUTIL_WINDSWAY_H
#define OPENMW_COMPONENTS_SCENEUTIL_WINDSWAY_H

#include <string_view>

namespace osg
{
    class Node;
}

namespace SceneUtil
{
    /// OT3-1253: gives a freshly loaded plant its sway: how far each vertex moves in the wind, in units, as
    /// the third texture coordinate of unit 0, which no other shader reads (lib/util/windsway.glsl does).
    /// Anything that is not a plant that bends is left as it is. Call it last, on the template, before it is
    /// shared or compiled. Returns whether the model sways.
    bool addWindSway(osg::Node& model, std::string_view path);
}

#endif
