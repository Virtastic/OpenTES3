#ifndef OPENMW_COMPONENTS_SCENEUTIL_LIGHTCUT_H
#define OPENMW_COMPONENTS_SCENEUTIL_LIGHTCUT_H

// OT3-1071: the stable per-object light cut.
//
// An object (a mesh, a terrain chunk, an object-paging chunk) is lit by at most `max lights` point
// lights (one uniform array, the per-object path; WebGL2 and the WebGPU renderer share it). When
// more lights reach its bound, some must be cut. Upstream sorted the candidates by
// radius / distance^2 from the bound's CENTRE. A terrain or paging chunk is one object, and the
// quadtree splits and merges chunks as the player walks, so the centre jumps by up to half a cell
// and the winners change with it: a lamp pool that comes and goes as you walk past it. Two lamps of
// nearly the same score also swapped from frame to frame as the view moved by a float's rounding.
//
// The cut here is:
//   1. keyed by the gap between the light and the nearest point of the bound, in units of the
//      light's reach (0 for a light whose centre lies inside the bound). A lamp in the middle of a
//      wall has gap 0 whether the wall is in a whole-cell or a half-cell chunk, so it wins (or loses)
//      the same way in both. Ties break by the larger reach, then the lower light id: a total order
//      that depends on neither the chunk's centre nor the order the lights arrive in;
//   2. held: a light that was in this object's list last frame keeps its place unless a newcomer
//      beats it by a margin (kHoldFactor, kHoldSlack), so near-equal lamps no longer flip.
//
// Header-only and free of OSG so a host test can pin it (wasm-build/lightcut-hosttest).

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace SceneUtil::LightCut
{
    /// A candidate light: its sphere of influence (view or world space, the same space as the bound).
    struct Light
    {
        float x, y, z;
        float reach; // radius x light radius multiplier
        int id;
    };

    /// The object's bounding sphere.
    struct Bound
    {
        float x, y, z;
        float radius;
    };

    /// A held light keeps its place against a newcomer whose gap is not below gap / kHoldFactor - kHoldSlack.
    constexpr float kHoldFactor = 1.25f;
    constexpr float kHoldSlack = 0.02f;

    /// The gap between the light's centre and the nearest point of the bound, over the light's reach.
    /// 0 when the centre lies inside the bound; below 1 for every light that reaches the bound.
    inline float gap(const Bound& bound, const Light& light)
    {
        const float dx = light.x - bound.x;
        const float dy = light.y - bound.y;
        const float dz = light.z - bound.z;
        const float outside = std::max(0.f, std::sqrt(dx * dx + dy * dy + dz * dz) - bound.radius);
        return light.reach > 0.f ? outside / light.reach : (outside > 0.f ? 1e30f : 0.f);
    }

    /// Picks at most `maxLights` of `lights` for an object with `bound`. `held` is the sorted list of
    /// the light ids this object used last frame (empty for none). Writes the indices of the winners
    /// into `out`, ordered by light id, so one set of lights always gives one list (and one cached
    /// StateSet). When everything fits, every light wins.
    inline void select(const Bound& bound, const std::vector<Light>& lights, std::size_t maxLights,
        const std::vector<int>& held, std::vector<std::size_t>& out)
    {
        out.clear();
        out.reserve(lights.size());
        for (std::size_t i = 0; i < lights.size(); ++i)
            out.push_back(i);

        if (lights.size() > maxLights)
        {
            struct Ranked
            {
                float key;
                bool held;
            };
            std::vector<Ranked> rank(lights.size());
            for (std::size_t i = 0; i < lights.size(); ++i)
            {
                const bool wasHeld = std::binary_search(held.begin(), held.end(), lights[i].id);
                const float g = gap(bound, lights[i]);
                rank[i] = { wasHeld ? g / kHoldFactor - kHoldSlack : g, wasHeld };
            }
            const auto better = [&](std::size_t a, std::size_t b) {
                if (rank[a].key != rank[b].key)
                    return rank[a].key < rank[b].key;
                if (rank[a].held != rank[b].held)
                    return rank[a].held;
                if (lights[a].reach != lights[b].reach)
                    return lights[a].reach > lights[b].reach;
                return lights[a].id < lights[b].id;
            };
            std::nth_element(out.begin(), out.begin() + static_cast<std::ptrdiff_t>(maxLights), out.end(), better);
            out.resize(maxLights);
        }

        std::sort(out.begin(), out.end(), [&](std::size_t a, std::size_t b) { return lights[a].id < lights[b].id; });
    }
}

#endif
