#ifndef OPENMW_MECHANICS_LEFTPACK_H
#define OPENMW_MECHANICS_LEFTPACK_H

namespace MWMechanics
{
    /// Multiplayer (finding 911): the crafting windows keep pointers to things in the pack, and the pack can
    /// change under an open window (a trade closed on the page, a take the server refused). Enchanted all the
    /// same, a sword given to a friend was there twice. True for a thing that is gone; an empty slot is not gone.
    template <class Ptr>
    bool leftPack(const Ptr& ptr)
    {
        return !ptr.isEmpty() && ptr.getCellRef().getCount() < 1;
    }

    /// Empties every slot whose thing is gone. True when there was one.
    template <class Slots>
    bool clearLeft(Slots& slots)
    {
        bool any = false;
        for (auto& slot : slots)
        {
            if (!leftPack(slot))
                continue;
            slot = {};
            any = true;
        }
        return any;
    }
}

#endif
