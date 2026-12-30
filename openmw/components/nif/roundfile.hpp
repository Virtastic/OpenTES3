#ifndef OPENMW_COMPONENTS_NIF_ROUNDFILE_HPP
#define OPENMW_COMPONENTS_NIF_ROUNDFILE_HPP

#include <cstddef>
#include <unordered_map>

#include "roundshape.hpp"

namespace Nif
{
    struct NIFFile;
    struct NiGeometry;

    /// The finer shapes of one file, for the renderer only: the file itself, which the collision builder
    /// reads too, is not changed.
    using RoundedFile = std::unordered_map<const NiGeometry*, RoundedShape>;

    /// OT3-2501: roundOutlines over the drawn shapes of a file, together, in the root's space. Empty for a
    /// file with a controller, skin, particles or light (what moves keeps its vertices), a kind that stays as
    /// it is (mayRound) and one of more than 6000 triangles. Leaf cards, shapes used twice, mirrored or
    /// unevenly scaled ones and those under a billboard or switch take no new vertex, and their edges hold.
    RoundedFile roundFile(const NIFFile& file);

    std::size_t addedVertices(const RoundedFile& rounded);
}

#endif
