// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
#ifndef OPENMW_MWMP_PARTYMARKERS_H
#define OPENMW_MWMP_PARTYMARKERS_H

#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

// PARTY MEMBERS ON THE MAP (OT3-744, the follow-up of OT3-120's compass).
//
// player.lua turns each PartyUpdate (2 s) into the members to mark: name, world x/y, and the
// cell (exterior, or an interior's name). The map views draw them: the map window's local map
// and the HUD minimap (LocalMapBase) in the same interior or in any exterior, the world map for
// any exterior. They are NOT the player's own map notes (CustomMarkerCollection): those are
// saved with the game and edited by double-click, a party member is neither.
//
// Set from Lua (queued onto the main thread), read by the GUI on the main thread. The views
// note what they drew, which openmw.mp exposes for the scenarios (mp.partyMarkersDrawn).
namespace MWMP
{
    struct PartyMarker
    {
        std::string name;
        std::string cell; // interior name; empty for an exterior
        bool exterior = false;
        float x = 0.f;
        float y = 0.f;
    };

    void setPartyMarkers(std::vector<PartyMarker> markers);
    std::vector<PartyMarker> partyMarkers();
    // Bumped on every set: a view rebuilds its widgets only when this moved.
    std::uint32_t partyMarkersVersion();
    // A marker belongs on a local map showing this cell: an exterior one on any exterior, an
    // interior one in the interior of that name (case-insensitive).
    bool partyMarkerInCell(const PartyMarker& marker, bool activeExterior, std::string_view activeCellName);

    // What a view drew, for the scenarios: each marker's centre relative to the player arrow's,
    // in pixels, and the view's pixels per cell (0 where it does not apply).
    struct PartyMarkerDrawn
    {
        std::string name;
        float dx = 0.f;
        float dy = 0.f;
    };
    void notePartyMarkersDrawn(std::string_view view, std::vector<PartyMarkerDrawn> drawn, float cellPx);
    // false when the view has never drawn (closed since boot).
    bool partyMarkersDrawn(std::string_view view, std::vector<PartyMarkerDrawn>& drawn, float& cellPx);
}

#endif
