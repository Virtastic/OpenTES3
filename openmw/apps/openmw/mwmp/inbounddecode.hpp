// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
#ifndef MWMP_INBOUNDDECODE_H
#define MWMP_INBOUNDDECODE_H

#include <cstddef>
#include <cstdint>
#include <map>
#include <string>
#include <string_view>
#include <tuple>

namespace MWMP
{
    // OT3-745: the decode of one inbound server frame, taken out of NetManager::pumpInboundToLua
    // so that it depends on nothing in the engine (no socket, no Lua state, no LuaEvents) and a
    // fuzz target (apps/mwmp_fuzz) can link it alone. pumpInboundToLua calls it per frame and
    // turns the result into a Lua global event; the behaviour is the one the pump had inline.

    // One Lua global event: "MP_<name>" and its LSER body (components/lua/serialization format).
    struct InboundEvent
    {
        std::string mName;
        std::string mBody;
    };

    enum class InboundResult
    {
        Event, // `out` holds the event to deliver
        Stale, // a movement-family frame at or below the last seq seen: dropped, not counted
        Malformed, // bad envelope, size, type or event name: dropped and counted (Stats::mMalformed)
    };

    // A bare string as an LSER body (FORMAT_VERSION 0, short or long string form).
    std::string lserString(std::string_view str);

    // Finding 1518: AFTER A STOP, ONLY THE POSES A COPY STILL HAS USE FOR. While the page stands still (a door on a slow
    // computer, a file) the poses of everybody in view go on coming, and the first frame after it worked through all of
    // them. A copy keeps its last sPosesKept (interp.lua MAX_SNAPSHOTS), so every older one was thrown away unseen.
    // Call it from the newest frame to the oldest: takes out of a PlayerMoveBatch or an ActorMoveBatch the poses of
    // whoever has that many newer ones, returns how many, and leaves a batch of none for one that has nothing left.
    // Any other frame, and one whose size is not right, stays as it is.
    class PoseBacklog
    {
    public:
        static constexpr int sPosesKept = 16;
        std::size_t trim(bool isText, std::string& frame);

    private:
        std::map<std::tuple<std::uint16_t, std::uint32_t, std::uint64_t>, int> mSeen; // type, epoch, who
    };

    // Decodes one frame. `isText`: a session-tier text frame (handed on as MP_SessionJson).
    // `lastMoveSeqIn` is the movement family's stale-drop watermark; it is read and advanced
    // exactly as the pump did (a newer seq advances it even when the rest of the frame is bad).
    InboundResult decodeInbound(bool isText, std::string_view frame, uint32_t& lastMoveSeqIn, InboundEvent& out);
}

#endif // MWMP_INBOUNDDECODE_H
