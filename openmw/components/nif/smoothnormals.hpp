#ifndef OPENMW_COMPONENTS_NIF_SMOOTHNORMALS_HPP
#define OPENMW_COMPONENTS_NIF_SMOOTHNORMALS_HPP

#include <cstddef>
#include <string_view>
#include <vector>

#include <osg/Vec2f>
#include <osg/Vec3f>

namespace Nif
{
    struct NIFFile;

    /// OT3-1123: smooths the shading of a round side whose sides were modelled with a normal each (the
    /// arched beams of common houses, the arched doors). An edge is smoothed only where the profile
    /// goes on: 8 to 50 degrees between two sides of like width, and past one of them another edge
    /// alike, bending the same way. A chamfer, a box and a rock stay hard. Never across a UV seam (the
    /// two sides' coordinates differ) or an edge other than between exactly two triangles; normals
    /// that were one before stay one. Changes `normals` only; returns how many. Adds no vertex.
    std::size_t smoothRoundNormals(const std::vector<osg::Vec3f>& vertices, std::vector<osg::Vec3f>& normals,
        const std::vector<osg::Vec2f>* uv, const std::vector<unsigned short>& triangles);

    /// Whether a mesh is of a kind that is hard on purpose (Dwemer, Daedric, ice, crystal, glass, rock).
    bool isHardStyle(std::string_view path);

    /// smoothRoundNormals on the drawn, opaque shapes of a file where nothing moves (standsStill) and that is
    /// not hard on purpose (isHardStyle). Normals only, which collision never reads. Returns the shapes changed.
    std::size_t smoothFileNormals(NIFFile& file);
}

#endif
