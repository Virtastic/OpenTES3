#ifndef OPENMW_COMPONENTS_SCENEUTIL_SUNGATE_H
#define OPENMW_COMPONENTS_SCENEUTIL_SUNGATE_H

// OT3-1187 (O2): decides when the exterior shadow pass is skipped because the weather has no direct
// sun. Input: the sun's directness, the weather's interpolated Glare_View (1 in clear weather, 0 in
// Overcast, Rain, Thunderstorm, Ashstorm, Blight, Snow, Blizzard). During a transition the value is
// already interpolated between the two weathers, so a transition towards a sunny weather raises it
// and the shadows are back before the sun is visible. Hysteresis: off below kOff, on again from kOn,
// unchanged between, so a value that hovers around one threshold never flaps. No dependencies, so a
// host g++ builds the test (wasm-build/sungate-hosttest/test.cpp).

namespace SceneUtil
{
    struct SunShadowGate
    {
        static constexpr float kOff = 0.02f;
        static constexpr float kOn = 0.05f;

        bool mSuppressed = false;

        // Returns the new state (true = skip the shadow pass).
        bool update(float directness)
        {
            if (directness < kOff)
                mSuppressed = true;
            else if (directness >= kOn)
                mSuppressed = false;
            return mSuppressed;
        }
    };
}

#endif
