// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
#ifndef OPENMW_MECHANICS_AVATARINDEX_H
#define OPENMW_MECHANICS_AVATARINDEX_H

#include <cstdint>
#include <vector>

namespace MWMechanics
{
    /// The players' bodies among the sim peer's actors (finding 613), kept so that a script asking
    /// for the nearest player, or a guard looking for a wanted one, does not walk every actor of
    /// every held cell to find them. The same bodies in the same order as that walk: rebuilt when
    /// the actor list or the avatar registry changed, never on a timer. ActorT is Actor (a stand-in
    /// in the host test): isInvalid(). The pointers live as long as the list's nodes, so whoever
    /// adds a node to the list or erases one calls listChanged().
    template <class ActorT>
    class AvatarIndex
    {
        std::vector<const ActorT*> mBodies;
        std::uint64_t mList = 1;
        std::uint64_t mBuiltList = 0;
        std::uint64_t mBuiltRegistry = 0;

    public:
        void listChanged() { ++mList; }

        /// Callers still skip isInvalid(): a body may be dropped without leaving the list yet.
        template <class List, class IsAvatar>
        const std::vector<const ActorT*>& bodies(const List& actors, std::uint64_t registry, IsAvatar&& isAvatar)
        {
            if (mBuiltList != mList || mBuiltRegistry != registry)
            {
                mBodies.clear();
                for (const ActorT& actor : actors)
                    if (!actor.isInvalid() && isAvatar(actor))
                        mBodies.push_back(&actor);
                mBuiltList = mList;
                mBuiltRegistry = registry;
            }
            return mBodies;
        }
    };
}

#endif
