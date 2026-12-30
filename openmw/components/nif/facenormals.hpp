#ifndef OPENMW_COMPONENTS_NIF_FACENORMALS_HPP
#define OPENMW_COMPONENTS_NIF_FACENORMALS_HPP

#include <cstddef>
#include <string_view>
#include <vector>

#include <osg/Vec3f>

#include "roundshape.hpp"

namespace Nif
{
    struct NIFFile;

    /// OT3-2609: walls that shade flat, and edges that catch the light.
    ///
    /// Retail buildings are already bevelled: most outer corners have a narrow strip at 45 degrees. But the
    /// normals were averaged over wall and strip alike, so a wall is shaded as if it were a cushion and the strip
    /// does not stand out. This weighs each flat face by its size: a vertex between a wall and a strip takes the
    /// wall's normal, the whole turn falls on the strip, and the edge shows as an edge.
    ///
    /// Where two such faces of like size meet at more than 65 degrees and share their vertices (floor and wall,
    /// the sides of a plank), no normal can serve both: the vertex is given twice, once for each. That is the only
    /// thing added; no triangle is, and none moves.
    ///
    /// Otherwise what had one normal keeps one, over all shapes of the file, and what was split stays split. Where
    /// the faces are of like size and turn slowly (a column, an arch, a dome) nothing changes to speak of. A
    /// normal that is not some mean of its faces was made by hand and is left alone.
    struct WeighedShape
    {
        /// In the part's own space: one for each of its vertices, then one for each of mCopies.
        std::vector<osg::Vec3f> mNormals;
        /// The vertices to give once more, at the end of every per-vertex array.
        std::vector<unsigned short> mCopies;
        /// The triangles, as many and in the same order; empty when mCopies is.
        std::vector<unsigned short> mTriangles;
        bool empty() const { return mNormals.empty(); }
    };

    /// One result per part, in order; empty where nothing changed.
    std::vector<WeighedShape> weighFaceNormals(const std::vector<RoundPart>& parts);

    /// Whether a mesh is a building or part of one (VFS path: lowercase, forward slashes): exteriors, interiors and
    /// doors, but no rock, cave, tree, cloth or sign, and none of the kinds roundOutlines works on (it reads the normals).
    bool isBuilding(std::string_view path);

    /// weighFaceNormals on the drawn, opaque shapes of a building where nothing moves (standsStill). Collision,
    /// which reads the same file, gets the same triangles in the same places. Returns the number of shapes changed.
    std::size_t weighFileNormals(NIFFile& file);
}

#endif
