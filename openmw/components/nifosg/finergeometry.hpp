#ifndef OPENMW_COMPONENTS_NIFOSG_FINERGEOMETRY_H
#define OPENMW_COMPONENTS_NIFOSG_FINERGEOMETRY_H

#include <osg/Node>
#include <osg/ref_ptr>

#include <components/nif/finershape.hpp>

namespace NifOsg
{
    /// OT3-2612: gives this one instance of a model the finer form of its shapes (components/nif/finershape.hpp).
    /// The meshes it shares with the template and with everybody else's instance are not touched: it gets
    /// geometries of its own, with the same state. Skinned or morphed models stay as they are, and so do particles.
    /// The last few models are remembered, so taking the same thing out again costs nothing.
    /// @return the instance; another node than given where the model is nothing but one geometry
    osg::ref_ptr<osg::Node> showFiner(osg::ref_ptr<osg::Node> instance, const Nif::FinerOptions& options);
}

#endif
