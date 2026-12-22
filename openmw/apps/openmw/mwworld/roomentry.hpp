#ifndef GAME_MWWORLD_ROOMENTRY_H
#define GAME_MWWORLD_ROOMENTRY_H

#include <map>
#include <set>
#include <utility>
#include <vector>

namespace MWWorld
{
    // MP (OT3-1063 finding 729): WHO HAS JUST COME IN, ON THE SIM PEER.
    //
    // MWScript's CellChanged is 1 for the frame after the player changed cell. The sim peer's own
    // body stands where it was put, and it holds many rooms at once, so there the question is
    // asked per room: has a player's body come into this room, where none was the frame before?
    // A friend who follows a second later is no new visit: scripts that calm or wake a
    // room's people on entry would do it again in the middle of the first one's fight.
    //
    // Finding 1413: only a body that came from somewhere else comes in. A peer that starts with people
    // inside, a player who logs in inside, and a body built again for a new look all put a new body
    // into the room; in a game that is a save loaded there, where CellChanged is 0.
    template <class Room, class Body>
    class RoomEntry
    {
    public:
        struct Stands
        {
            Body mBody;
            Room mRoom; // or the piece of the outdoors
            bool mRuns; // a room that is loaded and whose scripts run
        };

        /// Once a frame: where every player's body stands now.
        void update(const std::vector<Stands>& bodies)
        {
            std::map<Body, From> now;
            std::set<Room> occupied;
            mEntered.clear();
            for (const Stands& s : bodies)
            {
                const auto known = mBodies.find(s.mBody);
                const bool cameIn = known != mBodies.end() && (known->second.mCameIn || known->second.mRoom != s.mRoom);
                now.emplace(s.mBody, From{ s.mRoom, cameIn });
                if (!s.mRuns)
                    continue;
                occupied.insert(s.mRoom);
                if (cameIn && !mOccupied.contains(s.mRoom))
                    mEntered.insert(s.mRoom);
            }
            mBodies = std::move(now);
            mOccupied = std::move(occupied);
        }

        bool entered(const Room& room) const { return mEntered.contains(room); }

    private:
        struct From
        {
            Room mRoom;
            bool mCameIn; // into this room or an earlier one: not where the body was made
        };
        std::map<Body, From> mBodies;
        std::set<Room> mOccupied;
        std::set<Room> mEntered;
    };
}

#endif
