// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_RESOURCE_MAPPACK_HPP
#define OPENMW_COMPONENTS_RESOURCE_MAPPACK_HPP

#include <cstddef>
#include <cstdint>
#include <vector>

#include "mapworker.hpp"

namespace Resource
{
    /// OT3-2514: generated maps as bytes, for the browser to keep between two visits. A pack is a header
    /// (magic, version) and maps one after the other. Pure C++, tested on the host.
    ///
    /// Raise this when normalgen.cpp gives other bytes than before: mappack.test.ts fails until then. The
    /// material table, the level and the settings are in the version as well (GeneratedMaps).
    constexpr std::uint32_t kMapsVersion = 1;

    /// FNV-1a, to put a version together.
    std::uint32_t hashBytes(const void* data, std::size_t size, std::uint32_t seed = 2166136261u);

    struct StoredMap
    {
        MapDone mMap;
        int mOrigin = 0; ///< osg::Image::Origin of the diffuse
    };

    /// Appends a map; an empty pack gets its header first.
    void writeMap(std::vector<std::uint8_t>& pack, std::uint32_t version, const MapDone& map, int origin);

    /// Appends every map of the pack to `out`. False, with `out` as it was, when it is of another version, cut
    /// short or not a pack: the bytes come from a disk, so nothing in them is believed.
    bool readMaps(const std::uint8_t* pack, std::size_t size, std::uint32_t version, std::vector<StoredMap>& out);
}

#endif
