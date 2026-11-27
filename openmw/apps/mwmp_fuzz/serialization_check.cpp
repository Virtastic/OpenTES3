// Added by Virtastic (https://virtastic.app) for OpenTES3, 2026.
// See WASM_ADAPTATIONS.md at the repository root for details.
//
// Host checks of LuaUtil::serialize/deserialize for the bugs the fuzz target found, built by
// host-gcc.sh (ASan + UBSan, Lua 5.4 with ASan) as mwmp_serialization_check: the same cases as
// LuaSerializationTest in apps/components_tests/lua/testserialization.cpp, which needs gtest and
// the full CMake build. Exit status 0 = every check passed.
#include <cstdio>
#include <cstring>
#include <exception>
#include <limits>
#include <string>

#include <components/lua/luastate.hpp>
#include <components/lua/serialization.hpp>

namespace
{
    int sFailures = 0;

#define CHECK(cond)                                                                                                    \
    do                                                                                                                 \
    {                                                                                                                  \
        if (!(cond))                                                                                                   \
        {                                                                                                              \
            std::printf("FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond);                                                \
            ++sFailures;                                                                                               \
        }                                                                                                              \
    } while (0)

    template <class F>
    bool throwsWith(F&& f, const char* substr)
    {
        try
        {
            f();
        }
        catch (const std::exception& e)
        {
            if (std::strstr(e.what(), substr))
                return true;
            std::printf("  threw \"%s\", expected \"%s\"\n", e.what(), substr);
            return false;
        }
        std::printf("  did not throw, expected \"%s\"\n", substr);
        return false;
    }

    // OT3-937: 32 nested tables round trip, deeper ones are refused, and neither side pushes past
    // the end of the Lua stack (the old code: an ASan heap-buffer-overflow on both).
    void nestedTables()
    {
        sol::state lua;
        lua.safe_script(
            "function nest(n) local t = { leaf = true } for i = 1, n - 1 do t = { k = t } end return t end");
        sol::function nest = lua["nest"];
        const std::string deepest = LuaUtil::serialize(nest(32));
        sol::table t = LuaUtil::deserialize(lua, deepest);
        for (int i = 1; i < 32; ++i)
            t = t.get<sol::table>("k");
        CHECK(t.get<bool>("leaf"));
        CHECK(throwsWith([&] { LuaUtil::serialize(nest(33)); }, "Can not serialize more than 32 nested tables"));

        std::string body(1, '\0');
        for (int i = 0; i < 33; ++i)
            body += std::string("\x03\x21k", 3);
        body += std::string("\x02\x01", 2);
        body += std::string(33, '\x04');
        const int top = lua_gettop(lua);
        CHECK(throwsWith(
            [&] { LuaUtil::deserialize(lua, body); }, "Can not deserialize more than 32 nested tables"));
        CHECK(throwsWith([&] { LuaUtil::deserialize(lua, std::string(1, '\0') + std::string(4000, '\x03')); },
            "Can not deserialize more than 32 nested tables"));
        CHECK(lua_gettop(lua) == top); // a refusal leaves nothing on the stack
        CHECK(LuaUtil::deserialize(lua, deepest).get_type() == sol::type::table);
    }

    // OT3-938: a NaN key is refused with an exception, not a Lua error out of lua_settable (which
    // a caller's catch of C++ exceptions does not see), here inside a protected call as
    // ScriptsContainer::receiveEvent runs it.
    void nanKey()
    {
        sol::state lua;
        std::string body("\x00\x03\x00", 3);
        const double nan = std::numeric_limits<double>::quiet_NaN();
        body.append(reinterpret_cast<const char*>(&nan), sizeof(nan));
        body += std::string("\x02\x01\x04", 3);
        const int top = lua_gettop(lua);
        bool refused = false;
        std::string why;
        bool escaped = false;
        try
        {
            LuaUtil::protectedCall(lua.lua_state(), [&](LuaUtil::LuaView&) {
                try
                {
                    LuaUtil::deserialize(lua, body);
                }
                catch (const std::exception& e)
                {
                    refused = true;
                    why = e.what();
                }
            });
        }
        catch (const std::exception& e)
        {
            escaped = true;
            std::printf("  escaped the protected call: %s\n", e.what());
        }
        CHECK(!escaped);
        CHECK(refused && why.find("NaN table key") != std::string::npos);
        CHECK(lua_gettop(lua) == top);
        // A NaN value (not a key) is fine.
        std::string value("\x00\x03\x21k\x00", 5);
        value.append(reinterpret_cast<const char*>(&nan), sizeof(nan));
        value += '\x04';
        sol::table t = LuaUtil::deserialize(lua, value);
        CHECK(t.get<double>("k") != t.get<double>("k"));
    }
}

int main()
{
    nestedTables();
    nanKey();
    std::printf("mwmp_serialization_check: %s (%d failure(s))\n", sFailures ? "FAILED" : "ok", sFailures);
    return sFailures ? 1 : 0;
}
