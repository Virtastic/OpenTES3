#ifndef GAME_MWWORLD_ROOMENTRY_H
#define GAME_MWWORLD_ROOMENTRY_H

#include <set>
#include <utility>

namespace MWWorld
{
    // MP (OT3-1063 finding 729): WHO HAS JUST COME IN, ON THE SIM PEER.
    //
    // MWScript's CellChanged is 1 for the frame after the player changed cell. The sim peer's own
    // body stands where it was put, and it holds many rooms at once, so there the question is
    // asked per room: has a player's body come into this room, where none was the frame before?
    // A friend who follows a second later is no new visit: scripts that calm or wake a
    // room's people on entry would do it again in the middle of the first one's fight.
    template <class Room>
    class RoomEntry
    {
    public:
        /// Once a frame: the loaded rooms that have a player's body in them now.
        void update(std::set<Room> occupied)
        {
            mEntered.clear();
            for (const Room& room : occupied)
                if (!mOccupied.contains(room))
                    mEntered.insert(room);
            mOccupied = std::move(occupied);
        }

        bool entered(const Room& room) const { return mEntered.contains(room); }

    private:
        std::set<Room> mOccupied;
        std::set<Room> mEntered;
    };
}

#endif
