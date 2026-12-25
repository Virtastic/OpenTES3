#ifndef OPENMW_COMPONENTS_SCENEUTIL_WATERLAMPS_H
#define OPENMW_COMPONENTS_SCENEUTIL_WATERLAMPS_H

// OT3-1517 IW1: interior water lit by the nearest lamps instead of the fake interior sun. Pure (no OSG), so the
// host test compiles and runs it. water.cpp feeds it the light manager's per-view list each frame.

#include <algorithm>
#include <array>
#include <cstddef>
#include <vector>

namespace SceneUtil::WaterLamps
{
    constexpr std::size_t sMaxLamps = 4; // water.frag's loop bound; keep the two equal

    struct Lamp
    {
        float mViewX = 0.f, mViewY = 0.f, mViewZ = 0.f; // view-space centre (the shader's lighting space)
        float mWorldZ = 0.f; // world height, for the distance to the water plane
        float mRadius = 0.f;
        float mR = 0.f, mG = 0.f, mB = 0.f; // specular colour (already faded by the light manager)
    };

    struct Picked
    {
        std::size_t mCount = 0;
        std::array<Lamp, sMaxLamps> mLamps{};
    };

    // Off, exterior, or no lamp near the water: count 0 (exteriors and ?iwglint=0 keep the stock shader path).
    // Otherwise the 4 lamps nearest the camera whose sphere reaches the water plane, ordered the way the light
    // manager orders its own list (distance squared minus radius squared), ties kept in input order.
    inline Picked pick(const std::vector<Lamp>& lamps, float waterZ, bool interior, bool enabled)
    {
        Picked out;
        if (!enabled || !interior)
            return out;
        std::vector<const Lamp*> near;
        near.reserve(lamps.size());
        for (const Lamp& l : lamps)
        {
            const float dz = l.mWorldZ - waterZ;
            if (l.mRadius <= 0.f || (dz < 0.f ? -dz : dz) >= l.mRadius)
                continue;
            if (l.mR <= 0.f && l.mG <= 0.f && l.mB <= 0.f)
                continue;
            near.push_back(&l);
        }
        auto key = [](const Lamp* l) {
            return l->mViewX * l->mViewX + l->mViewY * l->mViewY + l->mViewZ * l->mViewZ - l->mRadius * l->mRadius;
        };
        std::stable_sort(near.begin(), near.end(), [&](const Lamp* a, const Lamp* b) { return key(a) < key(b); });
        out.mCount = std::min(near.size(), sMaxLamps);
        for (std::size_t i = 0; i < out.mCount; ++i)
            out.mLamps[i] = *near[i];
        return out;
    }
}

#endif
