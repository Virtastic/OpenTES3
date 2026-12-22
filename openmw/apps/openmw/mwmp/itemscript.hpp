#ifndef OPENMW_MWMP_ITEMSCRIPT_HPP
#define OPENMW_MWMP_ITEMSCRIPT_HPP

namespace MWMP
{
    /** Finding 533: does an item's local script run in this engine, given who holds the item?
     *
     *  Retail item scripts read OnPCEquip, which the engine sets only on the LOCAL player's items, and
     *  several write a global from its "not equipped" branch every frame: wraithguardScript sets
     *  wraithguardEquipped to 0, gloveScript TGglove, disguisedArmor WearingHelmHHDA. The game has one
     *  of each, so nobody else ever wore one. A friend does: their copy, on this client's puppet of
     *  them, wrote 0 over the player's own 1, and ouch_sunder / ouch_keening then took 50-125 health a
     *  second from a player who was wearing Wraithguard. The friend's own client runs that script. */
    constexpr bool itemScriptRunsHere(bool client, bool heldByPlayerPuppet)
    {
        return !client || !heldByPlayerPuppet;
    }
}

#endif
