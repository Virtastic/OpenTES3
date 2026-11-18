// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
//
// OT3-745: fuzz target for the sim peer's (and every client's) decode of server frames:
// MWMP::decodeInbound (apps/openmw/mwmp/inbounddecode.cpp, the body of
// NetManager::pumpInboundToLua) and then LuaUtil::deserialize of the body it hands to Lua, the
// way MWLua::LuaEvents does (deserialize, then serialize the result again: luaevents.cpp).
//
// Input layout (server/tools/fuzz-corpus.ts writes seeds in it):
//   byte 0      flags: bit 0 = a text (session JSON) frame, else binary
//   bytes 1..4  u32 LE: the movement-family stale-drop watermark before this frame
//   bytes 5..   the frame exactly as the WebSocket delivered it
//
// A malformed frame or a body LuaUtil::deserialize refuses (it throws) is the expected outcome,
// not a finding. A finding is a crash or a sanitizer report, or one of the oracles below:
//   - a body the decoder BUILT itself (the batches, the session string) must deserialize;
//   - an event name is "MP_" + printable ASCII, and the watermark never goes down.
//
// Build and run: apps/mwmp_fuzz/README.md.

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <exception>
#include <string>
#include <string_view>

#include <components/lua/serialization.hpp>

#include "mwmp/inbounddecode.hpp"

namespace
{
    [[noreturn]] void oracle(const char* what, const std::string& detail)
    {
        std::fprintf(stderr, "mwmp_fuzz_inbound: ORACLE FAILED: %s (%s)\n", what, detail.c_str());
        std::abort();
    }

    // The decoder builds the body itself for a text frame and for every binary type but the
    // event tier (0x0002), whose body is the server's bytes handed on untouched. Judged by the
    // frame type, not the event name: an event-tier frame may name itself "PlayerInput".
    bool builtByDecoder(bool isText, std::string_view frame)
    {
        if (isText)
            return true;
        const unsigned type = static_cast<unsigned char>(frame[0]) | (static_cast<unsigned char>(frame[1]) << 8);
        return type != 0x0002;
    }

    lua_State* luaState()
    {
        static sol::state lua;
        return lua.lua_state();
    }

    const LuaUtil::BasicSerializer& serializer()
    {
        static const LuaUtil::BasicSerializer basic;
        return basic;
    }
}

extern "C" int LLVMFuzzerTestOneInput(const uint8_t* data, size_t size)
{
    if (size < 5)
        return 0;
    const bool isText = (data[0] & 1) != 0;
    uint32_t watermark = static_cast<uint32_t>(data[1]) | (static_cast<uint32_t>(data[2]) << 8)
        | (static_cast<uint32_t>(data[3]) << 16) | (static_cast<uint32_t>(data[4]) << 24);
    const uint32_t before = watermark;
    const std::string_view frame(reinterpret_cast<const char*>(data + 5), size - 5);

    MWMP::InboundEvent ev;
    const MWMP::InboundResult result = MWMP::decodeInbound(isText, frame, watermark, ev);
    if (watermark < before)
        oracle("the stale-drop watermark went down", std::to_string(before) + " -> " + std::to_string(watermark));
    if (result != MWMP::InboundResult::Event)
        return 0;

    if (ev.mName.size() < 4 || ev.mName.compare(0, 3, "MP_") != 0)
        oracle("event name without the MP_ prefix", ev.mName);
    for (char c : std::string_view(ev.mName).substr(3))
        if (c < 0x21 || c > 0x7e)
            oracle("event name with a non-printable byte", ev.mName);

    lua_State* L = luaState();
    const int top = lua_gettop(L);
    try
    {
        sol::object value = LuaUtil::deserialize(L, ev.mBody, &serializer());
        LuaUtil::BinaryData again = LuaUtil::serialize(value, &serializer());
        (void)again;
    }
    catch (const std::exception& e)
    {
        if (builtByDecoder(isText, frame))
            oracle("a body the decoder built does not deserialize", ev.mName + ": " + e.what());
    }
    lua_settop(L, top);
    return 0;
}

#ifdef MWMP_FUZZ_STANDALONE
// A replay driver for builds without libFuzzer (gcc, or AFL++ in its file/stdin mode): runs every
// file named on the command line through the target, or stdin when there is none or the name is -.
#include <fstream>
#include <iostream>
#include <iterator>
#include <vector>

static int runOne(std::istream& in)
{
    std::vector<char> bytes((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
    return LLVMFuzzerTestOneInput(reinterpret_cast<const uint8_t*>(bytes.data()), bytes.size());
}

int main(int argc, char** argv)
{
    if (argc < 2)
        return runOne(std::cin);
    for (int i = 1; i < argc; ++i)
    {
        if (std::strcmp(argv[i], "-") == 0)
        {
            runOne(std::cin);
            continue;
        }
        std::ifstream in(argv[i], std::ios::binary);
        if (!in)
        {
            std::cerr << "mwmp_fuzz_inbound: cannot read " << argv[i] << "\n";
            return 2;
        }
        runOne(in);
    }
    std::cout << "mwmp_fuzz_inbound: " << (argc - 1) << " input(s), no finding\n";
    return 0;
}
#endif
