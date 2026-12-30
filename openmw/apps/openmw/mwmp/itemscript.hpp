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
     *  helm, Trueflame (takes its light away), Therana's skirt.
     *  Lower case. The uniforms' scripts remember that it was their piece and need no rule. */
    struct WornMark
    {
        std::string_view mScript;
        unsigned mMark; // one bit each
    };
    inline constexpr WornMark sWornMarks[] = {
        { "wraithguardscript", 1 },
        { "ouch_wraithguard", 1 },
        { "glovescript", 2 },
        { "disguisedarmor", 4 },
        { "bladescript", 8 },
        { "theranaskirtscript", 16 },
    };

    /** ... and such a script on a thing the local player does not wear (on the ground, in a chest, a second
     *  one in the pack) keeps still while they wear one of the same mark: it would take the mark away. */
    constexpr bool markIsHeldByWorn(unsigned itemMark, bool itemWorn, unsigned wornMarks)
    {
        return (itemMark & wornMarks) != 0 && !itemWorn;
    }

    /** Finding 2907: the scripts of a thing that are about the PLACE where it lies. Tarhiel's journal lets him fall and
     *  cries out on the player once somebody is near, and remembers that it did. The original keeps that memory wherever
     *  the journal goes; a journal the network makes anew (a trader's goods, a chest, a friend's body, a drop) has none,
     *  so the shop it lay in heard the cry, and he fell outside Seyda Neen. Lower case. */
    inline constexpr std::string_view sScriptsOfAPlace[] = { "fallingscript" };
    /** `lies`: it is the thing of the game's own files, lying where they put it. */
    constexpr bool placeScriptRuns(bool lies)
    {
        return lies;
    }
}

#endif
