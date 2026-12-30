// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
// OT3-745: the inbound frame decode, moved here verbatim from NetManager::pumpInboundToLua so it
// links without the engine (apps/mwmp_fuzz fuzzes it). Keep this file free of engine includes.
#include "inbounddecode.hpp"
#include "stride.hpp"

#include <cstddef>
#include <cstring>
#include <utility>

namespace MWMP
{
    namespace
    {
        template <typename T>
        T readLE(const uint8_t* p)
        {
            T v = 0;
            for (size_t i = 0; i < sizeof(T); ++i)
                v |= static_cast<T>(p[i]) << (8 * i);
            return v;
        }

        template <typename T>
        void appendLE(std::string& out, T v)
        {
            for (size_t i = 0; i < sizeof(T); ++i)
                out.push_back(static_cast<char>((v >> (8 * i)) & 0xff));
        }

        float readF32(const uint8_t* p)
        {
            uint32_t bits = readLE<uint32_t>(p);
            float v;
            std::memcpy(&v, &bits, sizeof(v));
            return v;
        }

        // LSER fragments for the batch bodies (serialization.cpp FORMAT_VERSION 0).
        void lserNumber(std::string& out, double v)
        {
            out.push_back(0x0); // NUMBER
            uint64_t bits;
            std::memcpy(&bits, &v, sizeof(bits));
            appendLE<uint64_t>(out, bits);
        }

        void lserShortString(std::string& out, std::string_view s)
        {
            out.push_back(static_cast<char>(0x20 | s.size())); // SHORT_STRING, size < 32
            out.append(s);
        }

        void lserKV(std::string& out, std::string_view key, double v)
        {
            lserShortString(out, key);
            lserNumber(out, v);
        }

        // Emit a RefNum userdata (LSER custom compact form 0b1SSSSTTT: typeName "o", 8-byte
        // payload = u32 index LE + i32 contentFile LE) so Lua resolves it to a GObject. This
        // is what the engine's BasicSerializer writes for object references.
        void lserRefNum(std::string& out, uint32_t index, int32_t contentFile)
        {
            out.push_back(static_cast<char>(0x80 | (8 << 3) | (1 - 1))); // dataSize 8, typeName len 1
            out.push_back('o');
            appendLE<uint32_t>(out, index);
            appendLE<int32_t>(out, contentFile);
        }

        void lserRefKV(std::string& out, std::string_view key, uint32_t index, int32_t contentFile)
        {
            lserShortString(out, key);
            lserRefNum(out, index, contentFile);
        }

        constexpr double sPi = 3.14159265358979323846;

        // PROTOCOL.md binary type registry (the same values as netmanager.cpp).
        constexpr uint16_t sTypeEvent = 0x0002;
        constexpr uint16_t sTypePlayerMoveBatch = 0x0101;
        constexpr uint16_t sTypeActorMoveBatch = 0x0200;
        constexpr uint16_t sTypePlayerInput = 0x0102; // S->peer with u16 id prefix
        constexpr uint16_t sTypePlayerStateBatch = 0x0103;
        constexpr size_t sMovePayload = 20; // f32 x,y,z + u16 yaw + u8 pitch,flags,animVel,counter
        constexpr size_t sInputPayload = 12; // u32 seq + i8 move,side + u16 yaw + u8 pitch,flags + u16 rsvd
        constexpr uint8_t sPoseStamped = 0x01; // pose byte 17 bit0: bytes 18-19 carry a sample time
    }

    std::string lserString(std::string_view str)
    {
        // Minimal LSER encoder for a bare string (components/lua/serialization.cpp FORMAT_VERSION 0):
        // version byte, then 0b001SSSSS short form (<32 bytes) or LONG_STRING 0x1 + u32 LE length.
        std::string out;
        out.push_back('\0'); // FORMAT_VERSION 0
        if (str.size() < 32)
            out.push_back(static_cast<char>(0x20 | str.size()));
        else
        {
            out.push_back(0x1); // LONG_STRING
            uint32_t size = static_cast<uint32_t>(str.size());
            for (int i = 0; i < 4; ++i)
                out.push_back(static_cast<char>((size >> (8 * i)) & 0xff));
        }
        out.append(str);
        return out;
    }

