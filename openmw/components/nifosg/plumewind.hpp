// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_NIFOSG_PLUMEWIND_H
#define OPENMW_COMPONENTS_NIFOSG_PLUMEWIND_H

#include <osg/Vec2f>

namespace osg
{
    class Node;
}

namespace NifOsg
{
    /// The wind over all smoke, once a frame. \param wind its direction, as long as the weather's wind speed
    /// (MWRender::SkyManager::getBaseWindSpeed); eased here. \param time the frame's simulation time
    void setPlumeWind(const osg::Vec2f& wind, double time, float dt);

    /// OT3-1337, OT3-1342: the smoke of this one object bends with the wind and spreads as it rises, where the original
    /// shrinks every puff to nothing. The model it was cloned from stays as it was, and with it the smoke indoors.
    void windPlume(osg::Node& object);
}

#endif
