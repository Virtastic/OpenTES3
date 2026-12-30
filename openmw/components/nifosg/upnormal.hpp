// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef OPENMW_COMPONENTS_NIFOSG_UPNORMAL_H
#define OPENMW_COMPONENTS_NIFOSG_UPNORMAL_H

#include <array>
#include <cmath>

namespace NifOsg
{
    /// OT3-1320: the normal a model needs so that, turned by its own matrix as objects.vert turns it (gl_NormalMatrix), it points up in the
    /// world. modelView, view: osg matrices (a row vector times the matrix), or anything that reads like them. \return all 0: there is none
    template <class Matrix>
    std::array<float, 3> upNormal(const Matrix& modelView, const Matrix& view)
    {
        std::array<double, 3> up{};
        double length = 0;
        for (int i = 0; i < 3; ++i)
        {
            for (int j = 0; j < 3; ++j)
                up[i] += modelView(i, j) * view(2, j);
            length += up[i] * up[i];
        }
        length = std::sqrt(length);
        if (!(length > 1e-12))
            return {};
        return { static_cast<float>(up[0] / length), static_cast<float>(up[1] / length), static_cast<float>(up[2] / length) };
    }
}

#endif
