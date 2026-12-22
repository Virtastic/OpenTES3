// Finding 1323: what each playing source was last told. OpenALOutput told every one its gain, pitch, position,
// direction and velocity at each sound update, moved or not; emscripten's AL works out a source's place anew for each
// of the last three (AL.updateSourceSpace), and all five cross into JavaScript. A source keeps what it was told, so
// only what is another value now is sent. Exact: no epsilon, nothing a player could hear. No OSG/OpenAL dependency:
// the host test compiles it alone.
#ifndef OPENMW_MWSOUND_SOURCETHROTTLE_H
#define OPENMW_MWSOUND_SOURCETHROTTLE_H

#include <unordered_map>

#include "listenerthrottle.hpp"

namespace MWSound
{
    class SourceThrottle
    {
        struct Sent
        {
            ListenerParam<1> mGain, mPitch;
            ListenerParam<3> mPos, mVel;
        };
        std::unordered_map<unsigned int, Sent> mSent;

    public:
        // `al` has gain(float), pitch(float), position(const float*), direction() (none) and velocity(const float*).
        template <class Al>
        void update(unsigned int source, float gain, float pitch, const float* pos, const float* vel, Al&& al)
        {
            const auto [it, fresh] = mSent.try_emplace(source);
            Sent& s = it->second;
            if (s.mGain.changed(&gain, 0.f))
                al.gain(gain);
            if (s.mPitch.changed(&pitch, 0.f))
                al.pitch(pitch);
            if (s.mPos.changed(pos, 0.f))
                al.position(pos);
            if (fresh)
                al.direction();
            if (s.mVel.changed(vel, 0.f))
                al.velocity(vel);
        }

        // The source was set up for another sound: it is told everything again.
        void forget(unsigned int source) { mSent.erase(source); }
        void clear() { mSent.clear(); }
    };
}

#endif
