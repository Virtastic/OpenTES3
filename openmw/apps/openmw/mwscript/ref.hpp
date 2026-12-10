#ifndef GAME_MWSCRIPT_REF_H
#define GAME_MWSCRIPT_REF_H

#include "../mwworld/ptr.hpp"

namespace Interpreter
{
    class Runtime;
}

namespace MWScript
{
    struct ExplicitRef
    {
        static constexpr bool implicit = false;

        MWWorld::Ptr operator()(Interpreter::Runtime& runtime, bool required = true, bool activeOnly = false) const;
    };

    struct ImplicitRef
    {
        static constexpr bool implicit = true;

        MWWorld::Ptr operator()(Interpreter::Runtime& runtime, bool required = true, bool activeOnly = false) const;
    };

    // OT3-562 / finding 297: on the sim peer, the body of a forked object a script names by id: the
    // copy of the running script's causer (or of `reader`'s phase), else the shared original.
    // Elsewhere `found` unchanged. Finding 298: `followFight` (member-variable READS only) lets a
    // living shared actor's causer-less read follow the avatar it fights; writes and "X"-> actions
    // pass false and land on the shared original.
    MWWorld::Ptr phaseView(const MWWorld::Ptr& found, const MWWorld::Ptr& reader, bool followFight);
}

#endif
