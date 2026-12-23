#ifndef OPENMW_MWMP_ITEMSCRIPT_HPP
#define OPENMW_MWMP_ITEMSCRIPT_HPP

#include <string_view>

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

    /** Finding 1451: the scripts that say "worn" or "not worn" anew every frame, whoever wears another
     *  one: the two Wraithguards (one global between them), the Bal Molagmer glove, the Redoran council
     *  helm, Trueflame (takes its light away), Therana's skirt. Each number is one mark; 0 is none.
     *  Lower case. The uniforms' scripts remember that it was their piece and need no rule. */
    constexpr int wornMark(std::string_view script)
    {
        if (script == "wraithguardscript" || script == "ouch_wraithguard")
            return 1;
        if (script == "glovescript")
            return 2;
        if (script == "disguisedarmor")
            return 3;
        if (script == "bladescript")
            return 4;
        if (script == "theranaskirtscript")
            return 5;
        return 0;
    }

    /** ... and such a script on a thing the local player does not wear (on the ground, in a chest, a second
     *  one in the pack) keeps still while they wear one of the same mark: it would take the mark away. */
    constexpr bool markIsHeldByWorn(int itemMark, bool itemWorn, int wornMarkOfPlayer)
    {
        return itemMark != 0 && !itemWorn && itemMark == wornMarkOfPlayer;
    }
}

#endif
