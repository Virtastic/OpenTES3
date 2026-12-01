#ifndef OPENMW_MWMP_PUPPETGAIT_HPP
#define OPENMW_MWMP_PUPPETGAIT_HPP

#include <algorithm>

// OT3-1082: A CREATURE'S COPY MOVES AT ITS GAIT'S AVERAGE, NOT ITS ROOT MOTION.
//
// A creature walks and runs on its animation's root motion (character.cpp
// isMovementAnimationControlled), and some gaits are anything but even. The kwama forager's run is
// a leap: its root stands still for a quarter of each cycle, covers 152 u, and stands again; its
// walk stands for 0.93 s of a 1.47 s cycle and then scoots 21 u (Morrowind.bsa xkwama forager.kf).
// On the peer that is the truth, and the received stream carries it. On a client the copy plays the
// same gait at its own phase, so it stood still for most of a second while the peer's forager leapt
// toward the player and then leapt itself, and the aim was a body width off (s171 on a3dfd333:
// lag-tolerant p90 95 u, every failing run a forager; scribs and mudcrabs, whose gaits are even,
// track within 14 u).
//
// So a creature puppet in a movement state is moved at the average speed its gait would carry it,
// uniformly, along the steered direction: the animation still plays (its speed still follows the
// commanded speed), only the root's lumps are left out. The stream's own lumps reach it through
// puppet.lua's steering, in step with the peer's.
//
// The average: vanilla plays a non-flying creature's movement animation at (formula speed / the
// WALK animation's velocity), whichever gait it plays (character.cpp refreshMovementAnims), so a run
// covers formula speed x runVelocity / walkVelocity. For the kwama forager that is 142.5 / 14.7, a
// run 9.7 times its formula speed; for a scrib 1.75, for a mudcrab 1.94. puppet.lua's steering
// divides by the same top speed (mp.gaitSpeedScale), or it would ask for 9.7 times what it means.
namespace MWMP
{
    // The factor from a creature's formula speed to the average speed of the gait it plays. 1 for a
    // flier (its animation is scaled to its own velocity) or when either velocity is unknown.
    inline float creatureGaitScale(bool flies, float walkVelocity, float gaitVelocity)
    {
        if (flies || !(walkVelocity > 1.f) || !(gaitVelocity > 1.f))
            return 1.f;
        return gaitVelocity / walkVelocity;
    }

    // The factor that turns a creature puppet's commanded local movement (direction x formula speed,
    // the `vec` character.cpp hands the physics when movement is not animation-controlled) into the
    // movement it gets, or 0 to keep the root motion.
    // - In a scaled movement state: its gait's average (currentVelocity / movementAnimSpeed), less
    //   what character.cpp already folded into the actor's scale for an animation it could not play
    //   fast enough (`scaleComp`, speedMult over 10).
    // - In NO movement state while commanded to move: 1, the commanded vector itself. A creature with
    //   no animation for that direction (the kwama forager has no walkback, runleft or runright) gets
    //   no movement state at all and stood where it was while the peer's body, the stream, stepped
    //   back; with nothing commanded the vector is zero, as the idle's root motion is.
    // - Root motion stays for anything else: not a creature puppet, a hit or death reaction or a
    //   knockdown (their root motion is the reaction), a jump, a movement animation played unscaled
    //   (a swimmer's fallback) or one with no velocity.
    inline float puppetGaitScale(bool creaturePuppet, bool moving, bool adjusted, bool hasMovement, bool reacting,
        bool inJump, float currentVelocity, float movementAnimSpeed, float scaleComp)
    {
        if (!creaturePuppet || reacting || inJump)
            return 0.f;
        if (!moving)
            return 1.f;
        if (!adjusted || !hasMovement || !(currentVelocity > 1.f) || !(movementAnimSpeed > 1.f))
            return 0.f;
        return currentVelocity / movementAnimSpeed / std::max(1.f, scaleComp);
    }
}

#endif
