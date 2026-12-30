#ifndef OPENMW_COMPONENTS_NIF_DRAWNSHAPES_HPP
#define OPENMW_COMPONENTS_NIF_DRAWNSHAPES_HPP

#include <array>
#include <vector>

namespace Nif
{
    struct NIFFile;
    struct NiTriShape;

    /// A NiTriShape the renderer draws, with its place in the file.
    struct DrawnShape
    {
        NiTriShape* mShape;
        std::array<double, 9> mRotation; // to the root's space: row-major rotation times scale, then translation
        std::array<double, 3> mTranslation;
        bool mAlpha; // blended or alpha tested
        bool mFixed; // under a billboard, switch or LOD node, mirrored, unevenly scaled, or its data is used twice
    };

    /// Whether nothing in the file can move or light its vertices: a Morrowind file without a controller,
    /// skin, particles or dynamic effect.
    bool standsStill(const NIFFile& file);

    /// The drawn NiTriShapes with vertices and data: not collision, hidden shapes, shadows or editor markers.
    std::vector<DrawnShape> drawnShapes(const NIFFile& file);
}

#endif
