#ifndef OPENMW_MWMP_FRIENDLYFIRE_HPP
#define OPENMW_MWMP_FRIENDLYFIRE_HPP

#include <vector>

// OT3-1063 (finding 018): A FRIEND'S STRAY BLOW ON YOUR COMPANION.
//
// Vanilla forgives a follower the first three blows of its leader (MWMechanics::friendlyHit: it
// complains, "hit", and fights only from the 4th). In single player nobody else fights beside it.
// With friends, the other members of the leader's party do, and one stray swing of theirs (at the
// mudcrab the companion is also fighting) was an assault on the companion: the crime, the
// companion and every follower beside it fighting the friend, and on a unique content actor a fork
// (scripts/mp/forkrule.lua) whose copy then died for the whole party, a quest companion lost.
//
// A blow of a member of the leader's party is a friendly hit, as the leader's own is. It is never
// counted on the follower's own counter: the leader's grace stays the leader's, so a friend's blows
// can never make the companion turn on its leader. Finding 525: nor on the friend. A friend's 4th
// blow turned it as the leader's does; a summon or companion of a party member now never fights a
// member of that party, however many blows land (mwmp/playersides.hpp).
namespace MWMP
{
    enum class FriendlyBy
    {
        None, // not a friendly hit: vanilla's assault and fight
        Leader, // the follower follows or escorts the attacker: vanilla's own counter
        Party, // it follows or escorts a member of the attacker's party: never turns it
    };

    // `attackerLeads`: the target sides with the attacker (vanilla's test). `attackerParty`: the
    // attacker's party id (0 or less = none). `leaderParties`: the party ids of the OTHER players
    // whose avatars the target sides with.
    inline FriendlyBy friendlyBy(bool attackerLeads, int attackerParty, const std::vector<int>& leaderParties)
    {
        if (attackerLeads)
            return FriendlyBy::Leader;
        if (attackerParty <= 0)
            return FriendlyBy::None;
        for (const int party : leaderParties)
            if (party == attackerParty)
                return FriendlyBy::Party;
        return FriendlyBy::None;
    }
}

#endif
