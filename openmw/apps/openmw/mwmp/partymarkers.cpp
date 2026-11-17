// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
#include "partymarkers.hpp"

#include <map>
#include <mutex>
#include <utility>

#include <components/misc/strings/algorithm.hpp>

namespace
{
    struct View
    {
        std::vector<MWMP::PartyMarkerDrawn> drawn;
        float cellPx = 0.f;
    };

    std::mutex sMutex;
    std::vector<MWMP::PartyMarker> sMarkers;
    std::uint32_t sVersion = 0;
    std::map<std::string, View, std::less<>> sViews;
}

namespace MWMP
{
    void setPartyMarkers(std::vector<PartyMarker> markers)
    {
        std::lock_guard<std::mutex> lock(sMutex);
        sMarkers = std::move(markers);
        ++sVersion;
    }

    std::vector<PartyMarker> partyMarkers()
    {
        std::lock_guard<std::mutex> lock(sMutex);
        return sMarkers;
    }

    std::uint32_t partyMarkersVersion()
    {
        std::lock_guard<std::mutex> lock(sMutex);
        return sVersion;
    }

    bool partyMarkerInCell(const PartyMarker& marker, bool activeExterior, std::string_view activeCellName)
    {
        if (marker.exterior != activeExterior)
            return false;
        return activeExterior || Misc::StringUtils::ciEqual(marker.cell, activeCellName);
    }

    void notePartyMarkersDrawn(std::string_view view, std::vector<PartyMarkerDrawn> drawn, float cellPx)
    {
        std::lock_guard<std::mutex> lock(sMutex);
        auto it = sViews.find(view);
        if (it == sViews.end())
            it = sViews.emplace(std::string(view), View{}).first;
        it->second.drawn = std::move(drawn);
        it->second.cellPx = cellPx;
    }

    bool partyMarkersDrawn(std::string_view view, std::vector<PartyMarkerDrawn>& drawn, float& cellPx)
    {
        std::lock_guard<std::mutex> lock(sMutex);
        const auto it = sViews.find(view);
        if (it == sViews.end())
            return false;
        drawn = it->second.drawn;
        cellPx = it->second.cellPx;
        return true;
    }
}
