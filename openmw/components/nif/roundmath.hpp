#ifndef OPENMW_COMPONENTS_NIF_ROUNDMATH_HPP
#define OPENMW_COMPONENTS_NIF_ROUNDMATH_HPP

#include <array>
#include <cmath>

/// What smoothnormals.cpp (OT3-1123) and roundshape.cpp (OT3-2501) measure a round profile with.
namespace Nif::Round
{
    struct D3
    {
        double x = 0, y = 0, z = 0;
    };
    inline D3 operator+(const D3& a, const D3& b) { return { a.x + b.x, a.y + b.y, a.z + b.z }; }
    inline D3 operator-(const D3& a, const D3& b) { return { a.x - b.x, a.y - b.y, a.z - b.z }; }
    inline D3 operator*(const D3& a, double s) { return { a.x * s, a.y * s, a.z * s }; }
    inline double dot(const D3& a, const D3& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
    inline D3 cross(const D3& a, const D3& b)
    {
        return { a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x };
    }
    inline double length(const D3& a) { return std::sqrt(dot(a, a)); }
    inline D3 unit(const D3& a)
    {
        const double l = length(a);
        return l > 1e-12 ? a * (1 / l) : D3{};
    }

    // Normals this close (4 degrees) are one normal: the edge between them is shaded smoothly.
    inline constexpr double sSameNormal = 0.99756;
    // The next side along the profile must be alike: a chamfered beam has a wide side, then a narrow one.
    inline constexpr double sLengthRatio = 2.6;

    inline bool alike(double a, double b, double ratio)
    {
        return a > 0 && b > 0 && a <= b * ratio && b <= a * ratio;
    }

    /// A rotation times one scale, not mirrored.
    inline bool even(const std::array<double, 9>& m)
    {
        const auto column = [&](int a, int b) { return m[a] * m[b] + m[3 + a] * m[3 + b] + m[6 + a] * m[6 + b]; };
        const double s = column(0, 0), e = 1e-3 * s;
        const double det = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6])
            + m[2] * (m[3] * m[7] - m[4] * m[6]);
        return s > 1e-12 && det > 0 && std::abs(column(1, 1) - s) < e && std::abs(column(2, 2) - s) < e
            && std::abs(column(0, 1)) < e && std::abs(column(0, 2)) < e && std::abs(column(1, 2)) < e;
    }
}

#endif
