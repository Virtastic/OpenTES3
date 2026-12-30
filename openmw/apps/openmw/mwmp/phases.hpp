#ifndef OPENMW_MWMP_PHASES_H
#define OPENMW_MWMP_PHASES_H

#include <cstddef>
#include <string>
#include <vector>

#include <components/esm3/refnum.hpp>

#include "phasemask.hpp"

// PHASE TAGS ON THE SIM PEER (OT3-206/207/208, phasing-deep-dive #peer).
//
// The server keeps a base cell plus one overlay per phase key, and each player sees the
// version that matches their key. The peer simulates ONE copy of the cell, so it loads the
// base refs and every active overlay's refs side by side and tags each ref with the phase
// keys it is PRESENT in. A ref with no tag is a base ref present in every phase -- which is
// every ref in every unphased cell, so nothing here changes anything until the server sends
// a tag.
//
// Tags are interned to bits of a PhaseMask (phasemask.hpp, 256 bits) so the physics threads can
// test two objects with a few ANDs (mwphysics/phasefilter.hpp). An empty mask is "untagged": it
// meets everything. Two tagged objects meet when they share a phase. Past PhaseMask::sBits keys
// live at once a key shares a bit with another (hashed), and the two phases then collide with
// each other, never a hole. The server's cap (phase/budget.ts ENGINE_PHASE_BITS) stays below it.
//
// Main thread only (Lua bindings, mechanics). Physics reads the mask cached on its PtrHolder.
namespace MWMP
{
    /** True when two masks share a phase, or either is untagged. */
    constexpr bool phaseMasksMeet(const PhaseMask& a, const PhaseMask& b)
    {
        return !a.any() || !b.any() || a.intersects(b);
    }

    /** Tag a ref with the phase keys it is present in; an empty list clears the tag (base).
     *  Returns the ref's new mask. */
    PhaseMask setRefPhases(ESM::RefNum ref, const std::vector<std::string>& keys);

    /** The keys a ref is tagged with, sorted; empty for an untagged (base) ref. */
    std::vector<std::string> refPhases(ESM::RefNum ref);

    /** OT3-2475: whether scripts/mp/ghosts.lua tagged the ref as a ghost (its GHOST_PHASE). */
    bool isGhostRef(ESM::RefNum ref);

    /** The ref's mask; empty when untagged. */
    PhaseMask phaseMaskOf(ESM::RefNum ref);

    /** True when the two refs can see each other (share a phase, or either is untagged). */
    bool phasesMeet(ESM::RefNum a, ESM::RefNum b);

    /** How many refs carry a tag (OT3-80 measurement; 0 on an unphased world). */
    std::size_t phasedRefCount();

    /** Finding 2533: the most keys in use at one time since this was last asked (keys, not bits: past PhaseMask::sBits two
     *  share one). For the simulator's line "phase marks in use". */
    std::size_t takeMostPhaseKeys();

    /** OT3-562: WHICH PHASE'S COPY AN EXPLICIT REFERENCE READS (sim peer). A variant
     *  (scripts/mp/variants.lua) is a runtime copy of a content actor, same record id, that only
     *  phase K sees; the fight with a forked NPC X happens on it. A script that names X by id
     *  ("X"->GetHealth, GetAttacked, GetTarget) found whichever copy the cell search met first.
     *  variants.lua registers each copy with its original and the players whose fight it is
     *  (the row's combat / struck / follow); mwscript/ref.cpp resolves a read made for one of
     *  them (the running script's causer) to their copy, and every other read to the original. */
    void setVariantOf(ESM::RefNum variant, ESM::RefNum original, const std::vector<int>& players);
    void forgetVariant(ESM::RefNum variant);
    bool hasVariants();
    /** The original a variant copies; an unset RefNum when `ref` is not a registered variant. */
    ESM::RefNum variantOriginal(ESM::RefNum ref);
    /** The copy of `original` registered for `playerId`; an unset RefNum when none (or id <= 0). */
    ESM::RefNum variantForPlayer(ESM::RefNum original, int playerId);
    /** OT3-562 (the two gaps): the copy of `original` in the phase `reader` stands in, read by its
     *  tags. `reader` is a phase-tagged body: the causer's avatar (tagged with its player's phase,
     *  OT3-207), so a phase member who never struck X (a party member) reads the phase's copy; or
     *  the object whose script runs with no causer (a copy's own every-frame script naming itself
     *  by id). Unset when `reader` is untagged, when it still sees the original (their masks
     *  meet), or when no registered copy shares a phase with it. */
    ESM::RefNum variantInPhaseOf(ESM::RefNum original, ESM::RefNum reader);

    /** Finding 1449: every registered copy of `original`, in the order of their RefNums. */
    std::vector<ESM::RefNum> variantsOf(ESM::RefNum original);

    /** Forget every tag (and every registered variant) -- session loss. */
    void clearPhases();
}

#endif