    std::size_t PoseBacklog::trim(bool isText, std::string& frame)
    {
        if (isText || frame.size() < 7)
            return 0;
        const uint8_t* p = reinterpret_cast<const uint8_t*>(frame.data());
        const uint16_t type = readLE<uint16_t>(p);
        const bool actors = type == sTypeActorMoveBatch;
        if (!actors && type != sTypePlayerMoveBatch)
            return 0;
        const std::size_t head = actors ? 11 : 7, who = actors ? 8 : 2, entry = who + sMovePayload;
        if (frame.size() < head)
            return 0;
        const std::size_t count = p[head - 1];
        if (frame.size() != head + count * entry)
            return 0;
        const uint32_t epoch = actors ? readLE<uint32_t>(p + 6) : 0;
        std::string kept(frame, 0, head);
        for (std::size_t i = 0; i < count; ++i)
        {
            const uint8_t* e = p + head + i * entry;
            const uint64_t id = actors ? readLE<uint64_t>(e) : readLE<uint16_t>(e);
            if (mSeen[{ type, epoch, id }]++ < sPosesKept)
                kept.append(frame, head + i * entry, entry);
        }
        const std::size_t left = (kept.size() - head) / entry;
        if (left == count)
            return 0;
        kept[head - 1] = static_cast<char>(left);
        frame = std::move(kept);
        return count - left;
    }

