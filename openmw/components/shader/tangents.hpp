// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_SHADER_TANGENTS_H
#define OPENMW_COMPONENTS_SHADER_TANGENTS_H

#include <cmath>
#include <cstddef>

namespace Shader
{
    /// OT3-3422: osgUtil::TangentSpaceGenerator leaves a tangent of no length at a vertex all of whose triangles are a
    /// line or a point on the texture (or lie mirrored and cancel out). The vertex shader normalises it: every pixel of
    /// those triangles gets a normal that is no number, and the PBR highlight carries that into the picture.
    /// Such a tangent becomes any direction across the vertex normal, as if the texture lay unturned there; the
    /// painted relief has no direction at that vertex anyway. A tangent with a length is left as it is.
    /// No OSG type by name, so that the host test compiles it alone (wasm-build/tangents-hosttest).
    template <class Tangent, class Normal>
    bool mendTangent(Tangent& tangent, const Normal* normal)
    {
        const double length2 = double(tangent.x()) * tangent.x() + double(tangent.y()) * tangent.y()
            + double(tangent.z()) * tangent.z();
        if (length2 > 1e-8 && length2 < 1e8)
            return false;
        double n[3] = { 0, 0, 0 };
        if (normal != nullptr)
        {
            n[0] = normal->x();
            n[1] = normal->y();
            n[2] = normal->z();
        }
        // The axis the normal leans on least, less its share along the normal: never short.
        std::size_t axis = 0;
        for (std::size_t i = 1; i < 3; ++i)
            if (std::abs(n[i]) < std::abs(n[axis]))
                axis = i;
        const double normal2 = n[0] * n[0] + n[1] * n[1] + n[2] * n[2];
        double t[3] = { 0, 0, 0 };
        t[axis] = 1;
        if (normal2 > 1e-8 && normal2 < 1e8)
            for (std::size_t i = 0; i < 3; ++i)
                t[i] -= n[axis] * n[i] / normal2;
        const double length = std::sqrt(t[0] * t[0] + t[1] * t[1] + t[2] * t[2]);
        tangent = Tangent(static_cast<float>(t[0] / length), static_cast<float>(t[1] / length),
            static_cast<float>(t[2] / length), 1.f);
        return true;
    }

    /// Every tangent of a mesh; `normals` may be null or shorter. How many were mended.
    template <class Tangents, class Normals>
    std::size_t mendTangents(Tangents& tangents, const Normals* normals)
    {
        std::size_t mended = 0;
        for (std::size_t i = 0; i < tangents.size(); ++i)
            mended += mendTangent(tangents[i], normals != nullptr && i < normals->size() ? &(*normals)[i] : nullptr);
        return mended;
    }
}

#endif
