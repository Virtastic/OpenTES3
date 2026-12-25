#ifndef OPENMW_MWMP_SHOTLIFE_HPP
#define OPENMW_MWMP_SHOTLIFE_HPP

namespace MWMP
{
    // Finding 2656 (OT3-3603): WHEN A SHOT IN THE AIR IS GIVEN UP.
    //
    // The engine looks every two seconds and removes what is 72,000 units from the player. The simulator's own player
    // is parked in one spot outdoors, whoever plays wherever: every arrow and bolt far from it was taken out of the
    // air, and in rooms, which have coordinates of their own, often every one. So there the way is measured from where
    // the shot began: that stays, whoever dies or walks through a door. And nobody walks away from a bolt that stands
    // still there, so nothing flies longer than two minutes.
    constexpr float sShotFar = 72000.f;
    constexpr float sShotLasts = 120.f;

    /// `fromPlayer`, `fromStart`: squared distances. `seconds`: how long it has been in the air.
    inline bool shotIsGone(bool simPeer, float fromPlayer, float fromStart, float seconds)
    {
        if (!simPeer)
            return fromPlayer >= sShotFar * sShotFar;
        return fromStart >= sShotFar * sShotFar || seconds >= sShotLasts;
    }
}

#endif