    InboundResult decodeInbound(bool isText, std::string_view frame, uint32_t& lastMoveSeqIn, InboundEvent& out)
    {
        if (isText)
        {
            // Session tier: hand the raw JSON to Lua as a plain LSER string; scripts/mp/json.lua parses it.
            out.mName = "MP_SessionJson";
            out.mBody = lserString(frame);
            return InboundResult::Event;
        }
        // Binary envelope: [u16 type][u32 seq] LE (PROTOCOL.md).
        if (frame.size() < 6)
        {
            return InboundResult::Malformed;
        }
        const uint8_t* p = reinterpret_cast<const uint8_t*>(frame.data());
        uint16_t type = readLE<uint16_t>(p);
        if (type == sTypePlayerMoveBatch)
        {
            // 0x0101: [u8 count] then count x (u16 playerId + 20-byte PlayerMove).
            // Decoded here and delivered as ONE global event MP_MoveBatch whose body is an
            // LSER array of flat number-tables (PROTOCOL.md); yaw/pitch dequantized back to
            // radians, animVel to 0..2. Envelope-seq stale-drop for the movement family.
            const uint32_t seq = readLE<uint32_t>(p + 2);
            if (isStaleSeq(seq, lastMoveSeqIn))
                return InboundResult::Stale;
            lastMoveSeqIn = seq;
            if (frame.size() < 7)
            {
                return InboundResult::Malformed;
            }
            const size_t count = p[6];
            if (frame.size() != 7 + count * (2 + sMovePayload))
            {
                return InboundResult::Malformed;
            }
            std::string body;
            body.reserve(2 + count * 96);
            body.push_back('\0'); // FORMAT_VERSION
            body.push_back(0x3); // TABLE_START (outer array)
            for (size_t i = 0; i < count; ++i)
            {
                const uint8_t* e = p + 7 + i * (2 + sMovePayload);
                lserNumber(body, static_cast<double>(i + 1)); // 1-based array key
                body.push_back(0x3); // TABLE_START (entry)
                lserKV(body, "id", readLE<uint16_t>(e));
                lserKV(body, "x", readF32(e + 2));
                lserKV(body, "y", readF32(e + 6));
                lserKV(body, "z", readF32(e + 10));
                lserKV(body, "yaw", readLE<uint16_t>(e + 14) * (2.0 * sPi / 65536.0));
                lserKV(body, "pitch", e[16] / 255.0 * sPi - sPi / 2.0);
                lserKV(body, "flags", e[17]);
                lserKV(body, "animVel", e[18] / 127.5);
                body.push_back(0x4); // TABLE_END (entry)
            }
            body.push_back(0x4); // TABLE_END (outer)
            out.mName = "MP_MoveBatch";
            out.mBody = std::move(body);
            return InboundResult::Event;
        }
        if (type == sTypeActorMoveBatch)
        {
            // 0x0200: [u32 epoch][u8 count] + count x (8-byte ref + 20-byte pose).
            // Relayed raw by the server (holder + epoch already validated). Delivered as
            // ONE MP_ActorMoveBatch: an LSER array of {ref=<RefNum>, x,y,z,yaw,pitch,
            // flags,animVel}. The ref travels as userdata so Lua gets a resolvable object.
            const uint32_t seq = readLE<uint32_t>(p + 2);
            if (isStaleSeq(seq, lastMoveSeqIn))
                return InboundResult::Stale;
            lastMoveSeqIn = seq;
            if (frame.size() < 11)
            {
                return InboundResult::Malformed;
            }
            const size_t count = p[10]; // p[6..9] = epoch (client ignores; server-checked)
            constexpr size_t entrySize = 8 + sMovePayload;
            if (frame.size() != 11 + count * entrySize)
            {
                return InboundResult::Malformed;
            }
            std::string body;
            body.reserve(2 + count * 110);
            body.push_back('\0'); // FORMAT_VERSION
            body.push_back(0x3); // TABLE_START (outer array)
            for (size_t i = 0; i < count; ++i)
            {
                const uint8_t* e = p + 11 + i * entrySize;
                const uint8_t* pose = e + 8; // after the 8-byte ref
                lserNumber(body, static_cast<double>(i + 1));
                body.push_back(0x3); // TABLE_START (entry)
                {
                    const uint32_t index = readLE<uint32_t>(e);
                    const int32_t contentFile = static_cast<int32_t>(readLE<uint32_t>(e + 4));
                    if (contentFile == -2)
                        lserKV(body, "net", static_cast<double>(index)); // net-addressed actor
                    else
                        lserRefKV(body, "ref", index, contentFile);
                }
                lserKV(body, "x", readF32(pose));
                lserKV(body, "y", readF32(pose + 4));
                lserKV(body, "z", readF32(pose + 8));
                lserKV(body, "yaw", readLE<uint16_t>(pose + 12) * (2.0 * sPi / 65536.0));
                lserKV(body, "pitch", pose[14] / 255.0 * sPi - sPi / 2.0);
                lserKV(body, "flags", pose[15]);
                if (const float stride = strideOf(pose[17], pose[16]); stride >= 0.f)
                    lserKV(body, "stride", stride); // OT3-3165: byte 16 is no speed then
                else
                    lserKV(body, "animVel", pose[16] / 127.5);
                if (pose[17] & sPoseStamped)
                    lserKV(body, "st", readLE<uint16_t>(pose + 18)); // sample time, ms mod 65536
                body.push_back(0x4); // TABLE_END (entry)
            }
            body.push_back(0x4); // TABLE_END (outer)
            out.mName = "MP_ActorMoveBatch";
            out.mBody = std::move(body);
            return InboundResult::Event;
        }
        if (type == sTypePlayerStateBatch)
        {
            // 0x0103: [u8 count] + count x (u16 id + u32 lastInputSeq + 20-byte pose).
            // The client's own authoritative pose; reconciliation hangs off lastInputSeq.
            // Stale-drop shares the movement-family cursor like every lossy type.
            const uint32_t seq = readLE<uint32_t>(p + 2);
            if (isStaleSeq(seq, lastMoveSeqIn))
                return InboundResult::Stale;
            lastMoveSeqIn = seq;
            if (frame.size() < 7)
            {
                return InboundResult::Malformed;
            }
            const size_t count = p[6];
            constexpr size_t entrySize = 6 + sMovePayload;
            if (frame.size() != 7 + count * entrySize)
            {
                return InboundResult::Malformed;
            }
            std::string body;
            body.reserve(2 + count * 110);
            body.push_back('\0'); // FORMAT_VERSION
            body.push_back(0x3); // TABLE_START (outer array)
            for (size_t i = 0; i < count; ++i)
            {
                const uint8_t* e = p + 7 + i * entrySize;
                const uint8_t* pose = e + 6;
                lserNumber(body, static_cast<double>(i + 1));
                body.push_back(0x3); // TABLE_START (entry)
                lserKV(body, "id", readLE<uint16_t>(e));
                lserKV(body, "lastInputSeq", readLE<uint32_t>(e + 2));
                lserKV(body, "x", readF32(pose));
                lserKV(body, "y", readF32(pose + 4));
                lserKV(body, "z", readF32(pose + 8));
                lserKV(body, "yaw", readLE<uint16_t>(pose + 12) * (2.0 * sPi / 65536.0));
                lserKV(body, "pitch", pose[14] / 255.0 * sPi - sPi / 2.0);
                lserKV(body, "flags", pose[15]);
                lserKV(body, "animVel", pose[16] / 127.5);
                body.push_back(0x4); // TABLE_END (entry)
            }
            body.push_back(0x4); // TABLE_END (outer)
            out.mName = "MP_PlayerStateBatch";
            out.mBody = std::move(body);
            return InboundResult::Event;
        }
        if (type == sTypePlayerInput)
        {
            // 0x0102 arriving here means we are the PEER: [u16 id][12-byte input].
            // A normal client never receives this type (the server routes it only to
            // the world peer), so no gate is needed beyond the size check.
            if (frame.size() != 6 + 2 + sInputPayload)
            {
                return InboundResult::Malformed;
            }
            const uint8_t* e = p + 6;
            std::string body;
            body.reserve(96);
            body.push_back('\0'); // FORMAT_VERSION
            body.push_back(0x3); // TABLE_START
            lserKV(body, "id", readLE<uint16_t>(e));
            lserKV(body, "seq", readLE<uint32_t>(e + 2));
            lserKV(body, "move", static_cast<int8_t>(e[6]) / 127.0);
            lserKV(body, "side", static_cast<int8_t>(e[7]) / 127.0);
            lserKV(body, "yaw", readLE<uint16_t>(e + 8) * (2.0 * sPi / 65536.0));
            lserKV(body, "pitch", e[10] / 255.0 * sPi - sPi / 2.0);
            lserKV(body, "flags", e[11]);
            lserKV(body, "simMs", readLE<uint16_t>(e + 12));
            body.push_back(0x4); // TABLE_END
            out.mName = "MP_PlayerInput";
            out.mBody = std::move(body);
            return InboundResult::Event;
        }
        if (type != sTypeEvent)
        {
            return InboundResult::Malformed; // 0x0100 is C->S only; other types are reserved
        }
        // Event payload: [u8 nameLen][name ASCII][body LSER].
        if (frame.size() < 7)
        {
            return InboundResult::Malformed;
        }
        size_t nameLen = p[6];
        if (nameLen == 0 || frame.size() < 7 + nameLen)
        {
            return InboundResult::Malformed;
        }
        std::string_view name(frame.data() + 7, nameLen);
        bool ascii = true;
        for (char c : name)
            if (c < 0x21 || c > 0x7e)
                ascii = false;
        if (!ascii)
        {
            return InboundResult::Malformed;
        }
        // The body bytes are exactly LuaUtil::serialize format — deliver untouched.
        out.mName = "MP_" + std::string(name);
        out.mBody = std::string(frame.substr(7 + nameLen));
        return InboundResult::Event;
    }
}
